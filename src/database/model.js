// Copyright (c) 2026 Power Development
import { randomUUID } from 'node:crypto';
import { databaseOperation } from './connection.js';

const copy = (value) => JSON.parse(JSON.stringify(value));
const get = (value, path) => path.split('.').reduce((item, key) => item?.[key], value);
function set(value, path, next, remove = false) {
  const keys = path.split('.');
  const last = keys.pop();
  for (const key of keys) value = value[key] ??= {};
  if (remove) delete value[last];
  else value[last] = next;
}
function field(path) {
  if (!/^[A-Za-z_][\w]*(?:\.[A-Za-z_0-9][\w]*)*$/.test(path))
    throw new Error(`Invalid field: ${path}`);
  return `json_extract(document, '${jsonPath(path)}')`;
}
const jsonPath = (path) => '$.' + path.replace(/\.(\d+)(?=\.|$)/g, '[$1]');
const bind = (value) =>
  value instanceof Date ? value.toISOString() : typeof value === 'boolean' ? Number(value) : value;
function where(filter = {}, params = []) {
  return (
    Object.entries(filter)
      .map(([key, value]) => {
        if (key === '$or' || key === '$and') {
          const clauses = value.map((item) => where(item, params));
          return `(${clauses.join(key === '$or' ? ' OR ' : ' AND ') || (key === '$or' ? '0' : '1')})`;
        }
        const column = field(key);
        function equal(next) {
          if (next == null) return `${column} IS NULL`;
          params.push(bind(next), bind(next));
          return `(${column} = ? OR (json_type(document, '${jsonPath(key)}') = 'array' AND EXISTS (SELECT 1 FROM json_each(document, '${jsonPath(key)}') WHERE value = ?)))`;
        }
        if (value === null || typeof value !== 'object' || value instanceof Date)
          return equal(value);
        return (
          '(' +
          Object.entries(value)
            .map(([operator, operand]) => {
              if (operator === '$exists')
                return `json_type(document, '${jsonPath(key)}') IS ${operand ? 'NOT ' : ''}NULL`;
              if (operator === '$ne')
                return operand === null
                  ? `${column} IS NOT NULL`
                  : `(${column} IS NULL OR NOT (${equal(operand)}))`;
              if (operator === '$in') return `(${operand.map(equal).join(' OR ') || '0'})`;
              const comparison = { $lt: '<', $lte: '<=', $gt: '>', $gte: '>=' }[operator];
              if (!comparison) throw new Error(`Unsupported filter: ${operator}`);
              params.push(bind(operand));
              return `${column} ${comparison} ?`;
            })
            .map((part) => `(${part})`)
            .join(' AND ') +
          ')'
        );
      })
      .join(' AND ') || '1'
  );
}
function applyUpdate(value, update, inserting) {
  for (const [operator, fields] of Object.entries(update)) {
    for (const [path, next] of Object.entries(fields)) {
      const old = get(value, path);
      if (operator === '$set' || (operator === '$setOnInsert' && inserting)) set(value, path, next);
      else if (operator === '$unset') set(value, path, undefined, true);
      else if (operator === '$inc') set(value, path, (old ?? 0) + next);
      else if (operator === '$max' && (old == null || bind(old) < bind(next)))
        set(value, path, next);
      else if (operator === '$min' && (old == null || bind(old) > bind(next)))
        set(value, path, next);
      else if (operator === '$pull')
        set(
          value,
          path,
          (old ?? []).filter((item) => item !== next)
        );
      else if (!['$setOnInsert', '$max', '$min'].includes(operator))
        throw new Error(`Unsupported update: ${operator}`);
    }
  }
  return value;
}

