// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
import { describe, it, expect } from 'vitest';
import {
  detectPiiRules,
  isValidIban,
  mapEntitiesToWordRects,
  formatCategoryLabel,
  getCategoryGroup,
  type PageWord
} from './pii';

describe('PII Engine - German DSGVO Entity Detection', () => {
  it('verifies IBAN checksums correctly with Modulo 97', () => {
    // Valid German IBANs (Deutsche Bank, Commerzbank test accounts)
    expect(isValidIban('DE89 3704 0044 0532 0130 00')).toBe(true);
    expect(isValidIban('DE89370400440532013000')).toBe(true);
    // Invalid IBAN (wrong check digits)
    expect(isValidIban('DE00 3704 0044 0532 0130 00')).toBe(false);
    expect(isValidIban('DE99 1234 5678 9012 3456 78')).toBe(false);
  });

  it('detects IBANs in text', () => {
    const text = 'Bitte überweisen Sie den Betrag an DE89 3704 0044 0532 0130 00 bis morgen.';
    const matches = detectPiiRules(text, {}, {}, null, 'balanced');
    const ibanMatch = matches.find((m) => m.category === 'iban');
    expect(ibanMatch).toBeDefined();
    expect(ibanMatch?.text).toContain('DE89 3704 0044 0532 0130 00');
  });

  it('detects strict E-Mails and ignores greetings', () => {
    const text = 'Hallo zusammen, kontaktieren Sie uns unter support@allinonemediamanager.de oder info@blackmydata.de.';
    const matches = detectPiiRules(text, {}, {}, null, 'balanced');
    const emails = matches.filter((m) => m.category === 'email').map((m) => m.text);
    expect(emails).toContain('support@allinonemediamanager.de');
    expect(emails).toContain('info@blackmydata.de');
    expect(emails.some((e) => e.startsWith('Hallo'))).toBe(false);
  });

  it('detects German phone numbers (mobile and landline)', () => {
    const text = 'Rufen Sie an unter +49 30 12345678 oder Mobil 0171 9876543.';
    const matches = detectPiiRules(text, {}, {}, null, 'balanced');
    const phones = matches.filter((m) => m.category === 'phone').map((m) => m.text);
    expect(phones.length).toBeGreaterThanOrEqual(2);
    expect(phones.some((p) => p.includes('12345678'))).toBe(true);
    expect(phones.some((p) => p.includes('0171'))).toBe(true);
  });

  it('detects German street addresses and PLZ + City', () => {
    const text = 'Der Firmensitz befindet sich in der Friedrichstraße 42, 10117 Berlin.';
    const matches = detectPiiRules(text, {}, {}, null, 'balanced');
    const addresses = matches.filter((m) => m.category === 'address').map((m) => m.text);
    expect(addresses.length).toBeGreaterThanOrEqual(1);
    expect(addresses.some((a) => a.includes('Friedrichstraße') || a.includes('10117'))).toBe(true);
  });

  it('detects Person Names with salutation context', () => {
    const text = 'Sehr geehrter Herr Dr. Max Mustermann, wir bestätigen den Eingang Ihres Schreibens.';
    const matches = detectPiiRules(text, {}, {}, null, 'balanced');
    const nameMatch = matches.find((m) => m.category === 'name' || m.category === 'first_name' || m.category === 'last_name');
    expect(nameMatch).toBeDefined();
    expect(nameMatch?.text).toContain('Mustermann');
  });

  it('detects Person Names with form labels', () => {
    const text = 'Vorname: Erika\nNachname: Mustermann\nGeburtsdatum: 12.08.1964';
    const matches = detectPiiRules(text, {}, {}, null, 'balanced');
    const names = matches.filter((m) => m.category === 'name' || m.category === 'first_name' || m.category === 'last_name').map((m) => m.text);
    expect(names.some((n) => n.includes('Erika') || n.includes('Mustermann'))).toBe(true);
    const dateMatch = matches.find((m) => m.category.includes('date'));
    expect(dateMatch).toBeDefined();
    expect(dateMatch?.text).toContain('12.08.1964');
  });

  it('correctly disambiguates polysemous words (e.g. Rose / Schwarz / Weiß)', () => {
    // "Die Rose blüht im Garten" -> Rose is an object/flower, should NOT be detected as person
    const sentenceFlower = 'Die Rose blüht schön im Garten.';
    const matchesFlower = detectPiiRules(sentenceFlower, {}, {}, null, 'balanced');
    expect(matchesFlower.filter((m) => m.category === 'name')).toHaveLength(0);

    // "Herr Rose unterschrieb den Vertrag" -> Rose is a person
    const sentencePerson = 'Herr Rose unterschrieb gestern den Vertrag.';
    const matchesPerson = detectPiiRules(sentencePerson, {}, {}, null, 'balanced');
    expect(matchesPerson.some((m) => m.category === 'name' && m.text.includes('Rose'))).toBe(true);
  });

  it('detects German Steuer-ID and Pass-ID', () => {
    const text = 'Steuer-ID: 04 452 397 815 und Ausweis-Nr: T22000129';
    const matches = detectPiiRules(text, {}, {}, null, 'balanced');
    const taxMatch = matches.find((m) => m.category === 'tax_id');
    const idMatch = matches.find((m) => m.category === 'id');
    expect(taxMatch).toBeDefined();
    expect(taxMatch?.text).toContain('04 452 397 815');
    expect(idMatch).toBeDefined();
    expect(idMatch?.text).toContain('T22000129');
  });

  it('respects sensitivity levels: minimal vs maximum', () => {
    const text = 'Ref-ID: REF-998822. Frau Schmidt reist nach München.';
    const matchesMinimal = detectPiiRules(text, {}, {}, null, 'minimal');
    const matchesMax = detectPiiRules(text, {}, {}, null, 'maximum');

    // In maximum mode, REF-998822 should be detected
    expect(matchesMax.some((m) => m.text.includes('REF-998822'))).toBe(true);
    // In minimal mode, unknown reference IDs without hard PII category are skipped
    expect(matchesMinimal.some((m) => m.text.includes('REF-998822'))).toBe(false);
  });

  it('maps detected entities to word bounding boxes', () => {
    const pageWords: PageWord[] = [
      { text: 'Herr', clean: 'Herr', rect: [10, 10, 30, 20] },
      { text: 'Max', clean: 'Max', rect: [35, 10, 55, 20] },
      { text: 'Mustermann', clean: 'Mustermann', rect: [60, 10, 110, 20] }
    ];
    const text = 'Herr Max Mustermann';
    const matches = detectPiiRules(text, {}, {}, null, 'balanced');
    const mapped = mapEntitiesToWordRects(matches, pageWords, 0);

    expect(mapped.length).toBeGreaterThanOrEqual(1);
    expect(mapped[0].rects.length).toBeGreaterThanOrEqual(1);
    expect(mapped[0].enabled).toBe(true);
    expect(mapped[0].pageIndex).toBe(0);
  });

  it('categorizes entities into filter groups', () => {
    expect(getCategoryGroup('name')).toBe('names');
    expect(getCategoryGroup('first_name')).toBe('names');
    expect(getCategoryGroup('iban')).toBe('ibans');
    expect(getCategoryGroup('address')).toBe('addresses');
    expect(getCategoryGroup('email')).toBe('emails');
    expect(getCategoryGroup('phone')).toBe('numbers');
    expect(getCategoryGroup('tax_id')).toBe('numbers');
    expect(formatCategoryLabel('iban')).toBe('IBAN');
    expect(formatCategoryLabel('name')).toBe('Name');
  });
});
