// Copyright (c) 2026 Power Development
import 'dotenv/config';
import { z } from 'zod';
export function loadConfig(env = process.env) {
  return z
    .object({
      DISCORD_TOKEN: z.string().min(1),
      CLIENT_ID: z.string().regex(/^\d{17,20}$/),
      SQLITE_PATH: z.string().min(1).default('./data/power-tickets.sqlite'),
      DEV_GUILD_ID: z.string().default(''),
      LOG_LEVEL: z
        .enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent'])
        .default('info'),
      JOB_INTERVAL_MS: z.coerce.number().int().min(5000).default(30000)
    })
    .parse(env);
}
