// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
import { describe, it, expect } from 'vitest';
import { detectPiiRules } from './pii';

// Code review K13/K21/K22 and BlackMyData B5/B27 (ported): fewer false hits, real hits kept.
const found = (text: string, sens: 'balanced' | 'high' = 'balanced') =>
  detectPiiRules(text, {}, {}, { first_names: new Set(), last_names: new Set() }, sens).map((m) => `${m.category}:${m.text}`);
const addresses = (text: string, sens: 'balanced' | 'high' = 'balanced') => found(text, sens).filter((r) => r.startsWith('address:'));

describe('address rules: no business words or "…tor" words as streets', () => {
  it.each([
    'Kundennummer 4711\n54321 Musteringen',
    'Versand Paket 2\n54321 Musteringen',
    'Auftrag 4711\n10115 Berlin',
    'Kundengruppe 12\n10115 Berlin',
    'Stand 2024\n10115 Berlin',
    'Kapitel 3\n10115 Berlin'
  ])('%j is no street', (text) => {
    expect(addresses(text).filter((r) => !/\d{5}/.test(r))).toEqual([]);
  });

  it.each(['Der Faktor 2 ist entscheidend.', 'sowie Direktor 4 der Abteilung', 'Monitor 27 Zoll'])('%j is no street', (text) => {
    expect(addresses(text, 'high')).toEqual([]);
  });

  it('only the line right above the PLZ line is an address-block street', () => {
    const r = addresses('Versand Paket 2\nHerr Max\nMusterweg 5\n54321 Musteringen');
    expect(r).toContain('address:Musterweg 5');
    expect(r.some((x) => x.includes('Paket'))).toBe(false);
  });

  it('keeps real addresses', () => {
    expect(addresses('Leopoldstraße 14\n80802 München')).toEqual(
      expect.arrayContaining(['address:Leopoldstraße 14', 'address:80802 München'])
    );
    expect(addresses('Sonnenhaldebtick 10\n54321 Musteringen')).toContain('address:Sonnenhaldebtick 10');
  });

  it('takes a labelled address as one finding, without the label', () => {
    const r = addresses('Wohnort Leopoldstraße 14, 80802 München');
    expect(r).toEqual(['address:Leopoldstraße 14, 80802 München']);
  });
});

describe('BIC rules (B27)', () => {
  const IBAN = 'DE89 3704 0044 0532 0130 00';
  it('ignores product codes even when an IBAN is on the page', () => {
    expect(found(`IBAN ${IBAN}\n\n${'x '.repeat(150)}Artikel PRODUCTX geliefert`).some((r) => r.includes('PRODUCTX'))).toBe(false);
  });
  it('takes a labelled BIC, also one starting with DE', () => {
    expect(found('BIC: DEUTDEFF').some((r) => r.endsWith('DEUTDEFF'))).toBe(true);
  });
  it('takes an unlabelled BIC right next to an IBAN', () => {
    expect(found(`${IBAN} COBADEFFXXX`).some((r) => r.endsWith('COBADEFFXXX'))).toBe(true);
  });
});

describe('name after a form label (K21)', () => {
  it('joins first and last name separated by a tab', () => {
    expect(found('Name:\tAnna\tMüller')).toContain('name:Anna Müller');
  });
});

describe('values after field labels on a garbled scan (BlackMyData 1.5.3)', () => {
  const PATIENT_OCR = [
    'ARZTPRAXISDR MED STEFAN KAHLER',
    'Hauptstrans 88. 80331 Mänchen- Tol 069 12345678',
    'Patientin: Erika Mustermann',
    'Geburtsdatum 12051669',
    '"Wohnort Leopoldstrans 14 80802 Manche',
    '(EMail erkamusiermann@webde'
  ].join('\n');

  it('finds birth date, e-mail and address by their labels', () => {
    const r = found(PATIENT_OCR);
    expect(r).toContain('date:12051669');
    expect(r).toContain('email:erkamusiermann@webde');
    expect(r).toContain('address:Leopoldstrans 14 80802 Manche');
    expect(r).not.toContain('address:80802 Manche');
  });

  it('a labelled birth date in running text is found once, without the next word', () => {
    const r = found('Herr Max Muster, geboren am 24.08.1981 in Hamburg, ist Mandant.');
    expect(r.filter((x) => x.startsWith('date:'))).toHaveLength(1);
    expect(r.some((x) => /1981 i/.test(x))).toBe(false);
  });

  it('a labelled e-mail split by OCR is taken whole, but stops at the next label', () => {
    expect(found('E-Mail: erika mustermann@web de')).toContain('email:erika mustermann@web de');
    const r = found('E-Mail: info@firma.de Telefon: 0171 4567890');
    expect(r).toContain('email:info@firma.de');
    expect(r.some((x) => x.startsWith('email:') && x.includes('Telefon'))).toBe(false);
  });

  it('labels without a value are not redacted', () => {
    const r = found('Bitte E-Mail senden.\nAdresse unbekannt\nGeburtsdatum: siehe Akte');
    expect(r.some((x) => /^(email|address|date):/.test(x))).toBe(false);
  });
});

describe('letterheads, generic person words and family roles (BlackMyData engine 1.5.4)', () => {
  const found = (t: string, s: any = 'balanced') => detectPiiRules(t, {}, {}, null, s).map((m) => `${m.category}:${m.text}`);
  it('finds street, place and doctor in an OCR-garbled letterhead from the standard level on', () => {
    const head = 'ARZTPRAXISDR MED STEFAN KAHLER\nHauptstrans 88. 80331 Mänchen- Tol 069 12345678';
    const r = found(head);
    expect(r).toContain('address:Hauptstrans 88');
    expect(r).toContain('address:80331 Mänchen');
    expect(r).toContain('name:STEFAN KAHLER');
    expect(found(head, 'low')).not.toContain('address:Hauptstrans 88');
    expect(found('Die Geldstrafe 500 Euro und eine Strafe 20 folgen.', 'high').some((x) => x.startsWith('address:'))).toBe(false);
  });
  it("does not take 'Person' for a name and keeps 'Ehefrau Erika Mustermann' whole", () => {
    const r = found('Ihre Ehefrau Erika Mustermann\nist als zweite versicherte Person eingetragen.');
    expect(r.some((x) => /Person/.test(x))).toBe(false);
    expect(r).toContain('name:Erika Mustermann');
  });
});
