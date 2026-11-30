// Copyright (c) 2026 Power Development
import { startSession } from '../database/connection.js';
import { z } from 'zod';
import { guildSettings, ticketCategory, ticketPanel } from '../models/index.js';
import { defaults, getSettings, dirty } from './settingsService.js';
import { categorySchema, panelSchema, appearanceSchema } from '../utils/validators.js';
import { setupFields, getPath, setPath } from '../interfaces/setupFields.js';
import { ensure } from '../utils/errors.js';
import { syncPanel } from './panelService.js';
import { newId } from '../utils/customIds.js';
const backupSchema = z.object({
  version: z.literal(1),
  settings: z.record(z.string(), z.unknown()),
  categories: z
    .array(z.object({ categoryId: z.string().regex(/^[a-f0-9]{16}$/), data: categorySchema }))
    .max(500),
  panels: z
    .array(z.object({ panelId: z.string().regex(/^[a-f0-9]{16}$/), data: panelSchema }))
    .max(100)
});
export async function exportBackup(guildId) {
  const settings = await getSettings(guildId);
  return {
    version: 1,
    settings: settings.data,
    categories: (await ticketCategory.find({ guildId, deleted: false })).map((value) => ({
      categoryId: value.categoryId,
      data: { ...value.data, questions: [] }
    })),
    panels: (await ticketPanel.find({ guildId, deleted: false })).map((value) => ({
      panelId: value.panelId,
      data: value.data
    }))
  };
}
export async function validateBackup(guild, raw) {
  const value = backupSchema.parse(raw),
    cleaned = defaults();
  await guild.roles.fetch();
  await guild.channels.fetch();
  const validate = async (field, data) => {
    if (field.type === 'roles') {
      ensure(
        Array.isArray(data) &&
          data.length <= 20 &&
          data.every(
            (id) => typeof id === 'string' && guild.roles.cache.has(id) && id !== guild.id
          ),
        'invalid'
      );
    } else if (field.type === 'channel')
      ensure(
        typeof data === 'string' &&
          (!data || guild.channels.cache.get(data)?.type === (field.category ? 4 : 0)),
        'invalid'
      );
    else if (field.type === 'boolean') ensure(typeof data === 'boolean');
    else if (field.type === 'number')
      ensure(
        typeof data === 'number' &&
          Number.isFinite(data) &&
          data >= field.min &&
          data <= field.max &&
          (field.key.endsWith('idleHours') || Number.isInteger(data))
      );
    else if (field.type === 'choice') ensure(field.options.includes(data));
    else if (field.type === 'multi')
      ensure(Array.isArray(data) && data.every((item) => field.options.includes(item)));
    else if (field.type === 'categories')
      ensure(
        Array.isArray(data) &&
          data.every((id) => value.categories.some((item) => item.categoryId === id))
      );
    else ensure(typeof data === 'string');
  };
  for (const field of Object.values(setupFields).flat()) {
    const data =
      getPath(value.settings, field.key) ??
      (field.key.startsWith('logs.eventChannels.') ? '' : getPath(cleaned, field.key));
    await validate(field, data);
    setPath(cleaned, field.key, data);
  }
  cleaned.appearance = appearanceSchema.parse(value.settings.appearance);
  for (const category of value.categories) {
    ensure(!category.data.parentId || guild.channels.cache.get(category.data.parentId)?.type === 4);
    ensure(category.data.roleIds.every((id) => id !== guild.id && guild.roles.cache.has(id)));
  }
  for (const panel of value.panels) {
    ensure(!panel.data.channelId || guild.channels.cache.get(panel.data.channelId)?.type === 0);
    ensure(
      panel.data.categoryIds.every((id) => value.categories.some((item) => item.categoryId === id))
    );
  }
  ensure(new Set(value.categories.map((item) => item.categoryId)).size === value.categories.length);
  ensure(new Set(value.panels.map((item) => item.panelId)).size === value.panels.length);
  return { ...value, settings: cleaned };
}
export async function importBackup(app, guild, value) {
  await dirty(guild.id);
  for (const panel of await ticketPanel.find({
    guildId: guild.id,
    'messageIds.0': { $exists: true }
  })) {
    const wasDeleted = panel.deleted;
    panel.deleted = true;
    await panel.save();
    try {
      await syncPanel(app, guild, panel.panelId);
    } finally {
      await ticketPanel.updateOne(
        { guildId: guild.id, panelId: panel.panelId },
        { $set: { deleted: wasDeleted } }
      );
    }
  }
  const session = await startSession();
  try {
    await session.withTransaction(async () => {
      await ticketCategory.deleteMany({ guildId: guild.id }, { session });
      await ticketPanel.deleteMany({ guildId: guild.id }, { session });
      if (value.categories.length)
        await ticketCategory.insertMany(
          value.categories.map((item) => ({ ...item, guildId: guild.id })),
          { session }
        );
      if (value.panels.length)
        await ticketPanel.insertMany(
          value.panels.map((item) => ({ ...item, guildId: guild.id, messageIds: [] })),
          { session }
        );
      await guildSettings.updateOne(
        { guildId: guild.id },
        { $set: { data: value.settings }, $inc: { revision: 1 } },
        { session }
      );
    });
  } finally {
    await session.endSession();
  }
  return newId();
}
