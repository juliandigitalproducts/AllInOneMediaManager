// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
import { hasAccess, onForeground, openSettings, type StorageBridge } from './storageAccess';

const bridge = (): StorageBridge | undefined => (typeof window !== 'undefined' ? (window as any).AllInOneMediaManagerAndroid : undefined);

class StorageAccess {
  granted = $state(hasAccess(bridge()));

  constructor() {
    if (typeof document === 'undefined') return;
    onForeground(() => this.check());
  }

  check(): boolean {
    this.granted = hasAccess(bridge());
    return this.granted;
  }

  open() {
    openSettings(bridge());
  }
}

export const storageAccess = new StorageAccess();
