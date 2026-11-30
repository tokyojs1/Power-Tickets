// Copyright (c) 2026 Power Development
import {
  EmbedBuilder as Embed,
  RoleSelectMenuBuilder as Roles,
  ChannelSelectMenuBuilder as Channels,
  UserSelectMenuBuilder as Users,
  ChannelType as channelType
} from 'discord.js';
import { ticket, ticketBlacklist } from '../models/index.js';
import { listCategories } from '../services/categoryService.js';
import { ticketPanel } from '../models/index.js';
import { statistics, formatStatistics } from '../services/statisticsService.js';
import { translator } from '../locales/index.js';
import { row, button, select, quiet } from './components.js';
import { customId } from '../utils/customIds.js';
import {
  sections,
  setupFields,
  categoryFields,
  panelFields,
  getPath,
  fieldLabel
} from './setupFields.js';
export function currentFields(session) {
  const section = session.path[1];
  if (session.path.includes('panelDesign'))
    return setupFields.design
      .filter((field) => field.key !== 'visualMode')
      .map((field) => ({ ...field, key: field.key }));
  if (session.path.includes('entity')) return section === 'panels' ? panelFields : categoryFields;
  return setupFields[section] ?? [];
}
export async function setupView(guild, settings, session, notice = '') {
  const t = translator(settings.language),
    id = (action, arg = '') => customId('setup', session.sessionId, action, arg);
  const crumbs = session.path.map((key) =>
    key === 'entity'
      ? session.draft.name
      : key === 'panelDesign'
        ? t('design')
        : key.startsWith('field-')
          ? fieldLabel(currentFields(session)[Number(key.slice(6))], settings.language)
          : t(key)
  );
  const embed = new Embed()
    .setTitle(t('setupTitle'))
    .setColor(settings.appearance.color)
    .setFooter({ text: `Power Development • ${crumbs.join(' ← ')} • ${session.page + 1}` });
  let rows = [];
  const section = session.path[1],
    last = session.path.at(-1),
    categories = await listCategories(guild.id);
  if (session.pending?.kind === 'confirm') {
    embed.setDescription(
      `${t('confirmText')}\n**${t(session.pending.action)}**\n${session.pending.summary ?? ''}`
    );
    rows.push(row(button(id('confirm'), t('confirm'), 4), button(id('cancel'), t('cancel'))));
  } else if (session.path.length === 1) {
    const panels = await ticketPanel.countDocuments({ guildId: guild.id, deleted: false });
    const [open, closed] = await Promise.all([
      ticket.countDocuments({ guildId: guild.id, status: 'open' }),
      ticket.countDocuments({ guildId: guild.id, status: 'closed' })
    ]);
    embed.setDescription(`${t('setupDescription')}

**${guild.name}**
${t('categories')}: ${categories.length}
${t('panels')}: ${panels}
${t('open')}: ${open}
${t('closed')}: ${closed}
${t('status')}: ${t(settings.enabled ? 'yes' : 'no')}
${settings.visualMode}`);
    rows = [
      row(
        select(
          id('nav'),
          t('select'),
          sections.map((key) => ({ label: t(key), value: key }))
        )
      ),
      row(
        button(id('refresh'), t('refresh')),
        button(id('dismiss'), t('dismiss'))
      )
    ];
  } else if (last.startsWith('field-')) {
    const field = currentFields(session)[Number(last.slice(6))],
      label = fieldLabel(field, settings.language),
      current = getPath(session.draft, field.key),
      optionLabel = (value) => t(field.key === 'interactionMode' && value === 'select' ? 'menu' : value);
    embed.setDescription(
      `**${label}**
${Array.isArray(current) ? current.join(', ') || '—' : field.type === 'choice' ? optionLabel(current) : String(current ?? '—')}`.slice(0, 3500)
    );
    if (field.type === 'roles') {
      const menu = new Roles()
        .setCustomId(id('value'))
        .setPlaceholder(label)
        .setMinValues(0)
        .setMaxValues(20);
      if (current?.length)
        menu.setDefaultRoles(...current.filter((key) => guild.roles.cache.has(key)).slice(0, 20));
      rows.push(row(menu));
    } else if (field.type === 'channel' && field.category) {
      const channels = await guild.channels.fetch();
      const all = [...channels.values()]
        .filter((channel) => channel?.type === channelType.GuildCategory)
        .sort((left, right) => left.rawPosition - right.rawPosition || left.id.localeCompare(right.id));
      const options = all.slice(session.page * 25, session.page * 25 + 25).map((channel) => ({
        label: channel.name,
        value: channel.id,
        default: channel.id === current
      }));
      rows.push(row(options.length
        ? select(id('value'), label, options, 1, 0)
        : button(id('refresh'), t('noDiscordCategories')).setDisabled(true)));
      if (all.length > 25)
        rows.push(row(
          button(id('prev'), t('previous')).setDisabled(!session.page),
          button(id('next'), t('next')).setDisabled((session.page + 1) * 25 >= all.length)
        ));
    } else if (field.type === 'channel') {
      const menu = new Channels()
        .setCustomId(id('value'))
        .setPlaceholder(label)
        .setMinValues(0)
        .setMaxValues(1)
        .setChannelTypes(channelType.GuildText);
      if (current && guild.channels.cache.has(current)) menu.setDefaultChannels(current);
      rows.push(row(menu));
    } else if (['boolean', 'choice', 'multi', 'categories'].includes(field.type)) {
      const all =
        field.type === 'categories'
          ? categories.map((value) => ({ label: value.data.name, value: value.categoryId }))
          : field.type === 'boolean'
            ? [
                { label: t('yes'), value: 'true' },
                { label: t('no'), value: 'false' }
              ]
            : field.options.map((value) => ({ label: optionLabel(value), value }));
      const options = all
        .slice(session.page * 25, session.page * 25 + 25)
        .map((option) => ({
          ...option,
          default: Array.isArray(current)
            ? current.includes(option.value)
            : String(current) === option.value
        }));
      if (options.length)
        rows.push(
          row(
            select(
              id('value'),
              label,
              options,
              ['multi', 'categories'].includes(field.type) ? options.length : 1,
              ['multi', 'categories'].includes(field.type) ? 0 : 1
            )
          )
        );
      if (all.length > 25)
        rows.push(
          row(
            button(id('prev'), t('previous')).setDisabled(!session.page),
            button(id('next'), t('next')).setDisabled((session.page + 1) * 25 >= all.length)
          )
        );
    } else rows.push(row(button(id('input'), t('edit'), 1)));
  } else if (last === 'entity') {
    embed.setDescription(`**${session.draft.name}**
${session.draft.description ?? ''}`);
    rows.push(
      row(
        select(
          id('field'),
          t('edit'),
          currentFields(session).map((field, index) => ({
            label: fieldLabel(field, settings.language),
            value: String(index)
          }))
        )
      )
    );
    if (section === 'panels')
      rows.push(
        row(
          button(id('save'), t('save'), 3),
          button(id('preview'), t('preview')),
          button(id('publish'), t('publish'), 1),
          button(id('delete'), t('delete'), 4)
        ),
        row(button(id('panelDesign'), t('design')))
      );
    else
      rows.push(
        row(
          button(id('save'), t('save'), 3),
          button(id('copy'), t('copy')),
          button(id('delete'), t('delete'), 4)
        )
      );
  } else if (last === 'panelDesign') {
    embed.setDescription(t('design'));
    rows.push(
      row(
        select(
          id('field'),
          t('edit'),
          currentFields(session).map((field, index) => ({
            label: fieldLabel(field, settings.language),
            value: String(index)
          }))
        )
      ),
      row(button(id('save'), t('save'), 3), button(id('preview'), t('preview'))),
      row(button(id('addField'), t('addField')), button(id('clearFields'), t('clearFields')))
    );
  } else if (['categories', 'panels'].includes(section)) {
    const values =
      section === 'panels'
        ? await ticketPanel.find({ guildId: guild.id, deleted: false }).sort({ createdAt: 1 })
        : categories;
    const slice = values.slice(session.page * 20, session.page * 20 + 20);
    embed.setDescription(`${t(section)}

${slice.map((value, index) => `${session.page * 20 + index + 1}. ${value.data.name}`).join('\n') || t('none')}`);
    if (slice.length)
      rows.push(
        row(
          select(
            id('entity'),
            t('select'),
            slice.map((value) => ({
              label: value.data.name,
              value: value.panelId ?? value.categoryId
            }))
          )
        )
      );
    rows.push(row(button(id('add'), t('add'), 1)));
    rows.push(
      row(
        button(id('prev'), t('previous')).setDisabled(!session.page),
        button(id('next'), t('next')).setDisabled((session.page + 1) * 20 >= values.length)
      )
    );
  } else if (section === 'stats') {
    embed.setDescription(
      formatStatistics(await statistics(guild.id, Number(session.draft.days ?? 0)), t)
    );
    rows.push(
      row(
        select(id('period'), t('select'), [
          { label: t('all'), value: '0' },
          { label: t('day'), value: '1' },
          { label: t('week'), value: '7' },
          { label: t('month'), value: '30' }
        ])
      )
    );
  } else if (last === 'blacklist') {
    const blocked = await ticketBlacklist.find({ guildId: guild.id }).limit(30);
    embed.setDescription(blocked.map((value) => `<@${value.userId}>`).join('\n') || t('none'));
    rows.push(
      row(
        new Users()
          .setCustomId(id('blacklistAdd'))
          .setPlaceholder(t('blacklistAdd'))
          .setMaxValues(1)
      ),
      row(
        new Users()
          .setCustomId(id('blacklistRemove'))
          .setPlaceholder(t('blacklistRemove'))
          .setMaxValues(1)
      )
    );
  } else {
    const fields = currentFields(session);
    embed.setDescription(`${t(section)}

${fields
  .map((field) => {
    const value = getPath(session.draft, field.key);
    return `**${fieldLabel(field, settings.language)}**: ${Array.isArray(value) ? value.join(', ') || '—' : String(value ?? '—')}`;
  })
  .join('\n')
  .slice(0, 3500)}`);
    if (fields.length)
      rows.push(
        row(
          select(
            id('field'),
            t('edit'),
            fields.map((field, index) => ({
              label: fieldLabel(field, settings.language),
              value: String(index)
            }))
          )
        ),
        row(button(id('save'), t('save'), 3))
      );
    if (section === 'design')
      rows.push(
        row(
          button(id('preview'), t('preview')),
          button(id('addField'), t('addField')),
          button(id('clearFields'), t('clearFields'))
        )
      );
    if (section === 'protection') rows.push(row(button(id('blacklist'), t('blacklist'))));
    if (section === 'staff') rows.push(row(button(id('staffList'), t('staffList'))));
  }
  if (session.path.length > 1)
    rows.push(
      row(
        button(id('back'), t('back')),
        button(id('home'), t('home')),
        button(id('refresh'), t('refresh'))
      )
    );
  if (notice) embed.setAuthor({ name: notice.slice(0, 256) });
  return { content: '', embeds: [embed], components: rows, ...quiet };
}
