// Copyright (c) 2026 Power Development
import { guildSettings, ticket } from '../models/index.js';
export function defaults() {
  return {
    language: 'ar',
    enabled: true,
    interactionMode: 'buttons',
    visualMode: 'embed',
    appearance: {
      title: '⚡ Power Tickets',
      description: '{user} • {server}',
      color: '#5865F2',
      image: '',
      thumbnail: '',
      footer: 'Developed by Power Development',
      timestamp: true,
      fields: []
    },
    staff: { roleIds: [], adminRoleIds: [], hideAfterClaim: false },
    close: {
      reasonRequired: false,
      channelPolicy: 'keep',
      allowReopen: true
    },
    autoClose: {
      enabled: false,
      idleHours: 24
    },
    rating: { enabled: true, channelId: '' },
    logs: {
      channelId: '',
      eventChannels: {},
      events: [
        'open',
        'close',
        'claim',
        'unclaim',
        'members',
        'transfer',
        'rename',
        'settings',
        'delete',
        'reopen',
        'lock'
      ]
    },
    protection: { cooldownSeconds: 60, maxOpen: 3, requiredRoleIds: [], blockedRoleIds: [] }
  };
}
export async function getSettings(guildId) {
  let record = await guildSettings.findOneAndUpdate(
    { guildId },
    { $setOnInsert: { data: defaults() } },
    { upsert: true, returnDocument: 'after' }
  );
  if (record.data.schemaVersion !== 6) {
    const data = record.data;
    delete data.permissions;
    delete data.archive;
    delete data.close.archiveCategoryId;
    data.close.channelPolicy = data.close.channelPolicy === 'delete' ? 'delete' : 'keep';
    data.close.reasonRequired = false;
    data.rating = { channelId: '', ...data.rating };
    delete data.autoClose.excludeHigh;
    delete data.staff.allowOwnerTransfer;
    const removedEvents = ['priority', 'archive', 'archiveFailed'];
    data.logs.events = data.logs.events.filter((event) => !removedEvents.includes(event));
    for (const event of removedEvents) if (data.logs.eventChannels) delete data.logs.eventChannels[event];
    data.autoClose = { enabled: data.autoClose.enabled, idleHours: data.autoClose.idleHours };
    await ticket.updateMany({ guildId, status: 'archived' }, { $set: { status: 'closed' } });
    await ticket.updateMany({ guildId }, { $unset: { archiveError: '', attempts: '' } });
    data.schemaVersion = 6;
    record = await guildSettings.findOneAndUpdate(
      { guildId }, { $set: { data }, $inc: { revision: 1 } }, { returnDocument: 'after' }
    );
  }
  return record;
}
export async function changeSettings(guildId, updates) {
  const set = Object.fromEntries(
    Object.entries(updates).map(([key, value]) => [`data.${key}`, value])
  );
  await getSettings(guildId);
  return guildSettings.findOneAndUpdate(
    { guildId },
    { $set: set, $inc: { revision: 1 } },
    { returnDocument: 'after' }
  );
}
export async function dirty(guildId) {
  await guildSettings.updateOne({ guildId }, { $inc: { revision: 1 } });
}
