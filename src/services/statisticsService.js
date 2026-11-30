// Copyright (c) 2026 Power Development
import { databaseOperation } from '../database/connection.js';
export async function statistics(guildId, days = 0) {
  return databaseOperation((db) => {
    const cutoff = days ? new Date(Date.now() - days * 86400000).toISOString() : '';
    const filter =
      "json_extract(document, '$.guildId') = ? AND json_extract(document, '$.createdAt') >= ?";
    const field = (key) => `json_extract(document, '$.${key}')`;
    const group = (key, extra = '', limit = '') =>
      db
        .prepare(
          `SELECT ${field(key)} AS _id, count(*) AS count FROM tickets WHERE ${filter} ${extra} GROUP BY ${field(key)} ${limit}`
        )
        .all(guildId, cutoff)
        .map((row) => ({ ...row }));
    const totals = db
      .prepare(
        `SELECT count(*) AS total,
      avg((julianday(${field('firstResponseAt')}) - julianday(${field('createdAt')})) * 86400) AS firstResponse,
      avg((julianday(${field('closedAt')}) - julianday(${field('createdAt')})) * 86400) AS resolution
      FROM tickets WHERE ${filter}`
      )
      .get(guildId, cutoff);
    const periods = db
      .prepare(
        `SELECT
      sum(${field('createdAt')} >= ?) AS day,
      sum(${field('createdAt')} >= ?) AS week,
      sum(${field('createdAt')} >= ?) AS month
      FROM tickets WHERE ${filter}`
      )
      .get(
        new Date(new Date().setUTCHours(0, 0, 0, 0)).toISOString(),
        new Date(Date.now() - 7 * 86400000).toISOString(),
        new Date(Date.now() - 30 * 86400000).toISOString(),
        guildId,
        cutoff
      );
    const ratings = db
      .prepare(
        `SELECT coalesce(avg(${field('score')}), 0) AS average, count(*) AS count FROM ticket_ratings WHERE ${filter}`
      )
      .get(guildId, cutoff);
    return {
      totals: totals.total ? [{ ...totals }] : [],
      statuses: group('status'),
      staff: group(
        'claimedBy',
        `AND ${field('claimedBy')} IS NOT NULL`,
        'ORDER BY count DESC LIMIT 10'
      ),
      categories: group('categorySnapshot.name', '', 'ORDER BY count DESC LIMIT 10'),
      periods: totals.total ? [{ ...periods }] : [],
      ratings: { ...ratings }
    };
  });
}
export function formatStatistics(value, t) {
  const totals = value.totals[0] ?? {};
  return [
    `**${t('total')}: ${totals.total ?? 0}**`,
    ...value.statuses.map((item) => `${t(item._id)}: ${item.count}`),
    ...['day', 'week', 'month'].map((key) => `${t(key)}: ${value.periods[0]?.[key] ?? 0}`),
    `${t('firstResponse')}: ${Math.round(totals.firstResponse ?? 0)}`,
    `${t('resolution')}: ${Math.round(totals.resolution ?? 0)}`,
    `${t('rating')}: ${value.ratings.average.toFixed(2)} (${value.ratings.count})`,
    `
**${t('staffLabel')}**`,
    ...value.staff.map((item) => `<@${item._id}>: ${item.count}`),
    `
**${t('category')}**`,
    ...value.categories.map((item) => `${item._id}: ${item.count}`)
  ].join('\n');
}