export function model(
  name,
  { defaults = {}, dates = [], unique = [], indexes = [], validate = () => {} } = {}
) {
  const table = `"${name}"`;
  const dateFields = ['createdAt', 'updatedAt', ...dates];
  function decode(row) {
    if (!row) return null;
    const value = JSON.parse(row.document);
    if (!value) return null;
    for (const key of dateFields) if (value[key] != null) value[key] = new Date(value[key]);
    return value;
  }
  function persist(db, value, insert = false) {
    if (!value.guildId) throw new Error(`${name}: guildId is required`);
    validate(value);
    try {
      if (insert)
        db.prepare(`INSERT INTO ${table} (id, document) VALUES (?, ?)`).run(
          value._id,
          JSON.stringify(value)
        );
      else
        db.prepare(`UPDATE ${table} SET document = ? WHERE id = ?`).run(
          JSON.stringify(value),
          value._id
        );
    } catch (error) {
      if (error.errcode === 2067 || error.errcode === 1555) error.code = 'SQLITE_DUPLICATE';
      throw error;
    }
  }
  function document(value) {
    if (!value) return null;
    let original = copy(value);
    Object.defineProperties(value, {
      save: {
        value: async () =>
          databaseOperation((db) => {
            const current = decode(
              db.prepare(`SELECT document FROM ${table} WHERE id = ?`).get(value._id)
            );
            if (!current) throw new Error(`${name}: document no longer exists`);
            const next = copy(value);
            for (const key of new Set([...Object.keys(original), ...Object.keys(next)])) {
              if (JSON.stringify(original[key]) !== JSON.stringify(next[key])) {
                if (next[key] === undefined) delete current[key];
                else current[key] = next[key];
              }
            }
            current.updatedAt = new Date();
            persist(db, current);
            value.updatedAt = current.updatedAt;
            original = copy(value);
            return value;
          })
      },
      deleteOne: { value: () => api.deleteOne({ _id: value._id }) }
    });
    return value;
  }
  function query(filter, kind) {
    let order = {},
      maximum;
    const result = {
      sort(value) {
        order = value;
        return result;
      },
      limit(value) {
        maximum = value;
        return result;
      },
      session() {
        return result;
      },
      async *cursor() {
        let lastId = '';
        while (true) {
          const rows = await databaseOperation((db) => {
            const params = [];
            const condition = where(filter, params);
            return db
              .prepare(
                `SELECT id, document FROM ${table} WHERE (${condition}) AND id > ? ORDER BY id LIMIT 100`
              )
              .all(...params, lastId);
          });
          if (!rows.length) return;
          lastId = rows.at(-1).id;
          for (const row of rows) yield document(decode(row));
        }
      },
      then(resolve, reject) {
        return databaseOperation((db) => {
          const params = [];
          const condition = where(filter, params);
          const sorting = Object.entries(order)
            .map(([key, direction]) => `${field(key)} ${direction < 0 ? 'DESC' : 'ASC'}`)
            .join(', ');
          const limit = kind === 'one' || kind === 'exists' ? 1 : maximum;
          if (limit !== undefined && (!Number.isInteger(limit) || limit < 0))
            throw new Error('Invalid query limit');
          if (kind === 'count')
            return db
              .prepare(`SELECT count(*) AS total FROM ${table} WHERE ${condition}`)
              .get(...params).total;
          const rows = db
            .prepare(
              `SELECT document FROM ${table} WHERE ${condition}${sorting ? ` ORDER BY ${sorting}` : ''}${limit !== undefined ? ` LIMIT ${limit}` : ''}`
            )
            .all(...params);
          if (kind === 'exists') return rows.length ? { _id: decode(rows[0])._id } : null;
          const values = rows.map((row) => document(decode(row)));
          return kind === 'one' ? (values[0] ?? null) : values;
        }).then(resolve, reject);
      }
    };
    return result;
  }
  function change(filter, update, options = {}, many = false) {
    return databaseOperation((db) => {
      db.exec('SAVEPOINT model_change');
      try {
        const params = [];
        const rows = db
          .prepare(
            `SELECT document FROM ${table} WHERE ${where(filter, params)}${many ? '' : ' LIMIT 1'}`
          )
          .all(...params);
        let after = null,
          before = null;
        const values = rows.map(decode);
        const inserting = !values.length && options.upsert;
        if (inserting)
          values.push({
            ...copy(defaults),
            ...Object.fromEntries(
              Object.entries(filter).filter(
                ([key, value]) =>
                  !key.startsWith('$') && (value === null || typeof value !== 'object')
              )
            ),
            _id: randomUUID(),
            createdAt: new Date()
          });
        for (const value of values) {
          before = copy(value);
          after = applyUpdate(value, update, inserting);
          after.updatedAt = new Date();
          persist(db, after, inserting);
        }
        db.exec('RELEASE model_change');
        return options.returnDocument
          ? document(
              decode({
                document: JSON.stringify(options.returnDocument === 'after' ? after : before)
              })
            )
          : {
              matchedCount: rows.length,
              modifiedCount: rows.length,
              upsertedCount: inserting ? 1 : 0
            };
      } catch (error) {
        db.exec('ROLLBACK TO model_change; RELEASE model_change');
        throw error;
      }
    });
  }
  const api = {
    async init() {
      return databaseOperation((db) => {
        db.exec(
          `CREATE TABLE IF NOT EXISTS ${table} (id TEXT PRIMARY KEY, document TEXT NOT NULL CHECK(json_valid(document)))`
        );
        for (const [index, spec] of [
          ...unique.map((keys) => ({ keys, unique: true })),
          ...indexes
        ].entries()) {
          db.exec(
            `CREATE ${spec.unique ? 'UNIQUE ' : ''}INDEX IF NOT EXISTS "${name}_${index}" ON ${table} (${spec.keys.map(field).join(', ')})${spec.where ?? ''}`
          );
        }
      });
    },
    find: (filter = {}) => query(filter, 'many'),
    findOne: (filter = {}) => query(filter, 'one'),
    findById: (id) => query({ _id: id }, 'one'),
    exists: (filter = {}) => query(filter, 'exists'),
    countDocuments: (filter = {}) => query(filter, 'count'),
    updateOne: (filter, update, options) => change(filter, update, options),
    updateMany: (filter, update, options) => change(filter, update, options, true),
    findOneAndUpdate: (filter, update, options = {}) =>
      change(filter, update, { ...options, returnDocument: options.returnDocument ?? 'before' }),
    async create(input) {
      return databaseOperation((db) => {
        const multiple = Array.isArray(input);
        const values = (multiple ? input : [input]).map((value) => ({
          ...copy(defaults),
          ...value,
          _id: value._id ?? randomUUID(),
          createdAt: value.createdAt ?? new Date(),
          updatedAt: new Date()
        }));
        db.exec('SAVEPOINT model_create');
        try {
          for (const value of values) persist(db, value, true);
          db.exec('RELEASE model_create');
        } catch (error) {
          db.exec('ROLLBACK TO model_create; RELEASE model_create');
          throw error;
        }
        const result = values.map((value) => document(decode({ document: JSON.stringify(value) })));
        return multiple ? result : result[0];
      });
    },
    insertMany: (values) => api.create(values),
    async deleteMany(filter = {}) {
      return databaseOperation((db) => {
        const params = [];
        const condition = where(filter, params);
        return {
          deletedCount: db.prepare(`DELETE FROM ${table} WHERE ${condition}`).run(...params).changes
        };
      });
    },
    async deleteOne(filter = {}) {
      return databaseOperation((db) => {
        const params = [];
        const condition = where(filter, params);
        return {
          deletedCount: db
            .prepare(
              `DELETE FROM ${table} WHERE id IN (SELECT id FROM ${table} WHERE ${condition} LIMIT 1)`
            )
            .run(...params).changes
        };
      });
    }
  };
  return api;
}
