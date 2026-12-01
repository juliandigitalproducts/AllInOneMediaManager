// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
import { api, type PlatformInfo } from '../services/api';

class Platform {
  info = $state<PlatformInfo | null>(null);

  async load() {
    try {
      this.info = await api.platform();
    } catch (e) {
      console.error(e);
    }
  }

  get mobile() {
    return this.info?.mobile ?? /Android|iPhone|iPad/i.test(navigator.userAgent);
  }

  get hasFfmpeg() {
    return !!this.info?.ffmpeg;
  }
}

export const platform = new Platform();
