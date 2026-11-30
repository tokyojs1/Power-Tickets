// Copyright (c) 2026 Power Development
import { ticketCategory } from '../models/index.js';
import { validatePanel, syncPanel } from '../services/panelService.js';
import { createTicket } from '../services/ticketService.js';
import { ensure } from '../utils/errors.js';
import { quiet } from '../interfaces/components.js';
export async function routeOpen(app, interaction, parts, t) {
  const [panelId, rawCategoryId] = parts;
  const categoryId = interaction.isStringSelectMenu() ? interaction.values[0] : rawCategoryId;
  if (interaction.isStringSelectMenu() && categoryId === 'refresh') {
    await validatePanel(interaction, panelId);
    await interaction.deferUpdate();
    interaction.powerUpdate = true;
    return syncPanel(app, interaction.guild, panelId);
  }
  await validatePanel(interaction, panelId, categoryId);
  const category = await ticketCategory.findOne({ guildId: interaction.guildId, categoryId, deleted: false });
  ensure(category?.data.enabled, 'disabled');
  await interaction.deferReply({ flags: 64 });
  const value = await createTicket(app, interaction.guild, interaction.member, categoryId);
  return interaction.editReply({ content: `✅ ${t('created')}: <#${value.channelId}>`, ...quiet });
}
export async function routeForm() {
  ensure(false, 'expired');
}
