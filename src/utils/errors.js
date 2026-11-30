// Copyright (c) 2026 Power Development
export class AppError extends Error {
  constructor(code, details = '') {
    super(code);
    this.code = code;
    this.details = details;
  }
}
export function ensure(value, code = 'invalid') {
  if (!value) throw new AppError(code);
  return value;
}
export async function respondError(interaction, error, logger, t) {
  logger.error({ err: error, interactionId: interaction.id }, 'Interaction failed');
  if (interaction.isAutocomplete()) return interaction.respond([]).catch(() => false);
  const content = `❌ ${t(error instanceof AppError ? error.code : 'failed')}${error instanceof AppError && error.details ? `: ${error.details}` : ''}`;
  const payload = { content, flags: 64, allowedMentions: { parse: [] } };
  if (interaction.deferred && !interaction.powerUpdate)
    return interaction.editReply({ content, allowedMentions: { parse: [] } }).catch(() => false);
  if (interaction.deferred || interaction.replied)
    return interaction.followUp(payload).catch(() => false);
  return interaction.reply(payload).catch(() => false);
}
