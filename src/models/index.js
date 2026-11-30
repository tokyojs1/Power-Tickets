// Copyright (c) 2026 Power Development
import { model } from '../database/model.js';
const guildKey = (key) => [['guildId', key]];
export const guildSettings = model('guild_settings', {
  defaults: { revision: 0, syncedRevision: -1 },
  unique: [['guildId']]
});
export const ticketCategory = model('ticket_categories', {
  defaults: { deleted: false },
  unique: guildKey('categoryId')
});
export const ticketPanel = model('ticket_panels', {
  defaults: { deleted: false, messageIds: [] },
  unique: guildKey('panelId')
});
export const ticket = model('tickets', {
  defaults: {
    status: 'creating',
    claimedBy: null,
    answers: [],
    members: [],
    locked: false,
    epoch: 0,
    answersMessageIds: []
  },
  dates: [
    'closedAt',
    'lastActivityAt',
    'firstResponseAt',
    'warnedAt',
    'nextRetryAt',
    'ratingNextAt',
    'channelDeletedAt'
  ],
  unique: [...guildKey('ticketId'), ['guildId', 'ticketNumber']],
  indexes: [
    {
      keys: ['guildId', 'ownerId', 'categoryId', 'activeSlot'],
      unique: true,
      where: " WHERE json_type(document, '$.activeSlot') IN ('integer', 'real')"
    },
    { keys: ['guildId', 'channelId'] },
    { keys: ['status', 'lastActivityAt'] },
    { keys: ['status', 'nextRetryAt'] }
  ],
  validate(value) {
    if (!['creating', 'open', 'closing', 'closed', 'failed'].includes(value.status))
      throw new Error('Invalid ticket status');
  }
});
export const ticketRating = model('ticket_ratings', {
  dates: ['nextDeliveryAt'],
  unique: guildKey('ticketId'),
  validate(value) {
    if (
      value.score != null &&
      (!Number.isFinite(value.score) || value.score < 1 || value.score > 5)
    )
      throw new Error('Invalid rating score');
  }
});
export const ticketAuditLog = model('ticket_audit_logs', {
  indexes: [{ keys: ['guildId', 'createdAt'] }]
});
export const ticketBlacklist = model('ticket_blacklist', { unique: guildKey('userId') });
export const ticketCounter = model('ticket_counters', {
  defaults: { value: 0 },
  unique: [['guildId']]
});
export const staffActivity = model('staff_activity', {
  indexes: [{ keys: ['guildId', 'staffId', 'createdAt'] }]
});
export const setupSession = model('setup_sessions', {
  defaults: { path: [] },
  unique: guildKey('sessionId'),
  dates: ['expiresAt']
});
export const formSession = model('form_sessions', {
  defaults: { questions: [], answers: [] },
  unique: guildKey('sessionId'),
  dates: ['expiresAt']
});
export const jobLease = model('job_leases', { unique: guildKey('key'), dates: ['until'] });
export const models = [
  guildSettings,
  ticketCategory,
  ticketPanel,
  ticket,
  ticketRating,
  ticketAuditLog,
  ticketBlacklist,
  ticketCounter,
  staffActivity,
  setupSession,
  formSession,
  jobLease
];
