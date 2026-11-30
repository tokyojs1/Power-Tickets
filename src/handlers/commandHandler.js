// Copyright (c) 2026 Power Development
import { SlashCommandBuilder as Command, PermissionFlagsBits as permissions } from 'discord.js';
import { ticket } from '../models/index.js';
import { startSetup } from './setupRouter.js';
import { getSettings } from '../services/settingsService.js';
import { authorize, can } from '../services/permissionService.js';
import { statistics, formatStatistics } from '../services/statisticsService.js';
import { row, button, quiet } from '../interfaces/components.js';
import { customId } from '../utils/customIds.js';
import { ensure } from '../utils/errors.js';
export const commands = [
  new Command()
    .setName('setup')
    .setDescription('Power Tickets control panel / لوحة الإعدادات')
    .setDefaultMemberPermissions(permissions.ManageGuild),
  new Command()
    .setName('ticket')
    .setDescription('Manage a ticket / إدارة تكت')
    .addIntegerOption((option) =>
      option.setName('number').setDescription('Ticket number / رقم التكت').setMinValue(1).setAutocomplete(true)
    ),
  new Command()
    .setName('stats')
    .setDescription('Ticket statistics / الإحصائيات')
    .addIntegerOption((option) =>
      option
        .setName('days')
        .setDescription('Period in days / الفترة بالأيام')
        .setMinValue(1)
        .setMaxValue(36500)
    ),
  new Command().setName('help').setDescription('Power Tickets help / المساعدة'),
  new Command().setName('ping').setDescription('Bot latency / سرعة الاستجابة')
].map((command) => command.setContexts(0).setIntegrationTypes(0).toJSON());
export async function commandHandler(app, interaction, t) {
  ensure(commands.some(command => command.name === interaction.commandName), 'expired');
  const settings = (await getSettings(interaction.guildId)).data;
  if (interaction.isAutocomplete()) {
    const query = {
      guildId: interaction.guildId,
      ...(!can(interaction.member, settings, 'info') ? { ownerId: interaction.user.id } : {})
    };
    const number = Number(interaction.options.getFocused());
    if (number > 0) query.ticketNumber = number;
    const values = await ticket.find(query).sort({ createdAt: -1 }).limit(25);
    return interaction.respond(
      values.map((value) => ({
        name: `#${value.ticketNumber} • ${value.categorySnapshot.name}`.slice(0, 100),
        value: value.ticketNumber
      }))
    );
  }
  if (interaction.commandName === 'setup') return startSetup(interaction);
  await interaction.deferReply({ flags: 64 });
  if (interaction.commandName === 'help')
    return interaction.editReply({ content: t('helpText'), ...quiet });
  if (interaction.commandName === 'ping')
    return interaction.editReply({
      content: `⚡ ${app.client.ws.ping} ms • ${Date.now() - interaction.createdTimestamp} ms`
    });
  if (interaction.commandName === 'stats') {
    authorize(interaction.member, settings, 'stats');
    return interaction.editReply({
      content: formatStatistics(
        await statistics(interaction.guildId, interaction.options.getInteger('days') ?? 0),
        t
      ),
      ...quiet
    });
  }
  const number = interaction.options.getInteger('number');
  const value = await ticket.findOne({
    guildId: interaction.guildId,
    ...(number ? { ticketNumber: number } : { channelId: interaction.channelId })
  });
  ensure(value, 'notFound');
  ensure(
    value.ownerId === interaction.user.id ||
      can(interaction.member, settings, 'info', value.categorySnapshot),
    'denied'
  );
  return interaction.editReply({
    content: `🎫 #${value.ticketNumber} • ${t(value.status)}
<#${value.channelId}>`,
    components: [
      row(
        button(
          customId('ticket', 'info', value.ticketId, '', '', String(value.epoch ?? 0)),
          t('info')
        )
      ),
      ...(value.status === 'closed'
        ? [
            row(
              button(
                customId('ticket', 'reopen', value.ticketId, '', '', String(value.epoch ?? 0)),
                t('reopen')
              ),
              button(
                customId('ticket', 'newLinked', value.ticketId, '', '', String(value.epoch ?? 0)),
                t('newLinked')
              )
            )
          ]
        : [])
    ],
    ...quiet
  });
}
