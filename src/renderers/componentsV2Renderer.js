// Copyright (c) 2026 Power Development
import {
  ContainerBuilder as Container,
  SectionBuilder as Section,
  TextDisplayBuilder as Text,
  SeparatorBuilder as Separator,
  MediaGalleryBuilder as Gallery,
  MediaGalleryItemBuilder as Media,
  ThumbnailBuilder as Thumbnail,
  MessageFlags as messageFlags
} from 'discord.js';
import { interpolate } from '../utils/validators.js';
import { quiet } from '../interfaces/components.js';
export function renderV2(appearance, rows = [], context = {}) {
  const container = new Container().setAccentColor(Number.parseInt(appearance.color.slice(1), 16));
  const headingText = `# ${interpolate(appearance.title, context).slice(0, 256)}`;
  const footerText =
    `-# ${interpolate(appearance.footer, context)}${appearance.timestamp ? ` • ${new Date().toISOString()}` : ''}`.slice(
      0,
      500
    );
  const fieldsText = (appearance.fields ?? [])
    .map((field) => `**${interpolate(field.name, context)}**\n${interpolate(field.value, context)}`)
    .join('\n')
    .slice(0, 1800);
  const descriptionText =
    interpolate(appearance.description, context).slice(
      0,
      4000 - headingText.length - footerText.length - fieldsText.length
    ) || '⚡';
  const heading = new Text().setContent(headingText);
  if (appearance.thumbnail)
    container.addSectionComponents(
      new Section()
        .addTextDisplayComponents(heading)
        .setThumbnailAccessory(new Thumbnail().setURL(appearance.thumbnail))
    );
  else container.addTextDisplayComponents(heading);
  container.addTextDisplayComponents(new Text().setContent(descriptionText));
  if (fieldsText) container.addTextDisplayComponents(new Text().setContent(fieldsText));
  if (appearance.image)
    container.addMediaGalleryComponents(
      new Gallery().addItems(new Media().setURL(appearance.image))
    );
  if (rows.length)
    container.addSeparatorComponents(new Separator()).addActionRowComponents(...rows);
  container
    .addSeparatorComponents(new Separator())
    .addTextDisplayComponents(new Text().setContent(footerText));
  return { flags: messageFlags.IsComponentsV2, components: [container], ...quiet };
}
