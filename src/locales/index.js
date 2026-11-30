// Copyright (c) 2026 Power Development
import ar from './ar.js';
import en from './en.js';
export const translator = (language) => (key) => (language === 'en' ? en : ar)[key] ?? key;
