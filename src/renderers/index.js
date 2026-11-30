// Copyright (c) 2026 Power Development
import { renderEmbed } from './embedRenderer.js';
import { renderV2 } from './componentsV2Renderer.js';
export const render = (mode, appearance, rows, context) =>
  (mode === 'v2' ? renderV2 : renderEmbed)(appearance, rows, context);
