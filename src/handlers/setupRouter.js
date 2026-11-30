// Copyright (c) 2026 Power Development
import { setupSession, ticketCategory, ticketPanel } from '../models/index.js';
import { getSettings } from '../services/settingsService.js';
import { authorizeSetup, authorize } from '../services/permissionService.js';
import { categoryDefaults, saveCategory } from '../services/categoryService.js';
import { savePanel } from '../services/panelService.js';
import { newId, customId } from '../utils/customIds.js';
import { ensure } from '../utils/errors.js';
import { translator } from '../locales/index.js';
import { modal } from '../interfaces/components.js';
import { setupView, currentFields } from '../interfaces/setupView.js';
import { sections, getPath, fieldLabel } from '../interfaces/setupFields.js';
import { editorActions, applyEditorAction } from './setupEditor.js';
import { applySetupAction } from './setupActions.js';
import { withLease } from '../services/leaseService.js';
const clone = (value) => structuredClone(value);
export async function startSetup(interaction) {
  const settings = (await getSettings(interaction.guildId)).data;
  authorizeSetup(interaction.member, settings);
  await interaction.deferReply({ flags: 64 });
  const session = await setupSession.create({
    guildId: interaction.guildId,
    userId: interaction.user.id,
    sessionId: newId(),
    path: ['home'],
    page: 0,
    draft: {},
    expiresAt: new Date(Date.now() + 1800000)
  });
  await interaction.editReply(await setupView(interaction.guild, settings, session));
}
export async function routeSetup(app, interaction, parts) {
  const [sessionId, action, arg] = parts;
  return withLease(interaction.guildId, `setup-${sessionId}`, async () => {
    const session = await setupSession.findOne({
      guildId: interaction.guildId,
      sessionId,
      userId: interaction.user.id,
      expiresAt: { $gt: new Date() }
    });
    ensure(session, 'expired');
    const settings = (await getSettings(interaction.guildId)).data;
    const t = translator(settings.language);
    authorizeSetup(interaction.member, settings);
    const section = session.path[1];
    ensure(!section || sections.includes(section), 'expired');
    ensure(!['questions', 'question', 'questionAdd', 'questionEdit', 'questionDelete', 'questionUp', 'questionDown'].includes(action), 'expired');
    if (section && !['categories', 'panels', 'stats'].includes(section))
      authorize(interaction.member, settings, 'settings');
    if (section === 'stats') authorize(interaction.member, settings, 'stats');
    ensure(!['export', 'import', 'reset'].includes(action), 'expired');
    if (['blacklist', 'blacklistAdd', 'blacklistRemove'].includes(action))
      ensure(section === 'protection');
    if (['panelDesign', 'publish'].includes(action)) ensure(section === 'panels');
    if (['addField', 'clearFields'].includes(action))
      ensure(section === 'design' || session.path.includes('panelDesign'));
    if (['add', 'create', 'entity', 'copy', 'delete'].includes(action))
      ensure(['categories', 'panels'].includes(section));
    if (section === 'categories')
      authorize(interaction.member, settings, 'manageCategories');
    if (section === 'panels') authorize(interaction.member, settings, 'managePanels');
    const id = (name, value = '') => customId('setup', sessionId, name, value);
    const fields = currentFields(session),
      last = session.path.at(-1);
    if (action === 'dismiss') {
      await setupSession.deleteOne({ _id: session._id });
      return interaction.update({ content: '⚡', embeds: [], components: [] });
    }
    if (action === 'add') {
      ensure(['categories', 'panels'].includes(section));
      return interaction.showModal(
        modal(
          id('create'),
          t('add'),
          (section === 'panels' ? ['name'] : ['name', 'description', 'emoji', 'ticketName']).map(
            (key) => ({
              id: key,
              label: t(key),
              value: key === 'emoji' ? '🎫' : key === 'ticketName' ? 'ticket-{ticket}' : '',
              required: key !== 'description',
              max: key === 'description' ? 100 : 80
            })
          )
        )
      );
    }
    if (action === 'input' && !interaction.isModalSubmit()) {
      const field = fields[Number(last.slice(6))];
      ensure(last.startsWith('field-') && field);
      return interaction.showModal(
        modal(id('input'), fieldLabel(field, settings.language), [
          {
            id: 'value',
            label: fieldLabel(field, settings.language),
            value: String(getPath(session.draft, field.key) ?? ''),
            required:
              !['url', 'text', 'paragraph'].includes(field.type) ||
              ['name', 'ticketName', 'appearance.title'].includes(field.key),
            style: field.type === 'paragraph' ? 2 : 1,
            max: field.max ?? 500
          }
        ])
      );
    }
    if (action === 'addField' && !interaction.isModalSubmit())
      return interaction.showModal(
        modal(id('addField'), t('addField'), [
          { id: 'name', label: t('name'), max: 100 },
          { id: 'value', label: t('value'), max: 250, style: 2 }
        ])
      );
    await interaction.deferUpdate();
    interaction.powerUpdate = true;
    let notice = '';
    if (action === 'nav') {
      const destination = interaction.values[0];
      ensure(sections.includes(destination));
      if (['categories'].includes(destination))
        authorize(interaction.member, settings, 'manageCategories');
      else if (destination === 'panels') authorize(interaction.member, settings, 'managePanels');
      else if (destination === 'stats') authorize(interaction.member, settings, 'stats');
      else authorize(interaction.member, settings, 'settings');
      session.path = ['home', destination];
      session.page = 0;
      session.draft = clone(settings);
      session.pending = null;
    } else if (action === 'home') {
      session.path = ['home'];
      session.page = 0;
      session.pending = null;
    } else if (action === 'back' || action === 'cancel') {
      if (session.pending) session.pending = null;
      else if (session.path.length > 1) session.path.pop();
      session.page = 0;
    } else if (action === 'prev' || action === 'next')
      session.page = Math.max(0, session.page + (action === 'next' ? 1 : -1));
    else if (action === 'entity') {
      ensure(['categories', 'panels'].includes(section));
      const value = await (section === 'panels' ? ticketPanel : ticketCategory).findOne({
        guildId: interaction.guildId,
        [section === 'panels' ? 'panelId' : 'categoryId']: interaction.values[0],
        deleted: false
      });
      ensure(value, 'notFound');
      session.selectedId = interaction.values[0];
      session.draft = clone(value.data);
      session.path = ['home', section, 'entity'];
      session.page = 0;
    } else if (action === 'create') {
      ensure(['categories', 'panels'].includes(section));
      session.selectedId = newId();
      if (section === 'panels') {
        session.draft = {
          name: interaction.fields.getTextInputValue('name'),
          channelId: '',
          categoryIds: [],
          interactionMode: 'inherit',
          visualMode: 'inherit',
          appearance: null
        };
        await savePanel(interaction.guildId, session.selectedId, session.draft);
      } else {
        session.draft = {
          ...categoryDefaults(),
          ...Object.fromEntries(
            ['name', 'description', 'emoji', 'ticketName'].map((key) => [
              key,
              interaction.fields.getTextInputValue(key)
            ])
          )
        };
        await saveCategory(interaction.guildId, session.selectedId, session.draft);
      }
      session.path.push('entity');
      notice = t('saved');
    } else if (editorActions.has(action)) {
      await applyEditorAction(interaction, session, settings, action);
      if (['value', 'input', 'addField', 'clearFields'].includes(action)) {
        await session.save();
        notice = await applySetupAction(app, interaction, session, settings, t, 'save');
      }
    } else notice = await applySetupAction(app, interaction, session, settings, t, action);
    session.expiresAt = new Date(Date.now() + 1800000);
    await session.save();
    const currentSettings = (await getSettings(interaction.guildId)).data;
    await interaction.editReply(
      await setupView(interaction.guild, currentSettings, session, notice)
    );
  });
}
