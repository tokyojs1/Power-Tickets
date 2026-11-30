// Copyright (c) 2026 Power Development
import { currentFields } from '../interfaces/setupView.js';
import { getPath, setPath } from '../interfaces/setupFields.js';
import { listCategories } from '../services/categoryService.js';
import { ensure } from '../utils/errors.js';
const clone = (value) => structuredClone(value);
export const editorActions = new Set([
  'field',
  'value',
  'input',
  'panelDesign',
  'addField',
  'clearFields'
]);
export async function applyEditorAction(interaction, session, settings, action) {
  const section = session.path[1],
    last = session.path.at(-1),
    fields = currentFields(session);
  if (action === 'field') {
    ensure(fields[Number(interaction.values[0])]);
    session.path.push(`field-${interaction.values[0]}`);
    session.page = 0;
  } else if (action === 'value' || action === 'input') {
    const field = fields[Number(last.slice(6))];
    ensure(last.startsWith('field-') && field);
    let value =
      action === 'input'
        ? interaction.fields.getTextInputValue('value').trim()
        : interaction.values;
    if (field.type === 'roles') {
      ensure(
        value.every(
          (roleId) => roleId !== interaction.guildId && interaction.guild.roles.cache.has(roleId)
        )
      );
    } else if (field.type === 'channel') {
      value = value[0] ?? '';
      ensure(
        !value || interaction.guild.channels.cache.get(value)?.type === (field.category ? 4 : 0)
      );
    } else if (field.type === 'boolean') {
      ensure(['true', 'false'].includes(value[0]));
      value = value[0] === 'true';
    } else if (field.type === 'choice') {
      value = value[0];
      ensure(field.options.includes(value));
    } else if (field.type === 'number') {
      value = Number(value);
      ensure(Number.isFinite(value) && value >= field.min && value <= field.max);
      if (!field.key.endsWith('idleHours')) ensure(Number.isInteger(value));
    } else if (field.type === 'color') ensure(/^#[a-f0-9]{6}$/i.test(value));
    else if (field.type === 'url' && value) ensure(new URL(value).protocol === 'https:');
    else if (field.type === 'multi') ensure(value.every((key) => field.options.includes(key)));
    else if (field.type === 'categories') {
      const options = (await listCategories(interaction.guildId))
        .slice(session.page * 25, session.page * 25 + 25)
        .map((item) => item.categoryId);
      ensure(value.every((key) => options.includes(key)));
      value = [
        ...(getPath(session.draft, field.key) ?? []).filter((key) => !options.includes(key)),
        ...value
      ];
    }
    setPath(session.draft, field.key, value);
    if (!['multi', 'categories'].includes(field.type)) session.path.pop();
  } else if (action === 'panelDesign') {
    ensure(section === 'panels');
    if (!session.draft.appearance) session.draft.appearance = clone(settings.appearance);
    session.path.push('panelDesign');
  } else if (action === 'addField' || action === 'clearFields') {
    ensure(section === 'design' || session.path.includes('panelDesign'));
    if (action === 'clearFields') session.draft.appearance.fields = [];
    else {
      ensure(session.draft.appearance.fields.length < 5);
      session.draft.appearance.fields.push({
        name: interaction.fields.getTextInputValue('name'),
        value: interaction.fields.getTextInputValue('value')
      });
    }
  }
}
