// Copyright (c) 2026 Power Development
import { createHash } from 'node:crypto';
import { ticketPanel, guildSettings } from '../models/index.js';
import { listCategories } from './categoryService.js';
import { getSettings, dirty } from './settingsService.js';
import { withLease } from './leaseService.js';
import { render } from '../renderers/index.js';
import { row, button, select } from '../interfaces/components.js';
import { customId } from '../utils/customIds.js';
import { contextFor, panelSchema } from '../utils/validators.js';
import { checkBot } from './permissionService.js';
import { AppError } from '../utils/errors.js';
import { ensure } from '../utils/errors.js';
import { translator } from '../locales/index.js';
export function buildPanels(panel, categories, settings, context, disabled = false) {
  const t = translator(settings.language);
  const selected = categories.filter(
    (value) =>
      value.data.enabled &&
      (!panel.data.categoryIds.length || panel.data.categoryIds.includes(value.categoryId))
  );
  const mode =
    panel.data.interactionMode === 'inherit'
      ? settings.interactionMode
      : panel.data.interactionMode;
  const visual = panel.data.visualMode === 'inherit' ? settings.visualMode : panel.data.visualMode;
  const size = mode === 'buttons' ? 20 : 96;
  const pages = [];
  for (let offset = 0; offset < Math.max(1, selected.length); offset += size) {
    const values = selected.slice(offset, offset + size),
      rows = [];
    if (mode === 'buttons') {
      for (let start = 0; start < values.length; start += 5)
        rows.push(
          row(
            ...values.slice(start, start + 5).map((value) => {
              const element = button(
                customId('open', panel.panelId, value.categoryId),
                value.data.buttonLabel || value.data.name,
                { primary: 1, secondary: 2, success: 3, danger: 4 }[value.data.buttonStyle]
              ).setDisabled(disabled);
              if (value.data.emoji) element.setEmoji(value.data.emoji);
              return element;
            })
          )
        );
    } else
      for (let start = 0; start < Math.max(1, values.length); start += 24)
        rows.push(
          row(
            select(
              customId('open', panel.panelId, `menu${start}`),
              t('select'),
              [...values
                .slice(start, start + 24)
                .map((value) => ({
                  label: value.data.name,
                  value: value.categoryId,
                  ...(value.data.description ? { description: value.data.description } : {}),
                  ...(value.data.emoji ? { emoji: value.data.emoji } : {})
                })), { label: t('refresh'), value: 'refresh', emoji: '🔄' }]
            ).setDisabled(disabled)
          )
        );
    if (!values.length && mode === 'buttons')
      rows.push(row(button(customId('open', panel.panelId, 'empty'), t('none')).setDisabled(true)));
    pages.push(render(visual, panel.data.appearance ?? settings.appearance, rows, context));
  }
  return pages;
}
export async function savePanel(guildId, panelId, data) {
  const value = await ticketPanel.findOneAndUpdate(
    { guildId, panelId },
    { $set: { data: panelSchema.parse(data), deleted: false } },
    { upsert: true, returnDocument: 'after' }
  );
  await dirty(guildId);
  return value;
}
export async function validatePublication(guild, panel, categories, settings, { allowInactive = false } = {}) {
  if (!panel.data.channelId) throw new AppError('panelIncomplete');
  const channel = await guild.channels.fetch(panel.data.channelId).catch((error) => {
    if (error.code === 10003) return null;
    throw error;
  });
  if (!channel?.isTextBased() || channel.isThread()) throw new AppError('panelIncomplete');
  checkBot(channel, guild.members.me);
  const selected = categories.filter((category) => category.data.enabled &&
    (!panel.data.categoryIds.length || panel.data.categoryIds.includes(category.categoryId)));
  if (!selected.length || !settings.enabled) {
    if (!allowInactive) throw new AppError('panelNoCategories');
    return channel;
  }
  for (const category of selected) {
    const parent = category.data.parentId
      ? await guild.channels.fetch(category.data.parentId).catch((error) => {
          if (error.code === 10003) return null;
          throw error;
        })
      : null;
    if (parent?.type !== 4) throw new AppError('categoryIncomplete', category.data.name);
    try { checkBot(parent, guild.members.me); }
    catch (error) {
      if (error.code === 'permissionsMissing') throw new AppError('categoryPermissions', category.data.name);
      throw error;
    }
  }
  return channel;
}
async function removeMessage(channel, id) {
  try {
    await channel.messages.delete(id);
  } catch (error) {
    if (error.code !== 10008) throw error;
  }
}
export async function syncPanel(app, guild, panelId) {
  return withLease(guild.id, `panel-${panelId}`, async () => {
    const panel = await ticketPanel.findOne({ guildId: guild.id, panelId });
    if (!panel?.data.channelId) return;
    const channel = await guild.channels.fetch(panel.data.channelId);
    ensure(channel?.isTextBased() && !channel.isThread(), 'permissionsMissing');
    if (panel.deleted) {
      for (const id of panel.messageIds) await removeMessage(channel, id);
      panel.messageIds = [];
      await panel.save();
      return;
    }
    const settings = await getSettings(guild.id),
      categories = await listCategories(guild.id);
    await validatePublication(guild, panel, categories, settings.data, {
      allowInactive: panel.messageIds.length > 0
    });
    const mode =
      panel.data.visualMode === 'inherit' ? settings.data.visualMode : panel.data.visualMode;
    const payloads = buildPanels(
      panel,
      categories,
      settings.data,
      contextFor(guild, app.client.user),
      !settings.data.enabled
    );
    if (panel.publishedMode && panel.publishedMode !== mode) {
      for (const id of panel.messageIds) await removeMessage(channel, id);
      panel.messageIds = [];
      await panel.save();
    }
    for (let index = 0; index < payloads.length; index++) {
      let message;
      if (panel.messageIds[index]) {
        try {
          message = await channel.messages.fetch(panel.messageIds[index]);
        } catch (error) {
          if (error.code !== 10008) throw error;
        }
      }
      if (message) await message.edit(payloads[index]);
      else {
        const nonce = createHash('sha256')
          .update(`${guild.id}:${panelId}:${index}:${settings.revision}`)
          .digest('hex')
          .slice(0, 24);
        message = await channel.send({ ...payloads[index], nonce, enforceNonce: true });
        panel.messageIds[index] = message.id;
      }
      panel.publishedMode = mode;
      await panel.save();
    }
    for (const id of panel.messageIds.slice(payloads.length)) await removeMessage(channel, id);
    panel.messageIds = panel.messageIds.slice(0, payloads.length);
    panel.syncedRevision = settings.revision;
    await panel.save();
  });
}
export async function syncGuildPanels(app, guild) {
  const settings = await getSettings(guild.id);
  for (const panel of await ticketPanel.find({
    guildId: guild.id,
    'messageIds.0': { $exists: true }
  }))
    await syncPanel(app, guild, panel.panelId);
  await guildSettings.updateOne(
    { guildId: guild.id, revision: settings.revision },
    { $set: { syncedRevision: settings.revision } }
  );
}
export async function validatePanel(interaction, panelId, categoryId) {
  const panel = await ticketPanel.findOne({
    guildId: interaction.guildId,
    panelId,
    deleted: false
  });
  ensure(
    panel &&
      panel.messageIds.includes(interaction.message.id) &&
      panel.data.channelId === interaction.channelId,
    'expired'
  );
  ensure(categoryId === undefined || !panel.data.categoryIds.length || panel.data.categoryIds.includes(categoryId), 'denied');
  return panel;
}
