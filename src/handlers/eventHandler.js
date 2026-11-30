// Copyright (c) 2026 Power Development
import { Events as events } from 'discord.js';
import { ticket, ticketCategory, ticketPanel, guildSettings } from '../models/index.js';
import { getSettings, dirty } from '../services/settingsService.js';
import { can } from '../services/permissionService.js';
import { reconcileDeletedChannel } from '../jobs/automation.js';
import { syncPanel } from '../services/panelService.js';
export function eventHandler(app) {
  const safe =
    (work) =>
    (...args) =>
      work(...args).catch((err) => app.logger.error({ err }, 'Event failed'));
  app.client.on(
    events.MessageCreate,
    safe(async (message) => {
      if (!message.guildId || message.author.bot) return;
      const value = await ticket.findOne({
        guildId: message.guildId,
        channelId: message.channelId,
        status: 'open'
      });
      if (!value) return;
      const updates = { lastActivityAt: new Date(), warnedAt: null };
      if (!value.firstResponseAt && message.author.id !== value.ownerId) {
        const settings = (await getSettings(message.guildId)).data;
        const member = await message.guild.members.fetch(message.author.id);
        if (can(member, settings, 'claim', value.categorySnapshot))
          updates.firstResponseAt = message.createdAt;
      }
      const firstResponseAt = updates.firstResponseAt;
      delete updates.firstResponseAt;
      const lastActivityAt = updates.lastActivityAt;
      delete updates.lastActivityAt;
      await ticket.updateOne(
        { _id: value._id, status: 'open' },
        {
          $set: updates,
          $max: { lastActivityAt },
          ...(firstResponseAt ? { $min: { firstResponseAt } } : {})
        }
      );
    })
  );
  app.client.on(
    events.ChannelDelete,
    safe((channel) => reconcileDeletedChannel(app, channel))
  );
  app.client.on(
    events.MessageDelete,
    safe(async (message) => {
      if (!message.guildId) return;
      const panel = await ticketPanel.findOne({
        guildId: message.guildId,
        messageIds: message.id,
        deleted: false
      });
      if (panel) {
        await dirty(message.guildId);
      }
      const value = await ticket.findOne({
        guildId: message.guildId,
        controlMessageId: message.id
      });
      if (value) await ticket.updateOne({ _id: value._id }, { $unset: { controlMessageId: '' } });
    })
  );
  app.client.on(
    events.GuildRoleDelete,
    safe(async (role) => {
      const settings = await getSettings(role.guild.id);
      await guildSettings.updateOne(
        { guildId: role.guild.id },
        {
          $pull: {
            'data.staff.roleIds': role.id,
            'data.staff.adminRoleIds': role.id,
            'data.protection.blockedRoleIds': role.id
          },
          $inc: { revision: 1 }
        }
      );
      await ticketCategory.updateMany(
        { guildId: role.guild.id },
        { $pull: { 'data.roleIds': role.id } }
      );
    })
  );
}
