// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * Material You theming with @material/material-color-utilities (Apache-2.0, © Google).
 * Generates the full M3 colour-role set from a seed colour (or the OS accent colour)
 * and writes it to CSS custom properties consumed by @material/web components.
 */
import {
  argbFromHex,
  hexFromArgb,
  Hct,
  MaterialDynamicColors,
  SchemeExpressive,
  SchemeFidelity,
  SchemeMonochrome,
  SchemeNeutral,
  SchemeTonalSpot,
  SchemeVibrant,
  type DynamicScheme,
} from '@material/material-color-utilities';

const VARIANTS: Record<string, new (h: Hct, dark: boolean, contrast: number) => DynamicScheme> = {
  tonalSpot: SchemeTonalSpot,
  vibrant: SchemeVibrant,
  expressive: SchemeExpressive,
  neutral: SchemeNeutral,
  fidelity: SchemeFidelity,
  monochrome: SchemeMonochrome,
};

/** Reads the OS accent colour via the CSS `AccentColor` system keyword where supported. */
export function systemAccent(): string | null {
  if (!CSS.supports('color', 'AccentColor')) return null;
  const el = document.createElement('div');
  el.style.color = 'AccentColor';
  document.body.appendChild(el);
  const rgb = getComputedStyle(el).color;
  el.remove();
  const m = rgb.match(/\d+/g);
  if (!m || m.length < 3) return null;
  return '#' + m.slice(0, 3).map((x) => Number(x).toString(16).padStart(2, '0')).join('');
}

export interface ThemeOptions {
  mode: 'system' | 'light' | 'dark';
  seed: string;
  variant: string;
  contrast: number;
  useSystemAccent: boolean;
}

export function isDark(mode: ThemeOptions['mode']) {
  return mode === 'dark' || (mode === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
}

export function applyTheme(o: ThemeOptions) {
  const seed = (o.useSystemAccent && systemAccent()) || o.seed || '#6750A4';
  const dark = isDark(o.mode);
  const Variant = VARIANTS[o.variant] ?? SchemeTonalSpot;
  const scheme = new Variant(Hct.fromInt(argbFromHex(seed)), dark, o.contrast);
  const root = document.documentElement;
  for (const color of new MaterialDynamicColors().allColors) {
    root.style.setProperty(`--md-sys-color-${color.name.replace(/_/g, '-')}`, hexFromArgb(color.getArgb(scheme)));
  }
  root.dataset.theme = dark ? 'dark' : 'light';
  root.style.colorScheme = dark ? 'dark' : 'light';
}
