// Copyright (c) 2026 Power Development
import { ticket, ticketCategory } from '../models/index.js';
import { authorize, can } from '../services/permissionService.js';
import { getSettings } from '../services/settingsService.js';
import { mutateTicket, closeTicket, createTicket } from '../services/ticketService.js';
import { row, button, modal, quiet } from '../interfaces/components.js';
import { ticketView } from '../interfaces/ticketView.js';
import { customId } from '../utils/customIds.js';
import { ensure } from '../utils/errors.js';
export async function routeTicket(app, interaction, parts, t) {
  let [action, ticketId, actorId] = parts;
  const settings = (await getSettings(interaction.guildId)).data;
  const value = await ticket.findOne({ guildId: interaction.guildId, ticketId });
  ensure(value, 'notFound');
  ensure(Number(parts[4] ?? 0) === (value.epoch ?? 0), 'expired');
  if (action === 'action') {
    ensure(interaction.isStringSelectMenu());
    action = interaction.values[0];
    ensure(['members', 'remove', 'rename', 'call'].includes(action), 'expired');
  }
  ensure(['close', 'closeConfirm', 'claim', 'unclaim', 'members', 'remove', 'rename',
    'renameSubmit', 'membersSubmit', 'removeSubmit', 'call', 'reopen', 'deleteChannel', 'deleteConfirm',
    'cancel', 'info', 'newLinked'].includes(action), 'expired');
  if (actorId) ensure(actorId === interaction.user.id, 'denied');
  if (action === 'cancel') return interaction.update({ content: t('cancel'), components: [] });
  const permission = { closeConfirm: 'close', unclaim: 'claim', rename: 'members',
    renameSubmit: 'members', membersSubmit: 'members', removeSubmit: 'members', remove: 'members', call: 'members', reopen: 'close',
    deleteChannel: 'delete', deleteConfirm: 'delete' }[action] ?? action;
  if (!['info', 'newLinked'].includes(action))
    authorize(interaction.member, settings, permission, value.categorySnapshot);
  const id = (name) => customId('ticket', name, ticketId, interaction.user.id, '', String(value.epoch ?? 0));
  if (action === 'deleteChannel') return interaction.reply({
    content: t('confirmText'), flags: 64,
    components: [row(button(id('deleteConfirm'), t('confirm'), 4), button(id('cancel'), t('cancel')))], ...quiet
  });
  if (action === 'rename') return interaction.showModal(
    modal(id('renameSubmit'), t('rename'), [{ id: 'name', label: t('name'), max: 100 }])
  );
  if (['members', 'remove'].includes(action))
    return interaction.showModal(
      modal(id(`${action}Submit`), t(action), [{ id: 'memberId', label: t('memberId'), max: 20 }])
    );
  if (['membersSubmit', 'removeSubmit'].includes(action)) ensure(interaction.isModalSubmit(), 'expired');
  await interaction.deferReply({ flags: 64 });
  if (action === 'info') {
    ensure(value.ownerId === interaction.user.id || can(interaction.member, settings, 'info', value.categorySnapshot), 'denied');
    const user = await app.client.users.fetch(value.ownerId);
    const payload = ticketView(interaction.guild, user, value, settings);
    return interaction.editReply({ ...payload, ...(payload.flags ? { flags: payload.flags | 64 } : {}) });
  }
  if (action === 'newLinked') {
    ensure(value.ownerId === interaction.user.id && value.status === 'closed', 'denied');
    const category = await ticketCategory.findOne({ guildId: interaction.guildId, categoryId: value.categoryId, deleted: false });
    ensure(category?.data.enabled, 'disabled');
    const channel = await interaction.guild.channels.fetch(value.channelId).catch((error) => {
      if (error.code !== 10003) throw error;
      return null;
    });
    ensure(!channel, 'invalid');
    const created = await createTicket(app, interaction.guild, interaction.member, value.categoryId, [], value.ticketId);
    return interaction.editReply({ content: `<#${created.channelId}>`, ...quiet });
  }
  if (action === 'close' || action === 'closeConfirm')
    await closeTicket(app, interaction.guild, interaction.member, ticketId);
  else await mutateTicket(app, interaction.guild, interaction.member, ticketId,
    ({ renameSubmit: 'rename', membersSubmit: 'members', removeSubmit: 'remove', deleteConfirm: 'deleteChannel' })[action] ?? action,
    interaction.isModalSubmit()
      ? interaction.fields.getTextInputValue(action === 'renameSubmit' ? 'name' : 'memberId')
      : undefined);
  return interaction.editReply({ content: `✅ ${t(action === 'call' ? 'called' : 'saved')}`, ...quiet });
}
