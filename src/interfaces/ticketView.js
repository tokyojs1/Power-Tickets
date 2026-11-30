// Copyright (c) 2026 Power Development
import { row, button, select } from './components.js';
import { customId } from '../utils/customIds.js';
import { translator } from '../locales/index.js';
import { render } from '../renderers/index.js';
import { contextFor } from '../utils/validators.js';
export function ticketView(guild, user, value, settings) {
  const t = translator(settings.language),
    id = (action) => customId('ticket', action, value.ticketId, '', '', String(value.epoch ?? 0));
  const open = value.status === 'open';
  const rows = open
    ? [
        row(
          button(id('close'), `🔒 ${t('close')}`, 4),
          button(id(value.claimedBy ? 'unclaim' : 'claim'),
            value.claimedBy ? t('unclaim') : `👤 ${t('claim')}`, value.claimedBy ? 2 : 1)
        ),
        row(
          select(
            id('action'),
            t('select'),
            ['members', 'remove', 'rename', 'call'].map((action) => ({ label: t(action), value: action }))
          )
        )
      ]
    : [
        row(button(id('reopen'), t('reopen'), 3), button(id('deleteChannel'), t('deleteChannel'), 4))
      ];
  const fields = [
    { name: t('owner'), value: `<@${value.ownerId}>` },
    { name: t('category'), value: value.categorySnapshot.name },
    { name: t('status'), value: t(value.status) },
    { name: t('staffLabel'), value: value.claimedBy ? `<@${value.claimedBy}>` : '—' }
  ];
  const answers = (value.answers ?? [])
    .map(
      (answer) => `**${answer.label}**
${answer.value || '—'}`
    )
    .join('\n');
  return render(
    settings.visualMode,
    {
      ...settings.appearance,
      title:
        `🎫 #${String(value.ticketNumber).padStart(4, '0')} • ${value.categorySnapshot.name}`.slice(
          0,
          256
        ),
      description: `${value.categorySnapshot.welcome}
<t:${Math.floor(value.createdAt.getTime() / 1000)}:F>
${answers}`.slice(0, 2500),
      color: value.categorySnapshot.color,
      fields
    },
    rows,
    contextFor(guild, user, value)
  );
}
export async function refreshTicketView(app, guild, value, settings) {
  const channel = await guild.channels.fetch(value.channelId);
  if (!channel) return;
  const owner = await app.client.users.fetch(value.ownerId);
  const payload = ticketView(guild, owner, value, settings);
  if (value.controlMessageId) {
    try {
      const message = await channel.messages.fetch(value.controlMessageId);
      const isV2 = message.flags.has(32768);
      if (isV2 === (settings.visualMode === 'v2')) return await message.edit(payload);
      await message.delete();
    } catch (error) {
      if (error.code !== 10008) throw error;
    }
  }
  const message = await channel.send(payload);
  value.controlMessageId = message.id;
  await value.save();
  return message;
}
