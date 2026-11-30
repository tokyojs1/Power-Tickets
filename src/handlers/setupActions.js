// Copyright (c) 2026 Power Development
import { ticketPanel, ticketBlacklist } from '../models/index.js';
import { changeSettings, dirty } from '../services/settingsService.js';
import { authorize } from '../services/permissionService.js';
import {
  saveCategory,
  copyCategory,
  deleteCategory,
  listCategories
} from '../services/categoryService.js';
import { savePanel, syncPanel, syncGuildPanels, buildPanels, validatePublication } from '../services/panelService.js';
import { audit } from '../services/loggingService.js';
import { appearanceSchema, contextFor } from '../utils/validators.js';
import { ensure } from '../utils/errors.js';
import { setupFields, getPath } from '../interfaces/setupFields.js';
import { quiet } from '../interfaces/components.js';
import { render } from '../renderers/index.js';
export async function applySetupAction(app, interaction, session, settings, t, action) {
  const section = session.path[1];
  ensure(!['export', 'import', 'reset'].includes(action), 'expired');
  if (action === 'confirm') ensure(session.pending?.action === 'delete', 'expired');
  let notice = '';
  if (action === 'save' || action === 'publish') {
    if (session.path.includes('entity') || session.path.includes('panelDesign')) {
      if (section === 'panels') {
        if (session.draft.appearance) appearanceSchema.parse(session.draft.appearance);
        const old = await ticketPanel.findOne({
          guildId: interaction.guildId,
          panelId: session.selectedId
        });
        if (action === 'publish' || old?.messageIds.length)
          await validatePublication(interaction.guild, { data: session.draft },
            await listCategories(interaction.guildId), settings);
        if (
          old?.data.channelId &&
          old.data.channelId !== session.draft.channelId &&
          old.messageIds.length
        ) {
          old.deleted = true;
          await old.save();
          await syncPanel(app, interaction.guild, old.panelId);
        }
        await savePanel(interaction.guildId, session.selectedId, session.draft);
        if (action === 'publish' || old?.messageIds.length) {
          ensure(session.draft.channelId, 'invalid');
          await syncPanel(app, interaction.guild, session.selectedId);
        }
      } else await saveCategory(interaction.guildId, session.selectedId, session.draft);
    } else {
      ensure(setupFields[section]);
      authorize(interaction.member, settings, 'settings');
      if (section === 'design') appearanceSchema.parse(session.draft.appearance);
      const changes = Object.fromEntries(
        setupFields[section].map((field) => [field.key, getPath(session.draft, field.key)])
      );
      if (section === 'design') {
        for (const key of Object.keys(changes))
          if (key.startsWith('appearance.')) delete changes[key];
        changes.appearance = appearanceSchema.parse(session.draft.appearance);
      }
      await changeSettings(interaction.guildId, changes);
      if (section === 'design') await syncGuildPanels(app, interaction.guild);
    }
    notice = t('saved');
    await audit(app, interaction.guild, settings, 'settings', interaction.user.id, '', { section });
  } else if (action === 'preview') {
    const payloads =
      section === 'panels'
        ? buildPanels(
            { panelId: session.selectedId, data: session.draft },
            await listCategories(interaction.guildId),
            settings,
            contextFor(interaction.guild, interaction.user),
            true
          )
        : [
            render(
              session.draft.visualMode,
              session.draft.appearance,
              [],
              contextFor(interaction.guild, interaction.user)
            )
          ];
    for (const payload of payloads)
      await interaction.followUp({ ...payload, flags: (payload.flags ?? 0) | 64 });
  } else if (action === 'copy') {
    ensure(section !== 'panels');
    await copyCategory(interaction.guildId, { data: session.draft });
    notice = t('saved');
  } else if (action === 'delete') {
    ensure(session.path.includes('entity') && session.selectedId, 'invalid');
    session.pending = { kind: 'confirm', action };
  } else if (action === 'confirm') {
    ensure(session.pending?.kind === 'confirm', 'expired');
    const operation = session.pending.action;
    if (operation === 'delete') {
      ensure(session.selectedId && session.path.includes('entity'));
      if (section === 'panels') {
        await ticketPanel.updateOne(
          { guildId: interaction.guildId, panelId: session.selectedId },
          { $set: { deleted: true } }
        );
        await syncPanel(app, interaction.guild, session.selectedId);
        await dirty(interaction.guildId);
      } else await deleteCategory(interaction.guildId, session.selectedId);
      session.path = ['home', section];
    } else ensure(false);
    session.pending = null;
    notice = t('saved');
    await audit(app, interaction.guild, settings, 'settings', interaction.user.id, '', {
      operation
    });
  } else if (action === 'blacklist') {
    ensure(section === 'protection');
    session.path.push('blacklist');
  } else if (action === 'blacklistAdd' || action === 'blacklistRemove') {
    ensure(section === 'protection');
    const userId = interaction.values[0];
    if (action === 'blacklistAdd')
      await ticketBlacklist.updateOne(
        { guildId: interaction.guildId, userId },
        { $set: { reason: 'setup' } },
        { upsert: true }
      );
    else await ticketBlacklist.deleteOne({ guildId: interaction.guildId, userId });
  } else if (action === 'staffList') {
    const members = await interaction.guild.members.fetch();
    await interaction.followUp({
      content:
        [
          ...members
            .filter((member) =>
              settings.staff.roleIds.some((roleId) => member.roles.cache.has(roleId))
            )
            .values()
        ]
          .map((member) => `<@${member.id}>`)
          .join('\n')
          .slice(0, 1900) || t('none'),
      flags: 64,
      ...quiet
    });
  } else if (action === 'period') {
    ensure(['0', '1', '7', '30'].includes(interaction.values[0]));
    session.draft.days = interaction.values[0];
  } else ensure(action === 'refresh', 'invalid');
  return notice;
}
