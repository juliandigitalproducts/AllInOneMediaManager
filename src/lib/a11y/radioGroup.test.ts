// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
import { describe, it, expect } from 'vitest';
import { radioTabIndex } from './radioGroup';

describe('radio group roving tabindex', () => {
  it('only the checked option is tabbable', () => {
    expect([0, 1, 2].map((i) => radioTabIndex(i, 1))).toEqual([-1, 0, -1]);
  });
  it('falls back to the first option when none is checked', () => {
    expect([0, 1, 2].map((i) => radioTabIndex(i, -1))).toEqual([0, -1, -1]);
  });
});
