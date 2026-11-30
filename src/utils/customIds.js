// Copyright (c) 2026 Power Development
import { randomBytes } from 'node:crypto';
import { ensure } from './errors.js';
export const newId = () => randomBytes(8).toString('hex');
export function customId(...parts) {
  const value = ['pt', ...parts].join(':');
  ensure(value.length <= 100 && parts.every((part) => /^[a-zA-Z0-9_-]*$/.test(String(part))));
  return value;
}
export function parseId(value) {
  const parts = value.split(':');
  ensure(parts.shift() === 'pt' && value.length <= 100, 'expired');
  return parts;
}
