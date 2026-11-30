// Copyright (c) 2026 Power Development
import {
  ticket,
  ticketCategory,
  guildSettings,
  ticketPanel,
  setupSession,
  formSession,
  ticketRating
} from '../models/index.js';
import { getSettings } from '../services/settingsService.js';
import { syncGuildPanels, syncPanel } from '../services/panelService.js';
import { withLease } from '../services/leaseService.js';
import {
  recoverCreation,
  finishClose,
  closeTicket,
  applyPermissions,
  deleteInactiveTicket
} from '../services/ticketService.js';
import { refreshTicketView } from '../interfaces/ticketView.js';
import { sendRating, deliverRating, removeRatingRequest } from '../services/ratingService.js';
import { translator } from '../locales/index.js';
async function recoverTicket(app, guild, value, settings, revision, categories) {
  if (value.status === 'creating' || (value.status === 'open' && !value.notificationsComplete))
    return recoverCreation(app, guild, value, settings);
  if (value.channelDeletedAt) return;
  const channel = await guild.channels.fetch(value.channelId).catch((error) => {
    if (error.code === 10003) return null;
    throw error;
  });
  if (!channel) {
    value.channelDeletedAt = new Date();
    value.status = 'closed';
    value.closedAt ??= new Date();
    value.closeReason ||= 'Channel deleted externally';
    value.activeSlot = undefined;
    value.lastError = 'Channel deleted externally';
    await value.save();
    return;
  }
  if (value.status === 'closing' && (!value.nextRetryAt || value.nextRetryAt <= new Date()))
    return finishClose(app, guild, value, settings);
  if (value.status === 'closed' && settings.autoClose.enabled &&
    Date.now() - (value.lastActivityAt ?? value.createdAt).getTime() >= settings.autoClose.idleHours * 3600000)
    return 'delete';
  if (['open', 'closed'].includes(value.status)) {
    if (value.permissionRevision !== revision) {
      await applyPermissions(guild, value, settings);
      await refreshTicketView(app, guild, value, settings);
      value.permissionRevision = revision;
      await value.save();
    } else if (!value.controlMessageId) await refreshTicketView(app, guild, value, settings);
    if (value.status === 'open' && settings.autoClose.enabled &&
      Date.now() - value.lastActivityAt.getTime() >= settings.autoClose.idleHours * 3600000)
      return 'close';
  }
}
export function automation(app) {
  let running = false;
  async function tick() {
    if (running) return;
    running = true;
    try {

      await setupSession.deleteMany({ expiresAt: { $lte: new Date() } });
      await formSession.deleteMany({ expiresAt: { $lte: new Date() } });
      for (const guild of app.client.guilds.cache.values()) {
        const record = await getSettings(guild.id),
          settings = record.data;
        const revision = record.revision;
        const categories = new Map(
          (await ticketCategory.find({ guildId: guild.id })).map((category) => [
            category.categoryId,
            category
          ])
        );
        const work = async () => {
          if (record.revision !== record.syncedRevision) {
            try { await syncGuildPanels(app, guild); }
            catch (err) { app.logger.warn({ err, guildId: guild.id }, 'Panel sync pending'); }
          }
          for await (const value of ticket
            .find({ guildId: guild.id, status: { $in: ['creating', 'closing', 'open', 'closed'] },
              channelDeletedAt: null })
            .cursor()) {
            try {
              const result = await withLease(guild.id, `ticket-${value.ticketId}`, () =>
                recoverTicket(app, guild, value, settings, revision, categories)
              );
              if (result === 'delete') await deleteInactiveTicket(app, guild, value.ticketId);
              if (result === 'close')
                await closeTicket(
                  app,
                  guild,
                  app.client.user,
                  value.ticketId,
                  translator(settings.language)('autoReason'),
                  true
                );
            } catch (err) {
              if (err.code !== 'busy')
                app.logger.error({ err, ticketId: value.ticketId }, 'Ticket recovery pending');
            }
          }
          for (const value of await ticket
            .find({
              guildId: guild.id,
              status: 'closed',
              ratingSent: { $ne: true },
              $or: [{ ratingNextAt: null }, { ratingNextAt: { $lte: new Date() } }],
              closedAt: { $gte: new Date(Date.now() - 7 * 86400000) }
            })
            .limit(20))
            if (settings.rating.enabled) await sendRating(app, value, settings);
          for (const rating of await ticketRating.find({ guildId: guild.id,
            requestRemoved: { $ne: true }
          }).limit(20)) {
            const value = await ticket.findOne({ guildId: guild.id, ticketId: rating.ticketId });
            if (value?.ratingMessageId && value.ratingChannelId && !value.ratingRequestRemoved)
              await removeRatingRequest(app, value);
            if (!value?.ratingMessageId || !value.ratingChannelId || value.ratingRequestRemoved) {
              rating.requestRemoved = true;
              await rating.save();
            }
          }
          if (settings.rating.channelId) {
            for (const rating of await ticketRating.find({
              guildId: guild.id, delivered: false,
              $or: [{ nextDeliveryAt: null }, { nextDeliveryAt: { $lte: new Date() } }]
            }).limit(20)) {
              await withLease(guild.id, `ticket-${rating.ticketId}`, () =>
                deliverRating(app, guild, settings, rating));
            }
          }

        };
        try {
          await withLease(guild.id, 'jobs', work);
        } catch (err) {
          if (err.code !== 'busy')
            app.logger.error({ err, guildId: guild.id }, 'Guild jobs pending');
        }
      }
    } catch (err) {
      app.logger.error({ err }, 'Automation cycle failed');
    } finally {
      running = false;
    }
  }
  const timer = setInterval(tick, app.config.JOB_INTERVAL_MS);
  timer.unref();
  return { tick, stop: () => clearInterval(timer) };
}
export async function reconcileDeletedChannel(app, channel) {
  if (!channel.guild) return;
  const value = await ticket.findOne({
    guildId: channel.guild.id,
    channelId: channel.id,
    status: { $in: ['open', 'creating', 'closing'] }
  });
  if (value) {
    value.status = 'closed';
    value.closedAt = new Date();
    value.activeSlot = undefined;
    value.lastError = 'Channel deleted externally';
    await value.save();
  }
  const panels = await ticketPanel.find({
    guildId: channel.guild.id,
    'data.channelId': channel.id
  });
  for (const panel of panels) {
    panel.messageIds = [];
    panel.data.channelId = '';
    await panel.save();
  }
}
