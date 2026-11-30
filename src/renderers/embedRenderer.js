// Copyright (c) 2026 Power Development
import { EmbedBuilder as Embed } from 'discord.js';
import { interpolate } from '../utils/validators.js';
import { quiet } from '../interfaces/components.js';
export function renderEmbed(appearance, rows = [], context = {}) {
  const embed = new Embed()
    .setTitle(interpolate(appearance.title, context).slice(0, 256))
    .setDescription(interpolate(appearance.description, context).slice(0, 4096) || null)
    .setColor(appearance.color);
  if (appearance.image) embed.setImage(appearance.image);
  if (appearance.thumbnail) embed.setThumbnail(appearance.thumbnail);
  if (appearance.footer)
    embed.setFooter({ text: interpolate(appearance.footer, context).slice(0, 256) });
  if (appearance.timestamp) embed.setTimestamp();
  if (appearance.fields?.length)
    embed.addFields(
      appearance.fields.map((field) => ({
        name: interpolate(field.name, context).slice(0, 256),
        value: interpolate(field.value, context).slice(0, 1024)
      }))
    );
  return { embeds: [embed], components: rows, ...quiet };
}
