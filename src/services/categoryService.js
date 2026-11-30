// Copyright (c) 2026 Power Development
import { ticketCategory } from '../models/index.js';
import { newId } from '../utils/customIds.js';
import { categorySchema } from '../utils/validators.js';
import { dirty } from './settingsService.js';
export function categoryDefaults() {
  return {
    name: '',
    description: '',
    emoji: '🎫',
    ticketName: 'ticket-{ticket}',
    roleIds: [],
    parentId: '',
    enabled: true,
    order: 0,
    maxOpen: 1,
    welcome: '{user} • {category}',
    color: '#5865F2',
    buttonLabel: '',
    buttonStyle: 'primary',
    notification: 'both',
    questions: [],
    autoClose: { enabled: false, idleHours: 24, warningMinutes: 60 }
  };
}
export async function saveCategory(guildId, categoryId, data) {
  const saved = await ticketCategory.findOneAndUpdate(
    { guildId, categoryId },
    { $set: { data: categorySchema.parse(data), deleted: false } },
    { upsert: true, returnDocument: 'after' }
  );
  await dirty(guildId);
  return saved;
}
export async function deleteCategory(guildId, categoryId) {
  await ticketCategory.updateOne({ guildId, categoryId }, { $set: { deleted: true } });
  await dirty(guildId);
}
export async function copyCategory(guildId, source) {
  return saveCategory(guildId, newId(), {
    ...source.data,
    name: `${source.data.name.slice(0, 70)} (copy)`
  });
}
export const listCategories = (guildId) =>
  ticketCategory.find({ guildId, deleted: false }).sort({ 'data.order': 1, createdAt: 1 });
