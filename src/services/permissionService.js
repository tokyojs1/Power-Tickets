// Copyright (c) 2026 Power Development
import { PermissionFlagsBits as permissions } from 'discord.js';
import { ensure } from '../utils/errors.js';
const hasRole = (member, ids = []) => ids.some((id) => member.roles.cache.has(id));
export function isAdmin(member, settings) {
  return (
    member.permissions.has(permissions.Administrator) ||
    hasRole(member, settings.staff.adminRoleIds)
  );
}
export function can(member, settings, action, category = {}) {
  if (isAdmin(member, settings)) return true;
  return ['claim', 'close', 'members', 'info', 'stats'].includes(action) &&
    hasRole(member, [...settings.staff.roleIds, ...(category.roleIds ?? [])]);
}
export function authorize(member, settings, action, category) {
  ensure(can(member, settings, action, category), 'denied');
}
export function authorizeSetup(member, settings) {
  ensure(
    isAdmin(member, settings) ||
      ['settings', 'manageCategories', 'managePanels', 'stats'].some((action) =>
        can(member, settings, action)
      ),
    'denied'
  );
}
export function checkBot(channel, member) {
  const required = [
    permissions.ViewChannel,
    permissions.SendMessages,
    permissions.EmbedLinks,
    permissions.AttachFiles,
    permissions.ReadMessageHistory,
    permissions.ManageChannels,
    permissions.ManageRoles,
    permissions.ManageMessages
  ];
  ensure(channel.permissionsFor(member)?.has(required), 'permissionsMissing');
}
export function overwrites(
  guild,
  ownerId,
  category,
  settings,
  claimedBy = null,
  locked = false,
  members = [],
  closed = false
) {
  const allow = [
    permissions.ViewChannel,
    permissions.ReadMessageHistory,
    permissions.SendMessages,
    permissions.AttachFiles,
    permissions.EmbedLinks
  ];
  const staffAllow = closed ? allow.filter((value) => value !== permissions.SendMessages) : allow,
    staffDeny = closed ? [permissions.SendMessages] : [];
  const entries = new Map();
  const put = (id, type, grants, deny = []) => entries.set(id, { id, type, allow: grants, deny });
  put(guild.id, 0, [], [permissions.ViewChannel]);
  put(guild.members.me.id, 1, [
    ...allow,
    permissions.ManageChannels,
    permissions.ManageMessages,
    permissions.ManageRoles
  ]);
  if (!(settings.staff.hideAfterClaim && claimedBy))
    for (const id of new Set([...settings.staff.roleIds, ...category.roleIds]))
      if (guild.roles.cache.has(id)) put(id, 0, staffAllow, staffDeny);
  for (const id of settings.staff.adminRoleIds)
    if (guild.roles.cache.has(id)) put(id, 0, staffAllow, staffDeny);
  for (const id of members)
    put(
      id,
      1,
      locked ? allow.filter((value) => value !== permissions.SendMessages) : allow,
      locked ? [permissions.SendMessages] : []
    );
  put(
    ownerId,
    1,
    closed ? [] : locked ? allow.filter((value) => value !== permissions.SendMessages) : allow,
    closed ? [permissions.ViewChannel, permissions.SendMessages] : locked ? [permissions.SendMessages] : []
  );
  if (claimedBy && !(closed && claimedBy === ownerId)) put(claimedBy, 1, staffAllow, staffDeny);
  ensure(entries.size <= 100, 'limit');
  return [...entries.values()];
}
