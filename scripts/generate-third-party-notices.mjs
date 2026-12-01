#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * Automatically inspects package.json dependencies and Cargo.toml direct dependencies
 * to generate / update THIRD_PARTY_NOTICES.md.
 */

import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const srcTauriDir = path.join(rootDir, 'src-tauri');
const noticeFile = path.join(rootDir, 'THIRD_PARTY_NOTICES.md');

console.log('Generating third-party notices...');

// 1. NPM Dependencies
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const npmDeps = Object.keys(pkg.dependencies || {});
const npmRows = [];

for (const dep of npmDeps.sort()) {
  try {
    const depPkgPath = path.join(rootDir, 'node_modules', dep, 'package.json');
    if (fs.existsSync(depPkgPath)) {
      const depPkg = JSON.parse(fs.readFileSync(depPkgPath, 'utf8'));
      const lic = depPkg.license || 'Unknown';
      const author = typeof depPkg.author === 'string'
        ? depPkg.author
        : depPkg.author?.name || (dep.startsWith('@material') ? 'Google LLC' : 'Contributors');
      npmRows.push({ name: `${dep} ${depPkg.version}`, license: lic, author });
    }
  } catch (err) {
    console.warn(`Could not read metadata for npm package ${dep}:`, err.message);
  }
}

// 1b. Transitive npm packages that end up in the bundle (non-dev entries of package-lock.json)
const lock = JSON.parse(fs.readFileSync(path.join(rootDir, 'package-lock.json'), 'utf8'));
const npmTransRows = [];
for (const [key, info] of Object.entries(lock.packages || {})) {
  if (!key.startsWith('node_modules/') || info.dev || info.devOptional) continue;
  const name = key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length);
  if (npmDeps.includes(name)) continue;
  npmTransRows.push({ name: `${name} ${info.version}`, license: info.license || 'Unknown' });
}
npmTransRows.sort((a, b) => a.name.localeCompare(b.name));

