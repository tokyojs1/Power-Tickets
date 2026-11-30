// Copyright (c) 2026 Power Development
import { startSession } from '../database/connection.js';
import { ChannelType as channelType } from 'discord.js';
import { ticket, ticketCategory, ticketCounter, ticketBlacklist } from '../models/index.js';
import { newId } from '../utils/customIds.js';
import { ensure, AppError } from '../utils/errors.js';
import { getSettings } from './settingsService.js';
import { can, isAdmin, authorize, checkBot, overwrites } from './permissionService.js';
import { withLease } from './leaseService.js';
import { audit } from './loggingService.js';
import { refreshTicketView } from '../interfaces/ticketView.js';
import { interpolate, contextFor } from '../utils/validators.js';
import { sendRating } from './ratingService.js';
export async function reserveTicket(
  guildId,
  userId,
  category,
  settings,
  answers = [],
  previousTicketId = ''
) {
  try {
    await ticketCounter.updateOne({ guildId }, { $setOnInsert: { value: 0 } }, { upsert: true });
  } catch (error) {
    if (error.code !== 'SQLITE_DUPLICATE') throw error;
  }
  const session = await startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const counter = await ticketCounter.findOneAndUpdate(
        { guildId },
        { $inc: { value: 1 } },
        { returnDocument: 'after', session }
      );
      const active = await ticket
        .find({ guildId, ownerId: userId, activeSlot: { $exists: true } })
        .session(session);
      ensure(active.length < settings.protection.maxOpen, 'limit');
      ensure(
        !(await ticket
          .exists({
            guildId,
            ownerId: userId,
            status: { $ne: 'failed' },
            createdAt: {
              $gte: new Date(Date.now() - Math.max(5, settings.protection.cooldownSeconds) * 1000)
            }
          })
          .session(session)),
        'limit'
      );
      const used = active
        .filter((value) => value.categoryId === category.categoryId)
        .map((value) => value.activeSlot);
      const slot = Array.from({ length: category.data.maxOpen }, (_, index) => index).find(
        (value) => !used.includes(value)
      );
      ensure(slot !== undefined, 'limit');
      [result] = await ticket.create(
        [
          {
            guildId,
            ticketId: newId(),
            ticketNumber: counter.value,
            ownerId: userId,
            categoryId: category.categoryId,
            categorySnapshot: category.data,
            activeSlot: slot,
            answers,
            lastActivityAt: new Date(),
            previousTicketId,
            autoClose: category.data.autoClose
          }
        ],
        { session }
      );
    });
  } finally {
    await session.endSession();
  }
  return result;
}
export async function recoverCreation(app, guild, value, settings) {
  const channels = guild.channels.cache;
  let channel = channels.find((item) => item?.topic === `power-ticket:${value.ticketId}`);
  const category = value.categorySnapshot;
  if (!channel) {
    const parent = await guild.channels.fetch(category.parentId);
    ensure(parent?.type === channelType.GuildCategory, 'permissionsMissing');
    checkBot(parent, guild.members.me);
    const owner = await app.client.users.fetch(value.ownerId);
    const name =
      interpolate(category.ticketName, contextFor(guild, owner, value))
        .toLowerCase()
        .replace(/[^\p{L}\p{N}-]/gu, '-')
        .replace(/-+/g, '-')
        .slice(0, 95) || `ticket-${value.ticketNumber}`;
    channel = await guild.channels.create({
      name,
      type: channelType.GuildText,
      parent: parent.id,
      topic: `power-ticket:${value.ticketId}`,
      permissionOverwrites: overwrites(guild, value.ownerId, category, settings),
      reason: 'Power Tickets'
    });
  }
  value.channelId = channel.id;
  value.status = 'open';
  await value.save();
  await refreshTicketView(app, guild, value, settings);
  for (let index = value.answersMessageIds.length; index < value.answers.length; index++) {
    const answer = value.answers[index];
    const sent = await channel.send({
      embeds: [
        {
          color: Number.parseInt(category.color.slice(1), 16),
          title: answer.label,
          description: answer.value || '—'
        }
      ],
      allowedMentions: { parse: [] },
      nonce: `${value.ticketId}${index}`,
      enforceNonce: true
    });
    value.answersMessageIds.push(sent.id);
    await value.save();
  }
  const mentions = [],
    roleIds = [...new Set([...settings.staff.roleIds, ...category.roleIds])].filter((id) =>
      guild.roles.cache.has(id)
    );
  if (['owner', 'both'].includes(category.notification)) mentions.push(`<@${value.ownerId}>`);
  if (['staff', 'both'].includes(category.notification))
    mentions.push(...roleIds.map((id) => `<@&${id}>`));
  if (mentions.length)
    await channel.send({
      nonce: `${value.ticketId}ping`,
      enforceNonce: true,
      content: mentions.join(' '),
      allowedMentions: { users: [value.ownerId], roles: roleIds, parse: [] }
    });
  await audit(app, guild, settings, 'open', value.ownerId, value.ticketId);
  value.notificationsComplete = true;
  await value.save();
  return value;
}
export async function createTicket(
  app,
  guild,
  member,
  categoryId,
  answers = [],
  previousTicketId = ''
) {
  return withLease(guild.id, `open-${member.id}`, async () => {
    const settings = (await getSettings(guild.id)).data;
    const category = await ticketCategory.findOne({
      guildId: guild.id,
      categoryId,
      deleted: false
    });
    ensure(settings.enabled && category?.data.enabled, 'disabled');
    ensure(!(await ticketBlacklist.exists({ guildId: guild.id, userId: member.id })), 'denied');
    ensure(!settings.protection.blockedRoleIds.some((id) => member.roles.cache.has(id)), 'denied');
    ensure(
      !settings.protection.requiredRoleIds.length ||
        settings.protection.requiredRoleIds.some((id) => member.roles.cache.has(id)),
      'denied'
    );
    const parent = await guild.channels.fetch(category.data.parentId);
    ensure(parent?.type === channelType.GuildCategory, 'permissionsMissing');
    checkBot(parent, guild.members.me);
    const value = await reserveTicket(
      guild.id,
      member.id,
      category,
      settings,
      [],
      previousTicketId
    );
    try {
      return await recoverCreation(app, guild, value, settings);
    } catch (error) {
      value.lastError = error.message;
      await value.save();
      throw error;
    }
  });
}
export async function applyPermissions(guild, value, settings) {
  const channel = await guild.channels.fetch(value.channelId);
  ensure(channel, 'notFound');
  if (
    value.status === 'open' &&
    value.categorySnapshot.parentId &&
    channel.parentId !== value.categorySnapshot.parentId
  )
    await channel.setParent(value.categorySnapshot.parentId, { lockPermissions: false });
  await channel.permissionOverwrites.set(
    overwrites(
      guild,
      value.ownerId,
      value.categorySnapshot,
      settings,
      value.claimedBy,
      value.locked || value.status !== 'open',
      value.members,
      value.status !== 'open'
    )
  );
  return channel;
}
export async function finishClose(app, guild, value, settings) {
  await applyPermissions(guild, value, settings);
  const channelPolicy = value.autoDelete ? 'delete' : settings.close.channelPolicy;
  const channel = await guild.channels.fetch(value.channelId);
  if (channelPolicy === 'delete') {
    await channel.delete('Power Tickets');
    value.channelDeletedAt = new Date();
  } else {
    value.status = 'closed';
    await refreshTicketView(app, guild, value, settings);
  }
  value.status = 'closed';
  value.lastError = '';
  value.nextRetryAt = null;
  value.activeSlot = undefined;
  await value.save();
  if (settings.rating.enabled) await sendRating(app, value, settings);
  return value;
}
export async function closeTicket(app, guild, member, ticketId, reason = '', automatic = false) {
  return withLease(guild.id, `ticket-${ticketId}`, async () => {
    const settings = (await getSettings(guild.id)).data;
    const value = await ticket.findOne({ guildId: guild.id, ticketId });
    ensure(value, 'notFound');
    if (!automatic) authorize(member, settings, 'close', value.categorySnapshot);
    ensure(value.status === 'open', 'busy');
    if (automatic) {
      ensure(settings.autoClose.enabled &&
        Date.now() - value.lastActivityAt.getTime() >= settings.autoClose.idleHours * 3600000, 'busy');
    }
    value.autoDelete = automatic;
    value.status = 'closing';
    value.closedAt = new Date();
    value.closedBy = member.id;
    value.ratingStaffId = value.claimedBy || (!automatic ? member.id : null);
    value.closeReason = reason.slice(0, 1000);
    value.nextRetryAt = new Date();
    await value.save();
    await audit(app, guild, settings, 'close', member.id, value.ticketId, {
      reason: value.closeReason
    });
    return finishClose(app, guild, value, settings);
  });
}
export async function deleteInactiveTicket(app, guild, ticketId) {
  return withLease(guild.id, `ticket-${ticketId}`, async () => {
    const settings = (await getSettings(guild.id)).data;
    const value = await ticket.findOne({ guildId: guild.id, ticketId });
    ensure(value && value.status === 'closed' && !value.channelDeletedAt, 'busy');
    ensure(settings.autoClose.enabled &&
      Date.now() - (value.lastActivityAt ?? value.createdAt).getTime() >= settings.autoClose.idleHours * 3600000, 'busy');
    value.autoDelete = true;
    await value.save();
    return finishClose(app, guild, value, settings);
  });
}
export async function mutateTicket(app, guild, member, ticketId, action, input) {
  return withLease(guild.id, `ticket-${ticketId}`, async () => {
    const settings = (await getSettings(guild.id)).data;
    const value = await ticket.findOne({ guildId: guild.id, ticketId });
    ensure(value, 'notFound');
    const permission =
      {
        unclaim: 'claim',
        rename: 'members',
        remove: 'members',
        reopen: 'close',
        deleteChannel: 'delete'
      }[action] ?? action;
    ensure(['claim', 'unclaim', 'members', 'remove', 'rename', 'call', 'reopen', 'deleteChannel'].includes(action), 'invalid');
    authorize(member, settings, action === 'call' ? 'members' : permission, value.categorySnapshot);
    const channel = await guild.channels.fetch(value.channelId);
    ensure(channel, 'notFound');
    if (action === 'deleteChannel') {
      ensure(value.status === 'closed', 'invalid');
      await channel.delete('Power Tickets');
      value.channelDeletedAt = new Date();
      value.activeSlot = undefined;
      await value.save();
      await audit(app, guild, settings, 'delete', member.id, ticketId);
      return value;
    }
    if (action === 'reopen') {
      ensure(settings.close.allowReopen && value.status === 'closed', 'denied');
      const category = await ticketCategory.findOne({
        guildId: guild.id,
        categoryId: value.categoryId,
        deleted: false
      });
      ensure(category?.data.enabled, 'disabled');
      const dbSession = await startSession();
      try {
        await dbSession.withTransaction(async () => {
          await ticketCounter.updateOne(
            { guildId: guild.id },
            { $inc: { value: 1 } },
            { session: dbSession }
          );
          const active = await ticket
            .find({ guildId: guild.id, ownerId: value.ownerId, activeSlot: { $exists: true } })
            .session(dbSession);
          ensure(active.length < settings.protection.maxOpen, 'limit');
          const used = active
            .filter((item) => item.categoryId === value.categoryId)
            .map((item) => item.activeSlot);
          const slot = Array.from({ length: category.data.maxOpen }, (_, index) => index).find(
            (item) => !used.includes(item)
          );
          ensure(slot !== undefined, 'limit');
          value.epoch = (value.epoch ?? 0) + 1;
          value.permissionRevision = -1;
          value.activeSlot = slot;
          value.status = 'open';
          value.closedAt = null;
          value.closedBy = '';
          value.closeReason = '';
          value.locked = false;
          value.ratingNextAt = null;
          value.warnedAt = null;
          value.lastActivityAt = new Date();
          value.autoDelete = false;
          await value.save({ session: dbSession });
        });
      } finally {
        await dbSession.endSession();
      }
      if (category.data.parentId)
        await channel.setParent(category.data.parentId, { lockPermissions: false });
    } else {
      ensure(value.status === 'open', 'busy');
      if (action === 'call') {
        input = value.ownerId;
        const target = await app.client.users.fetch(input);
        ensure(target && !target.bot, 'invalid');
        const { translator } = await import('../locales/index.js');
        const t = translator(settings.language);
        try {
          await target.send({ content: `${t('callPrompt')} **${guild.name}**\nhttps://discord.com/channels/${guild.id}/${value.channelId}`, allowedMentions: { parse: [] } });
        } catch (error) {
          if (error.code === 50007) throw new AppError('dmUnavailable');
          throw error;
        }
      } else if (action === 'claim') {
        ensure(!value.claimedBy, 'busy');
        value.claimedBy = member.id;
      } else if (action === 'unclaim') {
        ensure(value.claimedBy === member.id, 'denied');
        value.claimedBy = null;
      } else if (action === 'members' || action === 'remove') {
        ensure(typeof input === 'string' && /^\d{17,20}$/.test(input.trim()), 'invalid');
        input = input.trim();
        const target = await guild.members.fetch(input).catch((error) => {
          if (error.code !== 10007) throw error;
          return null;
        });
        ensure(target && !target.user.bot, 'invalid');
        if (action === 'remove') {
          ensure(
            input !== value.ownerId &&
              !isAdmin(target, settings) &&
              !can(target, settings, 'claim', value.categorySnapshot),
            'denied'
          );
          value.members = value.members.filter((id) => id !== input);
        } else if (action === 'members') {
          ensure(value.members.length < 30 || value.members.includes(input), 'limit');
          value.members = [...new Set([...value.members, input])];
        }
      } else if (action === 'rename') {
        ensure(typeof input === 'string' && input.trim().length > 0 && input.length <= 100);
        input = input.trim();
        await channel.setName(input);
      } else throw new AppError('invalid');
      value.permissionRevision = -1;
      await value.save();
    }
    await applyPermissions(guild, value, settings);
    await refreshTicketView(app, guild, value, settings);
    await audit(app, guild, settings, action, member.id, ticketId, { input });
    return value;
  });
}
