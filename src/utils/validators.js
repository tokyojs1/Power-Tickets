// Copyright (c) 2026 Power Development
import { z } from 'zod';
export const appearanceSchema = z.object({
  title: z.string().min(1).max(256),
  description: z.string().max(2500),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  image: z.union([z.literal(''), z.url().refine((value) => value.startsWith('https://'))]),
  thumbnail: z.union([z.literal(''), z.url().refine((value) => value.startsWith('https://'))]),
  footer: z.string().max(256),
  timestamp: z.boolean(),
  fields: z
    .array(z.object({ name: z.string().min(1).max(100), value: z.string().min(1).max(250) }))
    .max(5)
});
export const questionSchema = z.object({
  label: z.string().min(1).max(45),
  required: z.boolean(),
  style: z.enum(['short', 'paragraph']),
  maxLength: z.number().int().min(1).max(2000)
});
export function validEmoji(value) {
  return (
    value === '' ||
    /^<a?:[a-zA-Z0-9_]{2,32}:\d{17,20}>$/.test(value) ||
    (/^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|[\u200d\uFE0F\u20E30-9#*])+$/u.test(
      value
    ) &&
      /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u.test(value))
  );
}
export const categorySchema = z.object({
  name: z.string().min(1).max(80),
  description: z.string().max(100),
  emoji: z.string().max(80).refine(validEmoji),
  ticketName: z.string().min(1).max(80),
  roleIds: z.array(z.string().regex(/^\d{17,20}$/)).max(20),
  parentId: z.string(),
  enabled: z.boolean(),
  order: z.number().int().min(0).max(10000),
  maxOpen: z.number().int().min(1).max(10),
  welcome: z.string().max(1500),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  buttonLabel: z.string().max(80),
  buttonStyle: z.enum(['primary', 'secondary', 'success', 'danger']),
  notification: z.enum(['none', 'owner', 'staff', 'both']),
  questions: z.array(questionSchema).max(25).default([]),
  autoClose: z.object({
    enabled: z.boolean(),
    idleHours: z.number().min(0.1).max(8760),
    warningMinutes: z.number().min(1).max(10080)
  })
});
export const panelSchema = z.object({
  name: z.string().min(1).max(80),
  channelId: z.string(),
  categoryIds: z.array(z.string()).max(500),
  interactionMode: z.enum(['inherit', 'buttons', 'select']),
  visualMode: z.enum(['inherit', 'embed', 'v2']),
  appearance: appearanceSchema.nullable()
});
export function interpolate(text, context = {}) {
  const allowed = ['user', 'username', 'server', 'ticket', 'category', 'staff', 'date', 'time'];
  return text.replace(/\{([a-z]+)\}/g, (match, key) =>
    allowed.includes(key)
      ? String(context[key] ?? match)
          .replace(/@everyone|@here/g, '')
          .replace(/[\r\n]/g, ' ')
      : match
  );
}
export function contextFor(guild, user, value = {}) {
  return {
    user: `<@${user.id}>`,
    username: user.username,
    server: guild.name,
    ticket: value.ticketNumber ?? '—',
    category: value.categorySnapshot?.name ?? '—',
    staff: value.claimedBy ? `<@${value.claimedBy}>` : '—',
    date: new Date().toISOString().slice(0, 10),
    time: new Date().toISOString().slice(11, 19)
  };
}