// 2. Cargo Dependencies
let cargoRows = [];
const cargoOtherRows = [];
let cargoMitApacheCount = 0;
try {
  const cargoEnv = { ...process.env, PATH: `${process.env.HOME}/.cargo/bin:/opt/homebrew/opt/rustup/bin:${process.env.PATH}` };
  const stdout = execSync('cargo metadata --format-version 1', { cwd: srcTauriDir, env: cargoEnv, maxBuffer: 30 * 1024 * 1024 }).toString();
  const meta = JSON.parse(stdout);
  const root = meta.packages.find(p => p.name === 'allinonemediamanager');
  const byId = new Map(meta.packages.map(p => [p.id, p]));
  // Use the resolve graph so that the version actually built is listed (a crate can be in the
  // lockfile in several versions, e.g. thiserror 1 transitively and 2 directly).
  const nodes = new Map(meta.resolve.nodes.map(n => [n.id, n]));
  const isNormal = d => (d.dep_kinds || []).some(k => k.kind === null || k.kind === 'normal' || k.kind === 'build');
  const directIds = nodes.get(root.id).deps.filter(isNormal).map(d => d.pkg);
  const directDeps = directIds.map(id => byId.get(id)).filter(Boolean);
  for (const dep of directDeps.sort((a, b) => a.name.localeCompare(b.name))) {
    cargoRows.push({
      name: `${dep.name} ${dep.version}`,
      license: dep.license || 'Unknown',
      author: dep.authors.join(', ') || 'Contributors'
    });
  }
  // Everything reachable through normal/build dependencies (all target platforms).
  const reach = new Set();
  const stack = [...directIds];
  while (stack.length) {
    const id = stack.pop();
    if (reach.has(id)) continue;
    reach.add(id);
    for (const d of nodes.get(id)?.deps || []) if (isNormal(d)) stack.push(d.pkg);
  }
  const plainMitApache = /^(MIT|Apache-2\.0)( (OR|\/) (MIT|Apache-2\.0))*$/;
  const direct = new Set(directIds);
  for (const id of reach) {
    if (direct.has(id)) continue;
    const p = byId.get(id);
    if (!p) continue;
    const lic = (p.license || 'Unknown').replace(/\//g, ' OR ');
    if (plainMitApache.test(lic)) { cargoMitApacheCount++; continue; }
    cargoOtherRows.push({ name: `${p.name} ${p.version}`, license: lic, author: p.authors.join(', ') || 'Contributors' });
  }
  cargoOtherRows.sort((a, b) => a.name.localeCompare(b.name));
} catch (err) {
  console.warn('Could not run cargo metadata:', err.message);
}

// 3. Assemble document
const content = `# Third-party notices

All-in-One Media Manager is licensed under GPL-3.0-or-later (see \`LICENSE\` and \`LICENSE-EXCEPTIONS.md\`;
versions up to and including v1.0.3 were MIT-licensed). It uses the following components; their licences permit
free use and require the attribution below. The same list is shown in the app
under *About → Licences*, and attributions appear next to the feature that uses them.

## Frontend & NPM Components

| Component | Licence | Copyright / attribution |
|---|---|---|
${npmRows.map(r => `| ${r.name} | ${r.license} | ${r.author} |`).join('\n')}

### Transitive npm packages (generated from \`package-lock.json\`)

| Component | Licence |
|---|---|
${npmTransRows.map(r => `| ${r.name} | ${r.license} |`).join('\n')}

## Backend & Rust Components (Direct Dependencies)

| Component | Licence | Copyright / attribution |
|---|---|---|
${cargoRows.map(r => `| ${r.name} | ${r.license} | ${r.author} |`).join('\n')}

### Transitive Rust crates with licences other than MIT/Apache-2.0

Generated from \`cargo metadata\` (all target platforms). ${cargoMitApacheCount} further transitive crates are
licensed under MIT and/or Apache-2.0 only and are not listed one by one. Source code of the MPL-2.0 crates is
available unchanged on https://crates.io under the listed name and version.

| Component | Licence | Copyright / attribution |
|---|---|---|
${cargoOtherRows.map(r => `| ${r.name} | ${r.license} | ${r.author} |`).join('\n')}

## Vendored browser libraries (\`public/vendor/\`)

These files are copied in by hand and are not updated by \`npm\`. Check them on every release:

| File | Version | Note |
|---|---|---|
| \`pdf.min.js\`, \`pdf.worker.min.js\` | PDF.js 3.11.174 | CVE-2024-4367 is closed by \`isEvalSupported: false\` in \`pdfRedactor.ts\`. |
| \`tesseract.min.js\`, \`worker.min.js\`, \`tesseract-core*-lstm.wasm.js\` | Tesseract.js 5.1.1 | OCR engine |
| \`deu.traineddata.gz\`, \`eng.traineddata.gz\` | Tesseract LSTM language data | only the gzipped files are loaded (\`gzip: true\`) |

## Android App (Gradle dependencies)

| Component | Version | Licence | Copyright / attribution |
|---|---|---|---|
| MediaPipe Tasks GenAI (\`com.google.mediapipe:tasks-genai\`) | 0.10.35 | Apache-2.0 | © Google LLC – on-device LLM inference; see the additional permission in \`LICENSE-EXCEPTIONS.md\` |
| MediaPipe Tasks Core (\`com.google.mediapipe:tasks-core\`) | 0.10.26.1 | Apache-2.0 | © Google LLC – see the additional permission in \`LICENSE-EXCEPTIONS.md\` |
| AndroidX (webkit 1.14.0, appcompat 1.7.1, activity-ktx 1.10.1, lifecycle-process 2.10.0), Material Components 1.12.0 | – | Apache-2.0 | © The Android Open Source Project / Google LLC |

## Models & Bundled Assets

| Component | Licence | Copyright / attribution |
|---|---|---|
| U²-Net portable model \`models/u2netp.onnx\` | Apache-2.0 | Xuebin Qin, Zichen Zhang, Chenyang Huang, Masood Dehghan, Osmar R. Zaiane, Martin Jagersand |
| Real-ESRGAN general-x4v3 model \`models/realesr-general-x4v3.onnx\` | BSD-3-Clause | © 2021 Xintao Wang (see models/README.md for the licence text) |
| Public domain portraits (\`public/samples/\`) | Public domain | Alexander Gardner (1863), Mathew Brady (1864), Anthony Berger (1864), G. K. Warren (1879), J. W. Hurn (1862) (Wikimedia Commons) |

## Optional services (only with explicit permission)

* **OpenStreetMap Nominatim** – place names © OpenStreetMap contributors, ODbL 1.0.
* **Wikipedia** – content CC BY-SA 4.0, Wikipedia contributors.
* **ComfyUI, Replicate, fal.ai, OpenAI Images** – generative image/video back-ends you connect yourself; their models and terms apply to what you send there.

**FFmpeg** is *not* bundled. If installed by the user, All-in-One Media Manager calls it as an external program (LGPL/GPL, © FFmpeg developers).
`;

fs.writeFileSync(noticeFile, content, 'utf8');
console.log('Successfully wrote', noticeFile);
