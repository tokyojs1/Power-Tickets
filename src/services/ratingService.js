// Copyright (c) 2026 Power Development
import { ticket, ticketRating } from '../models/index.js';
import { translator } from '../locales/index.js';
import { customId } from '../utils/customIds.js';
import { row, button, modal, quiet } from '../interfaces/components.js';
import { getSettings } from './settingsService.js';
import { withLease } from './leaseService.js';
import { ensure } from '../utils/errors.js';
export async function sendRating(app, value, settings) {
  if (!(value.ratingStaffId || value.claimedBy) ||
      await ticketRating.exists({ guildId: value.guildId, ticketId: value.ticketId })) {
    value.ratingSent = true;
    value.ratingNextAt = null;
    await value.save();
    return;
  }
  if (!settings.rating.channelId ||
      (value.ratingSent && value.ratingEpoch === (value.epoch ?? 0))) return;
  const user = await app.client.users.fetch(value.ownerId),
    t = translator(settings.language);
  try {
    const payload = {
      content: `${t('ratePrompt')} #${value.ticketNumber} • <@${value.ratingStaffId || value.claimedBy}>`,
      components: [
        row(
          ...[1, 2, 3, 4, 5].map((score) =>
            button(
              customId('rate', value.guildId, value.ticketId, String(score), String(value.epoch ?? 0)),
              '⭐'.repeat(score)
            )
          )
        )
      ],
      ...quiet
    };
    let request;
    if (value.ratingChannelId && value.ratingMessageId) {
      try {
        const channel = await app.client.channels.fetch(value.ratingChannelId);
        const message = await channel.messages.fetch(value.ratingMessageId);
        request = await message.edit(payload);
      } catch (error) { if (error.code !== 10008 && error.code !== 10003) throw error; }
    }
    request ??= await user.send(payload);
    value.ratingEpoch = value.epoch ?? 0;
    value.ratingRequestRemoved = false;
    value.ratingMessageId = request.id;
    value.ratingChannelId = request.channelId || request.channel?.id || '';
    value.ratingSent = true;
    value.ratingNextAt = null;
    await value.save();
  } catch (err) {
    value.ratingSent = false;
    value.ratingNextAt = new Date(Date.now() + 3600000);
    await value.save();
    app.logger.warn({ err, ticketId: value.ticketId }, 'Rating DM unavailable');
  }
}
export async function removeRatingRequest(app, value, interaction) {
  try {
    if (interaction?.message?.delete) await interaction.message.delete();
    else if (value.ratingMessageId && value.ratingChannelId) {
      const channel = await app.client.channels.fetch(value.ratingChannelId);
      await channel.messages.delete(value.ratingMessageId);
    } else return;
    value.ratingRequestRemoved = true;
    await value.save();
  } catch (err) {
    if (err.code === 10008) {
      value.ratingRequestRemoved = true;
      await value.save();
    } else app.logger.warn({ err, ticketId: value.ticketId }, 'Rating request removal pending');
  }
}
export async function deliverRating(app, guild, settings, record) {
  if (record.delivered || !settings.rating.channelId) return;
  try {
    const channel = await guild.channels.fetch(settings.rating.channelId);
    ensure(channel?.isTextBased() && !channel.isThread(), 'permissionsMissing');
    const t = translator(settings.language);
    const message = await channel.send({
      embeds: [{
        title: `${t('rating')} • #${record.ticketNumber ?? record.ticketId}`,
        color: Number.parseInt(settings.appearance.color.slice(1), 16),
        fields: [
          { name: t('ratedBy'), value: `<@${record.ownerId}>`, inline: true },
          { name: t('staffLabel'), value: `<@${record.staffId}>`, inline: true },
          { name: t('rating'), value: '⭐'.repeat(record.score) },
          { name: t('ratingReason'), value: record.note || t('noReason') }
        ],
        timestamp: record.createdAt.toISOString()
      }],
      nonce: `rating${record.ticketId}`,
      enforceNonce: true,
      ...quiet
    });
    record.delivered = true;
    record.messageId = message.id;
    record.nextDeliveryAt = null;
    await record.save();
  } catch (err) {
    record.nextDeliveryAt = new Date(Date.now() + 60000);
    await record.save();
    app.logger.warn({ err, ticketId: record.ticketId }, 'Rating delivery pending');
  }
}
export async function routeRating(app, interaction, parts, t) {
  const [guildId, ticketId, score, epoch = '0'] = parts;
  const settings = (await getSettings(guildId)).data;
  const value = await ticket.findOne({
    guildId, ticketId, ownerId: interaction.user.id,
    status: 'closed'
  });
  ensure(value && /^[1-5]$/.test(score) && (value.ratingStaffId || value.claimedBy), 'denied');
  ensure(Number(epoch) === (value.epoch ?? 0), 'expired');
  ensure(settings.rating.enabled && settings.rating.channelId, 'disabled');
  ensure(!(await ticketRating.exists({ guildId, ticketId })), 'busy');
  if (!interaction.isModalSubmit()) return interaction.showModal(
    modal(customId('rate', guildId, ticketId, score, epoch), t('rating'), [
      { id: 'note', label: t('ratingReason'), required: false, style: 2, max: 1000 }
    ])
  );
  await interaction.deferReply({ flags: 64 });
  return withLease(guildId, `ticket-${ticketId}`, async () => {
    const current = await ticket.findOne({ guildId, ticketId, ownerId: interaction.user.id });
    ensure(current && current.status === 'closed' &&
      (current.epoch ?? 0) === (value.epoch ?? 0), 'expired');
    ensure(!(await ticketRating.exists({ guildId, ticketId })), 'busy');
    const note = interaction.fields.getTextInputValue('note').trim();
    ensure(note.length <= 1000, 'invalid');
    const record = await ticketRating.create({
      guildId, ticketId, ticketNumber: value.ticketNumber, ownerId: interaction.user.id,
      staffId: current.ratingStaffId || current.claimedBy,
      score: Number(score), note, delivered: false
    });
    const guild = app.client.guilds.cache.get(guildId);
    if (guild) await deliverRating(app, guild, settings, record);
    await removeRatingRequest(app, current, interaction);
    if (current.ratingRequestRemoved) {
      record.requestRemoved = true;
      await record.save();
    }
    return interaction.editReply({ content: t('ratingThanks'), ...quiet });
  });
}
