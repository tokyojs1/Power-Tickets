// Copyright (c) 2026 Power Development
import { isDatabaseReady } from '../database/connection.js';
import { getSettings } from '../services/settingsService.js';
import { parseId } from '../utils/customIds.js';
import { respondError, ensure } from '../utils/errors.js';
import { translator } from '../locales/index.js';
import { commandHandler } from './commandHandler.js';
import { routeSetup } from './setupRouter.js';
import { routeOpen, routeForm } from './openRouter.js';
import { routeTicket } from './ticketRouter.js';
import { routeRating } from '../services/ratingService.js';
export function interactionHandler(app) {
  return async (interaction) => {
    let t = translator('ar');
    try {
      ensure(isDatabaseReady(), 'failed');
      if (interaction.guildId) {
        if (!interaction.guild.members.me) await interaction.guild.members.fetchMe();
        await interaction.guild.members.fetch(interaction.user.id);
        t = translator((await getSettings(interaction.guildId)).data.language);
      }
      if (interaction.isChatInputCommand() || interaction.isAutocomplete()) {
        ensure(interaction.guildId, 'denied');
        return await commandHandler(app, interaction, t);
      }
      const [route, ...parts] = parseId(interaction.customId);
      if (route === 'rate') {
        const settings = await getSettings(parts[0]);
        t = translator(settings.data.language);
        return await routeRating(app, interaction, parts, t);
      }
      ensure(interaction.guildId, 'denied');
      const routes = { setup: routeSetup, open: routeOpen, form: routeForm, ticket: routeTicket };
      ensure(routes[route], 'expired');
      return await routes[route](app, interaction, parts, t);
    } catch (error) {
      await respondError(interaction, error, app.logger, t);
    }
  };
}
