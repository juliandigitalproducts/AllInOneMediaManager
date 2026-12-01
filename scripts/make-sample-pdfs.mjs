// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
// Renders the example letters for the redaction tool into public/samples/ (needs a Chrome with
// --remote-debugging-port=9455, e.g. Chrome for Testing headless). All names, addresses and numbers are fictional;
// the IBAN is the standard example IBAN for documentation, the e-mail domain is reserved for examples (RFC 2606).
//   node scripts/make-sample-pdfs.mjs && python3 scripts/make-samples.py
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const out = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'public', 'samples');
const html = `<!doctype html><html lang="de"><meta charset="utf-8"><style>
  body { font: 11.5pt/1.5 "Helvetica Neue", Arial, sans-serif; margin: 22mm 22mm; color: #111; }
  .sender { font-size: 8pt; color: #555; border-bottom: 1px solid #999; display: inline-block; margin-bottom: 4mm; }
  .addr { margin-bottom: 16mm; }
  .meta { float: right; text-align: right; font-size: 10pt; }
  h1 { font-size: 13pt; margin: 0 0 8mm; }
  table { border-collapse: collapse; margin: 6mm 0; }
  td { padding: 1.5mm 6mm 1.5mm 0; vertical-align: top; }
  .foot { margin-top: 18mm; font-size: 8.5pt; color: #444; border-top: 1px solid #bbb; padding-top: 3mm; }
</style><body>
<div class="meta">Musterstadt, 12. März 2025<br>Kundennummer: 4711-0815</div>
<div class="sender">Beispiel Versicherung AG · Hauptstraße 1 · 12345 Musterstadt</div>
<div class="addr">Herrn<br>Max Mustermann<br>Musterweg 12<br>54321 Beispielhausen</div>
<h1>Ihr Vertrag Nr. BV-2025-000123</h1>
<p>Sehr geehrter Herr Mustermann,</p>
<p>vielen Dank für Ihren Antrag vom 3. März 2025. Wir haben Ihre Angaben wie folgt gespeichert:</p>
<table>
  <tr><td>Name:</td><td>Max Mustermann</td></tr>
  <tr><td>Geburtsdatum:</td><td>24.08.1981</td></tr>
  <tr><td>Wohnort:</td><td>Musterweg 12, 54321 Beispielhausen</td></tr>
  <tr><td>Telefon:</td><td>+49 170 1234567</td></tr>
  <tr><td>E-Mail:</td><td>max.mustermann@example.com</td></tr>
  <tr><td>IBAN:</td><td>DE89 3704 0044 0532 0130 00</td></tr>
  <tr><td>Steuer-ID:</td><td>12 345 678 901</td></tr>
</table>
<p>Der monatliche Beitrag von 23,40 € wird ab dem 1. April 2025 von Ihrem Konto abgebucht. Ihre Ehefrau Erika Mustermann
ist als zweite versicherte Person eingetragen.</p>
<p>Bei Fragen erreichen Sie Ihre Ansprechpartnerin Frau Anna Beispiel unter 0800 1234567 oder anna.beispiel@example.org.</p>
<p>Mit freundlichen Grüßen<br><br>Anna Beispiel<br>Kundenservice</p>
<div class="foot">Beispiel Versicherung AG · Hauptstraße 1 · 12345 Musterstadt · Dies ist ein Beispielbrief von AIOMM mit erfundenen Daten.</div>
</body></html>`;

const tab = await (await fetch('http://127.0.0.1:9455/json/new?about:blank', { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
ws.onmessage = (m) => { const r = JSON.parse(m.data); if (r.id && pending.has(r.id)) { pending.get(r.id)(r); pending.delete(r.id); } };
await new Promise((r) => (ws.onopen = r));
await send('Page.enable');
await send('Page.navigate', { url: 'data:text/html;charset=utf-8,' + encodeURIComponent(html) });
await new Promise((r) => setTimeout(r, 1200));
const pdf = await send('Page.printToPDF', { paperWidth: 8.27, paperHeight: 11.69, marginTop: 0, marginBottom: 0, marginLeft: 0, marginRight: 0, printBackground: true });
fs.writeFileSync(path.join(out, 'Beispielbrief.pdf'), Buffer.from(pdf.result.data, 'base64'));
// page image for the "scanned" variant (made into a PDF by make-samples.py)
await send('Emulation.setDeviceMetricsOverride', { width: 794, height: 1123, deviceScaleFactor: 2, mobile: false });
await new Promise((r) => setTimeout(r, 400));
const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: 794, height: 1123, scale: 1 } });
fs.writeFileSync(path.join(os.tmpdir(), 'aiomm-scan-source.png'), Buffer.from(shot.result.data, 'base64'));
await fetch(`http://127.0.0.1:9455/json/close/${tab.id}`);
console.log('Beispielbrief.pdf + scan source written');
process.exit(0);
