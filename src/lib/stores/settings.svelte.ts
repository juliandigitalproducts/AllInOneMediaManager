// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/** Reactive settings store, persisted by the Rust backend (settings.json in the app data dir). */
import { api } from '../services/api';
import { defaultSettings, getPath, mergeDefaults, setPath, type SettingDef, effective, bindSettingsRef, PROFILE_KEYS, PROFILE_VALUES, type AiProfile } from '../settings/schema';
import { applySimpleModeTo, handTuned } from '../settings/simpleMode';

class SettingsStore {
  value = $state<Record<string, any>>(defaultSettings());
  loaded = $state(false);
  #timer: ReturnType<typeof setTimeout> | undefined;

  async load() {
    try {
      const stored = await api.settingsGet();
      this.value = mergeDefaults(stored, defaultSettings());
    } catch {
      this.value = defaultSettings();
    }
    this.loaded = true;
  }

  get(path: string): any {
    return getPath(this.value, path);
  }

  set(path: string, v: unknown) {
    // Only applySimpleMode turns simple mode on; set() can turn it off.
    if (path === 'simpleMode') {
      if (v === true) return;
      setPath(this.value, path, false);
      this.save();
      return;
    }
    setPath(this.value, path, v);
    // Hand-tuning a profile-controlled value means the user is now in manual mode.
    if (PROFILE_KEYS.includes(path) && this.value.ai.profile !== 'manual') this.value.ai.profile = 'manual';
    this.noteManual(path);
    this.save();
  }

  /**
   * A hand edit leaves simple mode, the same way a profile value leaves its preset.
   * Pass a settings path to ignore edits simple mode does not own.
   */
  noteManual(path?: string) {
    if (!this.value.simpleMode) return;
    if (path !== undefined && !handTuned(path)) return;
    this.value.simpleMode = false;
  }

  applyProfile(profile: AiProfile) {
    this.value.ai.profile = profile;
    if (profile !== 'manual') for (const [k, v] of Object.entries(PROFILE_VALUES[profile])) setPath(this.value, k, v);
    this.noteManual();
    this.save();
  }

  /** Balanced profile, simple tool presets, no overrides, roles from the connections. */
  applySimpleMode() {
    applySimpleModeTo(this.value);
    this.save();
  }

  /** Effective value respecting the global → tool bridge. */
  eff(def: SettingDef): any {
    return effective(this.value, def);
  }

  isOverridden(def: SettingDef): boolean {
    return !!this.value.overrides?.[def.path];
  }

  setOverride(def: SettingDef, on: boolean) {
    this.value.overrides = { ...(this.value.overrides ?? {}), [def.path]: on };
    if (on && def.inherits) setPath(this.value, def.path, structuredClone(getPath(this.value, def.inherits)));
    this.noteManual();
    this.save();
  }

  /** Debounced persistence so slider drags don't hammer the disk. */
  save() {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      api.settingsSet($state.snapshot(this.value)).then((p) => this.#applyEffective(p)).catch((e) => console.error('settings save failed', e));
    }, 250);
  }

  async flush() {
    clearTimeout(this.#timer);
    this.#applyEffective(await api.settingsSet($state.snapshot(this.value)));
  }

  /** The backend keeps a permission off when its native confirmation was declined: show that real state. */
  #applyEffective(perms: Record<string, boolean> | null | undefined) {
    if (!perms || typeof perms !== 'object') return;
    const cur = (this.value.permissions ?? {}) as Record<string, boolean>;
    if (Object.keys(perms).some((k) => !!cur[k] !== !!perms[k])) this.value.permissions = { ...cur, ...perms };
  }

  reset() {
    const keep = { ai: this.value.ai, onboarded: true };
    this.value = { ...defaultSettings(), ...keep };
    this.save();
  }
}

export const settings = new SettingsStore();
bindSettingsRef(() => settings.value);
