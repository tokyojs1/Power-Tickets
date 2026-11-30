// Copyright (c) 2026 Power Development
import {
  ActionRowBuilder as ActionRow,
  ButtonBuilder as Button,
  StringSelectMenuBuilder as Select,
  ModalBuilder as Modal,
  TextInputBuilder as Input,
  LabelBuilder as Label
} from 'discord.js';
export const row = (...components) => new ActionRow().addComponents(...components);
export const button = (id, label, style = 2) =>
  new Button().setCustomId(id).setLabel(label).setStyle(style);
export function select(id, placeholder, options, max = 1, min = 1) {
  return new Select()
    .setCustomId(id)
    .setPlaceholder(placeholder.slice(0, 150))
    .setMinValues(min)
    .setMaxValues(Math.min(max, options.length))
    .addOptions(options.map((value) => ({ ...value, label: value.label.slice(0, 100) })));
}
export function modal(id, title, fields) {
  const value = new Modal().setCustomId(id).setTitle(title.slice(0, 45));
  for (const field of fields) {
    const input = new Input()
      .setCustomId(field.id)
      .setStyle(field.style ?? 1)
      .setRequired(field.required ?? true)
      .setMaxLength(field.max ?? 1000);
    if (field.value) input.setValue(String(field.value).slice(0, field.max ?? 1000));
    value.addLabelComponents(
      new Label().setLabel(field.label.slice(0, 45)).setTextInputComponent(input)
    );
  }
  return value;
}
export const quiet = { allowedMentions: { parse: [], repliedUser: false } };
