// Copyright (c) 2026 Power Development
import { DatabaseSync } from 'node:sqlite';
import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdirSync, chmodSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

let database;
let queue = Promise.resolve();
const context = new AsyncLocalStorage();
export const isDatabaseReady = () => Boolean(database);

export async function databaseOperation(work) {
  if (context.getStore()?.active) {
    if (!database) throw new Error('SQLite is disconnected');
    return work(database);
  }
  const previous = queue;
  let release;
  queue = new Promise((done) => {
    release = done;
  });
  await previous;
  const scope = { active: true };
  try {
    if (!database) throw new Error('SQLite is disconnected');
    return await context.run(scope, () => work(database));
  } finally {
    scope.active = false;
    release();
  }
}
export async function connectDatabase(path, logger) {
  if (database) throw new Error('SQLite is already connected');
  const filename = path === ':memory:' ? path : resolve(path);
  if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true, mode: 0o700 });
  const opened = new DatabaseSync(filename);
  try {
    if (filename !== ':memory:') chmodSync(filename, 0o600);
    opened.exec(
      'PRAGMA busy_timeout = 8000; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;'
    );
    database = opened;
    logger?.info('SQLite connected');
  } catch (error) {
    opened.close();
    throw error;
  }
}
export async function disconnectDatabase() {
  if (!database) return;
  await databaseOperation((db) => {
    db.close();
    database = undefined;
  });
}
export async function startSession() {
  return {
    async withTransaction(work) {
      return databaseOperation(async (db) => {
        db.exec('BEGIN IMMEDIATE');
        try {
          const result = await work();
          db.exec('COMMIT');
          return result;
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      });
    },
    async endSession() {}
  };
}
