// Copyright (c) 2026 Power Development
import { jobLease } from '../models/index.js';
import { newId } from '../utils/customIds.js';
import { AppError } from '../utils/errors.js';
export async function withLease(guildId, key, work) {
  const holder = newId();
  let lease;
  try {
    lease = await jobLease.findOneAndUpdate(
      { guildId, key, until: { $lt: new Date() } },
      { $set: { holder, until: new Date(Date.now() + 180000) } },
      { upsert: true, returnDocument: 'after' }
    );
  } catch (error) {
    if (error.code === 'SQLITE_DUPLICATE') throw new AppError('busy');
    throw error;
  }
  const timer = setInterval(
    () =>
      jobLease
        .updateOne({ _id: lease._id, holder }, { $set: { until: new Date(Date.now() + 180000) } })
        .catch(() => false),
    30000
  );
  timer.unref();
  try {
    return await work();
  } finally {
    clearInterval(timer);
    await jobLease.deleteOne({ _id: lease._id, holder });
  }
}
