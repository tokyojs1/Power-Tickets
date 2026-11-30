// Copyright (c) 2026 Power Development
import pino from 'pino';
import {
  Client,
  GatewayIntentBits as intents,
  Events as events,
  REST as Rest,
  Routes as routes,
  Options as options,
  Partials as partials
} from 'discord.js';
import { loadConfig } from './config/config.js';
import { connectDatabase, disconnectDatabase } from './database/connection.js';
import { models } from './models/index.js';
import { commands } from './handlers/commandHandler.js';
import { interactionHandler } from './handlers/interactionHandler.js';
import { eventHandler } from './handlers/eventHandler.js';
import { automation } from './jobs/automation.js';
const config = loadConfig();
const logger = pino({
  level: config.LOG_LEVEL,
  redact: [
    'token',
    'DISCORD_TOKEN',
    'config',
    'S3_SECRET_ACCESS_KEY',
    'err.requestBody',
    'err.request.options.headers'
  ]
});
const client = new Client({
  intents: [
    intents.Guilds,
    intents.GuildMembers,
    intents.GuildMessages,
    intents.DirectMessages
  ],
  partials: [partials.Channel, partials.Message],
  makeCache: options.cacheWithLimits({ ...options.DefaultMakeCacheSettings, MessageManager: 100 }),
  sweepers: { messages: { interval: 300, lifetime: 600 } },
  allowedMentions: { parse: [], repliedUser: false }
});
const app = { config, logger, client };
client.on(events.InteractionCreate, interactionHandler(app));
eventHandler(app);
client.on(events.Error, (err) => logger.error({ err }, 'Discord client error'));
client.once(events.ClientReady, async () => {
  try {
    const rest = new Rest({ version: '10' }).setToken(config.DISCORD_TOKEN);
    await rest.put(
      config.DEV_GUILD_ID
        ? routes.applicationGuildCommands(config.CLIENT_ID, config.DEV_GUILD_ID)
        : routes.applicationCommands(config.CLIENT_ID),
      { body: commands }
    );
    app.jobs = automation(app);
    await app.jobs.tick();
    logger.info({ user: client.user.tag }, 'POWER TICKETS ready');
  } catch (err) {
    logger.fatal({ err }, 'Startup registration failed');
    await shutdown(1);
  }
});
let stopping = false;
async function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  app.jobs?.stop();
  client.destroy();
  await disconnectDatabase();
  process.exitCode = code;
}
process.on('SIGINT', () => shutdown());
process.on('SIGTERM', () => shutdown());
process.on('unhandledRejection', (err) => {
  logger.fatal({ err }, 'Unhandled rejection');
  shutdown(1);
});
try {
  await connectDatabase(config.SQLITE_PATH, logger);
  await Promise.all(models.map((value) => value.init()));
  await client.login(config.DISCORD_TOKEN);
} catch (err) {
  logger.fatal({ err }, 'Startup failed');
  await shutdown(1);
}
