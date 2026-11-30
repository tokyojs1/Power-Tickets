// Copyright (c) 2026 Power Development
import { ticketAuditLog, staffActivity } from '../models/index.js';
import { translator } from '../locales/index.js';
import { quiet } from '../interfaces/components.js';
export async function audit(app, guild, settings, action, actorId, ticketId = '', details = {}) {
  await ticketAuditLog.create({ guildId: guild.id, action, actorId, ticketId, details });
  if (['claim', 'close', 'unclaim'].includes(action))
    await staffActivity.create({ guildId: guild.id, staffId: actorId, action, ticketId });
  const channelId = settings.logs.eventChannels?.[action] || settings.logs.channelId;
  const t = translator(settings.language);
  if (channelId && settings.logs.events.includes(action)) {
    try {
      const channel = await guild.channels.fetch(channelId);
      await channel.send({
        content: `**Power Tickets • ${t(action)}**
${ticketId} • <@${actorId}>
${JSON.stringify(details).slice(0, 1200)}`,
        ...quiet
      });
    } catch (err) {
      app.logger.warn({ err, guildId: guild.id }, 'Audit channel delivery failed');
    }
  }
}
