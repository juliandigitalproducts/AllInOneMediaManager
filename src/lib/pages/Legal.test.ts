// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const read = (file: string) => readFileSync(file, 'utf8');
const page = read('src/lib/pages/Legal.svelte');

it('shows the installed Tauri JavaScript packages and builds Linux with the matching CLI', () => {
  const { packages } = JSON.parse(read('package-lock.json'));
  for (const name of ['api', 'plugin-dialog', 'plugin-opener', 'cli']) {
    const pkg = '@tauri-apps/' + name;
    const version = packages['node_modules/' + pkg].version;
    if (name === 'cli') expect(read('scripts/Dockerfile.linux')).toContain(pkg + '@' + version);
    else expect(page).toContain(pkg + ' ' + version);
  }
});

it('matches displayed Rust library versions against Cargo.lock', () => {
  const cargo = read('src-tauri/Cargo.lock');
  const sections = page.slice(page.indexOf('// Backend & direct Rust dependencies'), page.indexOf('// Vendored browser libraries'));
  const entries = [...sections.matchAll(/([\w-]+) (\d+\.\d+\.\d+)\b/g)];
  expect(entries.length).toBeGreaterThan(20);
  for (const [, name, version] of entries) {
    expect(cargo.includes('name = "' + name + '"\nversion = "' + version + '"'), name + ' ' + version).toBe(true);
  }
});
