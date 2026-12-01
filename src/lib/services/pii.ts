// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * BlackMyData / All-in-One Media Manager - 100% Client-Side German PII & Context Disambiguation Engine
 * Ported from BlackMyData's pii_engine.js with strict typing and IBAN checksum validation.
 */

export type SensitivityLevel = 'minimal' | 'low' | 'balanced' | 'high' | 'maximum';

export interface PiiCategories {
  granularity?: 'coarse' | 'granular' | 'fine';
  names?: boolean;
  first_names?: boolean;
  last_names?: boolean;
  titles?: boolean;
  addresses?: boolean;
  streets?: boolean;
  house_numbers?: boolean;
  zip_codes?: boolean;
  cities?: boolean;
  emails?: boolean;
  phones?: boolean;
  ibans?: boolean;
  bics?: boolean;
  tax_ids?: boolean;
  social_security_ids?: boolean;
  ids?: boolean;
  dates?: boolean;
  birth_dates?: boolean;
  general_dates?: boolean;
  organizations?: boolean;
  custom_keywords?: string[];
}

export interface PiiExceptions {
  whitelist?: string[];
  case_sensitive?: boolean;
}

export interface KnownNames {
  first_names: Set<string>;
  last_names: Set<string>;
}

export interface PiiMatch {
  id: string;
  text: string;
  category: string;
  start: number;
  end: number;
  confidence: number;
  source: string;
}

export interface PageWord {
  text: string;
  clean: string;
  rect: [number, number, number, number];
  confidence?: number;
}

export interface MappedEntity {
  id: string;
  text: string;
  category: string;
  confidence: number;
  source: string;
  pageIndex: number;
  rects: [number, number, number, number][];
  enabled: boolean;
}

export const COMMON_FIRST_NAMES = new Set([
  'alexander', 'amelie', 'andreas', 'anja', 'anna', 'annika', 'anton', 'axel',
  'bärbel', 'baerbel', 'ben', 'benjamin', 'bernd', 'bettina', 'bianca', 'birgit',
  'brigitte', 'britta', 'carina', 'carsten', 'charlotte', 'christa', 'christian',
  'christina', 'christine', 'christoph', 'christopher', 'clara', 'claudia',
  'dagmar', 'daniel', 'daniela', 'david', 'dennis', 'detlef', 'dieter', 'dirk',
  'dominik', 'elena', 'elias', 'elisabeth', 'elke', 'emil', 'emilia', 'emma',
  'erik', 'erika', 'ernst', 'eva', 'fabian', 'felix', 'finn', 'flora', 'florian',
  'frank', 'franz', 'franziska', 'frieda', 'friedrich', 'gabriele', 'georg',
  'gerd', 'gerda', 'gerhard', 'gisela', 'greta', 'günter', 'guenter', 'günther',
  'guenther', 'hannah', 'hannelore', 'hans', 'harald', 'hartmut', 'heike',
  'heinrich', 'heinz', 'helga', 'helmut', 'henry', 'herbert', 'hermann',
  'hildegard', 'holger', 'horst', 'ida', 'ilse', 'ingo', 'ingrid', 'iris',
  'irmgard', 'jan', 'jana', 'jannik', 'jasmin', 'jennifer', 'jens', 'jessica',
  'joachim', 'johanna', 'johannes', 'jonas', 'jonathan', 'jörg', 'joerg', 'josef',
  'julia', 'julian', 'jürgen', 'juergen', 'jutta', 'karin', 'karl', 'karla',
  'karsten', 'katharina', 'kathrin', 'katja', 'katrin', 'kerstin', 'kevin',
  'klara', 'klaus', 'konrad', 'kurt', 'lara', 'laura', 'lea', 'lena', 'leni',
  'leon', 'leonie', 'liam', 'lilly', 'lily', 'lina', 'lisa', 'lothar',
  'lotta', 'louis', 'lucas', 'luisa', 'luise', 'luka', 'lukas', 'maja', 'manfred',
  'manuel', 'manuela', 'marc', 'marcel', 'marco', 'marcus', 'maria', 'marianne',
  'marie', 'marion', 'mark', 'markus', 'martin', 'martina', 'mathilda', 'matteo',
  'matthias', 'max', 'maximilian', 'melanie', 'mia', 'michael', 'mila', 'monika',
  'moritz', 'nadine', 'nele', 'nicole', 'niklas', 'nils', 'nina', 'noah',
  'norbert', 'oliver', 'otto', 'pascal', 'patrick', 'paul', 'peter', 'petra',
  'philipp', 'pia', 'rainer', 'ralf', 'ralph', 'renate', 'rené', 'rene',
  'reinhard', 'rolf', 'rosa', 'rose', 'roswitha', 'rudi', 'sabine', 'sabrina',
  'samuel', 'sandra', 'sara', 'sarah', 'sascha', 'sebastian', 'sepp', 'siegfried',
  'silke', 'silvia', 'simon', 'simone', 'sofia', 'sommer', 'sonja', 'sophia',
  'stefan', 'stefanie', 'steffi', 'stephan', 'susanne', 'sven', 'svenja',
  'sylvia', 'tanja', 'theo', 'thomas', 'thorsten', 'tim', 'tobias', 'torsten',
  'ulrich', 'ursula', 'uwe', 'vanessa', 'verena', 'victoria', 'viktoria',
  'viola', 'volker', 'walter', 'werner', 'wilhelm', 'wolf', 'wolfgang'
]);

export const COMMON_LAST_NAMES = new Set([
  'müller', 'mueller', 'schmidt', 'schmitt', 'schmied', 'schneider', 'fischer',
  'weber', 'meyer', 'meier', 'maier', 'mayer', 'wagner', 'becker', 'schulz',
  'schulze', 'schultze', 'hoffmann', 'hofmann', 'schäfer', 'schaefer',
  'schröder', 'schroeder', 'neumann', 'zimmermann', 'krüger', 'krueger',
  'hartmann', 'werner', 'schmitz', 'krause', 'lehmann', 'köhler', 'koehler',
  'herrmann', 'huber', 'möller', 'moeller', 'kähler', 'kaehler', 'schubert',
  'lorenz', 'baumann', 'albrecht', 'böhm', 'boehm', 'schumacher', 'krämer',
  'kraemer', 'vogt', 'voigt', 'seidel', 'brandt', 'schreiber', 'schulte',
  'dietrich', 'ziegler', 'kühn', 'kuehn', 'kuhn', 'pohl', 'bergmann',
  'pfeiffer', 'bärwald', 'baerwald', 'mustermann', 'musterfrau', 'lindner',
  'reuter', 'reuther', 'richter', 'winkler', 'beck', 'kopp', 'busch', 'horn',
  'sauer', 'arnold', 'wolff', 'pätzold', 'paetzold', 'kowalski', 'nowak',
  'yilmaz', 'kaya', 'demir', 'özdemir', 'oezdemir', 'nguyen', 'rossi',
  'lindemann', 'kramer', 'franke', 'simon', 'ludwig', 'winter', 'kraus',
  'martin', 'otto', 'scholz', 'günther', 'guenther', 'vogel', 'stein', 'jäger',
  'jaeger', 'weiß', 'weiss', 'sommer', 'groß', 'gross', 'heinrich', 'haas',
  'graf', 'engel', 'thomas', 'schwarz', 'braun', 'klein', 'wolf', 'fuchs',
  'kaiser', 'könig', 'koenig', 'bauer', 'koch'
]);

export const POLYSEMOUS_WORDS = new Set([
  'schwarz', 'weiß', 'weiss', 'braun', 'klein', 'groß', 'gross', 'jung', 'alt',
  'lang', 'kurz', 'roth', 'rot', 'sauer', 'ernst', 'frank', 'frei', 'fromm',
  'klug', 'stolz', 'wild', 'zart', 'fein', 'hart', 'weich', 'kalt', 'warm',
  'winter', 'sommer', 'herbst', 'frühling', 'mai', 'august',
  'wolf', 'wölfe', 'vogel', 'vögel', 'fuchs', 'füchse', 'hahn', 'hase', 'hasen',
  'bär', 'bären', 'hirsch', 'adler', 'fink', 'strauß', 'schwan',
  'koch', 'bauer', 'bäcker', 'fleischer', 'maurer', 'zimmermann', 'schreiner',
  'maler', 'schmied', 'schreiber', 'könig', 'kaiser', 'fürst', 'graf', 'herzog',
  'baron', 'richter', 'jäger', 'jaeger', 'krieger', 'schütze', 'sänger', 'ritter',
  'held', 'meister', 'schüler', 'gast', 'wirt', 'freund', 'feind',
  'rose', 'rosen', 'rosa', 'jasmin', 'iris', 'flora', 'viola', 'lily', 'lilly',
  'heide', 'linde', 'stern', 'stein', 'berg', 'tal', 'wald', 'baum', 'busch',
  'strauch', 'blatt', 'blume', 'horn', 'engel', 'teufel', 'kraft', 'sturm',
  'wind', 'schnee', 'regen', 'frost', 'eis', 'gold', 'silber', 'stahl', 'eisen',
  'glas', 'holz', 'korn', 'mehl', 'brot', 'salz', 'pfeffer', 'bier', 'wein',
  'wasser', 'brücke', 'straße', 'weg', 'platz', 'hof', 'burg', 'turm', 'tor',
  'wand', 'mauer', 'dach', 'zimmer', 'kammer', 'küche', 'keller', 'garten',
  'park', 'feld', 'wiese', 'acker', 'moor', 'see', 'teich', 'bach', 'fluss',
  'meer', 'strand', 'ufer', 'insel', 'hafen', 'schiff', 'boot', 'wagen',
  'horst'
]);

export const DETERMINERS_AND_ARTICLES = new Set([
  'ein', 'eine', 'einer', 'einem', 'einen', 'eines',
  'kein', 'keine', 'keiner', 'keinem', 'keinen', 'keines',
  'der', 'die', 'das', 'des', 'dem', 'den',
  'dieser', 'diese', 'dieses', 'diesem', 'diesen',
  'jener', 'jene', 'jenes', 'jenem', 'jenen',
  'solcher', 'solche', 'solches', 'solchem', 'solchen',
  'jeder', 'jede', 'jedes', 'jedem', 'jeden',
  'mancher', 'manche', 'manches', 'manchem', 'manchen',
  'welcher', 'welche', 'welches', 'welchem', 'welchen',
  'alle', 'aller', 'allen', 'alles',
  'einige', 'einiger', 'einigen', 'einiges',
  'etliche', 'etlicher', 'etlichen',
  'mehrere', 'mehreren',
  'viele', 'vieler', 'vielen', 'viel',
  'wenige', 'weniger', 'wenigen', 'wenig',
  'mein', 'meine', 'meiner', 'meinem', 'meinen', 'meines',
  'dein', 'deine', 'deiner', 'deinem', 'deinen', 'deines',
  'sein', 'seine', 'seiner', 'seinem', 'seinen', 'seines',
  'ihr', 'ihre', 'ihrer', 'ihrem', 'ihren', 'ihres',
  'unser', 'unsere', 'unserer', 'unserem', 'unseren', 'unseres',
  'euer', 'eure', 'eurer', 'eurem', 'euren', 'eures',
  'im', 'am', 'zum', 'zur', 'beim', 'vom', 'ins', 'ans', 'aufs', 'fürs', 'durchs', 'übers', 'unters'
]);

export const OBJECT_ACTION_WORDS = new Set([
  'gelegt', 'legen', 'legt', 'legte', 'gestellt', 'stellen', 'stellt', 'stellte',
  'gepflückt', 'pflücken', 'pflückt', 'pflückte', 'pflanzte', 'gepflanzte', 'gepflanzt', 'pflanzen',
  'blüht', 'geblüht', 'blühen', 'verwelkt', 'verwelken', 'duftet', 'geduftet', 'duften',
  'gekauft', 'kaufen', 'kaufte', 'geschenkt', 'verschenkt', 'schenkte',
  'gesichtet', 'erlegt', 'gejagt', 'jagen', 'jagt', 'jagte', 'gefressen', 'fressen', 'frass',
  'heulen', 'geheult', 'heult', 'zwitschern', 'gezwitschert', 'fliegen', 'geflogen', 'abgeschossen',
  'blumenstrauß', 'strauß', 'vase', 'blumentopf', 'beet', 'blumenbeet', 'garten', 'wald'
]);

export const SALUTATIONS_PATTERN =
  '(?:Herrn?[ \\t]+Prof\\.[ \\t]+Dr\\.(?:[ \\t]+med\\.)?|Frau[ \\t]+Prof\\.[ \\t]+Dr\\.(?:[ \\t]+med\\.)?|' +
  'Herrn?[ \\t]+Dr\\.(?:[ \\t]+med\\.)?|Frau[ \\t]+Dr\\.(?:[ \\t]+med\\.)?|' +
  'Prof\\.[ \\t]+Dr\\.(?:[ \\t]+med\\.)?|Dr\\.[ \\t]+med\\.|Dr\\.[ \\t]+jur\\.|' +
  'Herrn?|Frau|Dr\\.|Prof\\.|Dipl\\.-Ing\\.|Familie|Ehepaar|Gebrüder|' +
  'RA|Rechtsanwalt|Rechtsanwältin|Notar|Notarin|Kollege|Kollegin|Tante|Onkel|Liebe(?:r)?|Hallo)';

export const CONTEXTUAL_ROLE_PATTERN =
  '(?:Familie|Ehepaar|Gebrüder|Kollege|Kollegin|Patient|Patientin|Mandant|Mandantin|' +
  'Kunde|Kundin|Bewerber|Bewerberin|Zeuge|Zeugin|Angeklagte(?:r)?|Kläger(?:in)?|' +
  'Beklagte(?:r)?|Mieter(?:in)?|Vermieter(?:in)?|Eigentümer(?:in)?|Antragsteller(?:in)?|' +
  'Sachbearbeiter(?:in)?:?|Ansprechpartner(?:in)?:?|Prüfer(?:in)?:?|Gutachter(?:in)?:?|' +
  'Richter(?:in)?|Staatsanwalt|Staatsanwältin|Rechtsanwalt|Rechtsanwältin|' +
  'Kommissar(?:in)?|Abgeordnete(?:r)?|Bürgermeister(?:in)?|Minister(?:in)?|' +
  'Präsident(?:in)?|Kanzler(?:in)?|Direktor(?:in)?|Leiter(?:in)?|Chef(?:in)?|' +
  'Vorstand|Geschäftsführer(?:in)?|' +
  // family members in forms and letters ("Ihre Ehefrau Erika Mustermann")
  'Ehefrau|Ehemann|Ehegatte|Ehegattin|Ehepartner(?:in)?|Lebenspartner(?:in)?|Lebensgefährt(?:e|in)|' +
  'Tochter|Sohn|Mutter|Vater|Bruder|Schwester|Enkel(?:in)?)';

export const TITLE_TOKENS = new Set([
  'herr', 'herrn', 'frau', 'dr.', 'dr', 'prof.', 'prof', 'dipl.-ing.', 'med.', 'med', 'jur.', 'jur',
  'ra', 'rechtsanwalt', 'rechtsanwältin', 'notar', 'notarin',
  'familie', 'ehepaar', 'gebrüder', 'kollege', 'kollegin', 'tante', 'onkel'
]);

export const ROLE_TOKENS = new Set([
  ...TITLE_TOKENS,
  'mandant', 'mandantin', 'patient', 'patientin', 'kunde', 'kundin',
  'ehefrau', 'ehemann', 'ehegatte', 'ehegattin', 'ehepartner', 'ehepartnerin', 'lebenspartner', 'lebenspartnerin',
  'lebensgefährte', 'lebensgefährtin', 'tochter', 'sohn', 'mutter', 'vater', 'bruder', 'schwester', 'enkel', 'enkelin',
  'kollege', 'kollegin', 'zeuge', 'zeugin', 'richter', 'richterin',
  'rechtsanwalt', 'rechtsanwältin', 'staatsanwalt', 'staatsanwältin',
  'kläger', 'klägerin', 'beklagte', 'beklagter', 'angeklagte', 'angeklagter',
  'mieter', 'mieterin', 'vermieter', 'vermieterin', 'eigentümer', 'eigentümerin',
  'antragsteller', 'antragstellerin', 'bewerber', 'bewerberin',
  'sachbearbeiter', 'sachbearbeiterin', 'ansprechpartner', 'ansprechpartnerin',
  'prüfer', 'prüferin', 'gutachter', 'gutachterin', 'direktor', 'direktorin',
  'leiter', 'leiterin', 'chef', 'chefin', 'vorstand', 'geschäftsführer',
  'geschäftsführerin', 'bürgermeister', 'bürgermeisterin', 'minister',
  'ministerin', 'präsident', 'präsidentin', 'kanzler', 'kanzlerin',
  'kommissar', 'kommissarin', 'abgeordnete', 'abgeordneter'
]);

export const INFORMAL_SALUTATIONS = new Set(['liebe', 'lieber', 'hallo', 'tante', 'onkel']);

export const NON_NAMES = new Set([
  'gestern', 'heute', 'morgen', 'dann', 'da', 'dort', 'hier', 'nun',
  'deshalb', 'jedoch', 'trotzdem', 'zudem', 'leider', 'zuvor', 'danach',
  'damals', 'bislang', 'bisher', 'bereits', 'oft', 'manchmal', 'immer',
  'nie', 'wieder', 'auch', 'selbst', 'dies', 'das', 'alles', 'nichts',
  'jemand', 'niemand', 'alle', 'einer', 'keiner', 'wer', 'was', 'wie',
  'wo', 'warum', 'weshalb', 'weswegen', 'wann', 'auf', 'in', 'an', 'unter', 'über',
  'sie', 'er', 'es', 'wir', 'ihr', 'ihnen', 'uns', 'euch'
]);

/**
 * Words that end like a street ("…tor", "…ring") but are none: "Der Faktor 2", "sowie Direktor 4".
 * Only entries the street patterns can actually reach (K22); checked case-insensitively against
 * the last word of a street candidate.
 */
export const NOT_STREETS =
  /^(?:monitor|doktor|direktor|rektor|lektor|faktor|sektor|traktor|reaktor|editor|vektor|indikator|moderator|navigator|generator|kalkulator|projektor|inspektor|mentor|senator|kurator|operator|investor)$/i;

/** "Auftrag 4711", "Kundennummer 4711", "Stand 2024": a word + number above a PLZ line, but no street (K13/B5). */
export const BUSINESS_WORDS =
  /^(?:auftrag|auftragsnummer|kunde|kunden|kundengruppe|kundennummer|kapitel|stand|version|gruppe|position|pos|konto|vertrag|vertragsnummer|bestellung|bestellnummer|lieferung|lieferschein|versand|paket|sendung|sendungsnummer|raum|zimmer|etage|stock|ebene|abschnitt|paragraph|anlage|tabelle|abbildung|band|heft|ausgabe|jahrgang|klasse|stufe|level|termin|tag|woche|monat|jahr|quartal|order|customer|chapter|section|room|floor|page|parcel|shipment)$/i;

/** Country codes accepted for an unlabelled BIC next to an IBAN (B27). */
const BIC_COUNTRIES = new Set(
  'AD AE AT AU BA BE BG BR CA CH CN CY CZ DE DK EE ES FI FR GB GI GR HR HU IE IL IN IS IT JP KR LI LT LU LV MC ME MK MT MX NL NO NZ PL PT RO RS RU SA SE SG SI SK SM TR UA US VA ZA'.split(' ')
);

/**
 * BlackMyData version whose detection rules this file follows (K31) – shown on the redaction page.
 * Update it whenever rules are ported from BlackMyData's pii_engine.js.
 */
export const BMD_ENGINE_VERSION = '1.5.4';

export const STOPWORDS = new Set([
  // Words that stand for a person without naming one ("als zweite versicherte Person eingetragen").
  'person', 'personen', 'mensch', 'menschen', 'leute', 'persönlichkeit',
  ...DETERMINERS_AND_ARTICLES,
  ...NON_NAMES,
  ...ROLE_TOKENS,
  'gmbh', 'ag', 'kg', 'ohg', 'ug', 'gbr', 'ev', 'partner', 'kollegen',
  'abteilung', 'bereich', 'klinik', 'praxis', 'arztpraxis', 'kanzlei', 'anwaltskanzlei',
  'gericht', 'amtsgericht', 'landgericht', 'behörde', 'amt', 'ministerium',
  'polizei', 'staatsanwaltschaft', 'vertrag', 'kaufvertrag', 'mietvertrag',
  'bericht', 'antrag', 'schreiben', 'datum', 'geburtsdatum', 'nummer',
  'adresse', 'anschrift', 'wohnort', 'telefon', 'mobiltelefon', 'konto',
  'bank', 'bankverbindung', 'sparkasse', 'versicherung', 'krankenkasse',
  'techniker', 'allianz', 'aok', 'barmer', 'dak', 'iban', 'bic', 'swift',
  'steuer', 'steuernummer', 'identifikationsnummer', 'unterschrift',
  'betreff', 'bestätigung', 'eingang', 'unterlagen', 'rechtsstreit',
  'interessen', 'änderungen', 'grüßen', 'grüße', 'sitzung', 'schule',
  'urlaub', 'italien', 'deutschland', 'berlin', 'hamburg', 'münchen',
  'köln', 'frankfurt', 'stuttgart', 'düsseldorf', 'leipzig', 'dortmund',
  'essen', 'bremen', 'dresden', 'hannover', 'nürnberg', 'duisburg',
  'bochum', 'wuppertal', 'bielefeld', 'bonn', 'münster', 'karlsruhe',
  'mannheim', 'augsburg', 'wiesbaden', 'mönchengladbach', 'gelsenkirchen',
  'aachen', 'braunschweig', 'kiel', 'chemnitz', 'halle', 'magdeburg',
  'freiburg', 'krefeld', 'mainz', 'lübeck', 'erfurt', 'oberhausen',
  'rostock', 'kassel', 'hagen', 'potsdam', 'saarbrücken', 'hamm',
  'ludwigshafen', 'mülheim', 'oldenburg', 'osnabrück', 'leverkusen',
  'heidelberg', 'darmstadt', 'solingen', 'herne', 'neuss', 'regensburg',
  'paderborn', 'ingolstadt', 'offenbach', 'fürth', 'würzburg', 'ulm',
  'heilbronn', 'pforzheim', 'wolfsburg', 'göttingen', 'bottrop', 'reutlingen',
  'koblenz', 'bremerhaven', 'rems', 'bergisch', 'gladbach', 'jena',
  'remscheid', 'erlangen', 'moers', 'siegen', 'hildesheim', 'salzgitter',
  'montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag', 'sonntag',
  'januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august',
  'september', 'oktober', 'november', 'dezember', 'straße', 'strasse',
  'allee', 'platz', 'weg', 'ring', 'gasse', 'ufer', 'damm', 'chaussee',
  'haus', 'hause', 'tisch', 'garten', 'wald', 'dach', 'auto', 'erfolg', 'nacht', 'zeit'
]);

export const VERBA_DICENDI_PATTERN =
  '(?:sagte|sagt|fragte|fragt|meinte|meint|erklärte|erklärt|erwiderte|erwidert|' +
  'berichtet|berichtete|rief|schrieb|schreibt|antwortete|antwortet|betonte|betont|' +
  'bestätigte|bestätigt|ergänzte|behauptete|forderte|riet|wusste|teilte[ \\t]+mit|gab[ \\t]+an|' +
  'informierte|kontaktierte|erwähnte|versicherte|bemerkte|wandte[ \\t]+ein)';

export const ACTION_VERBS_PATTERN =
  '(?:geht|ging|gehe|kommen|kommt|kam|fährt|fuhr|reist|reiste|bleibt|blieb|' +
  'wohnt|wohnte|arbeitet|arbeitete|schläft|schlief|studiert|studierte|' +
  'telefoniert|telefonierte|besucht|besuchte|trifft|traf|hilft|half|sieht|sah|' +
  'unterschrieb|unterschrieben|unterschreibt|leitet|leitete|prüft|prüfte|geprüft|' +
  'übernimmt|übernahm|vertritt|vertrat|berät|beriet|klagt|klagte|kündigt|kündigte|' +
  'meldet|meldete|nimmt|nahm|erhält|erhielt|bittet|bat|dankt|dankte|wartet|wartete|' +
  'will|wollte|muss|musste|soll|sollte|kann|konnte|darf|durfte|möchte|möchten)';

export const AUX_PARTICIPLE_VERBS_PATTERN =
  '(?:angerufen|gearbeitet|unterschrieben|vorgelegt|mitgeteilt|bestätigt|teilgenommen|' +
  'gesagt|gefragt|geschrieben|geprüft|eingereicht|beantragt|überwiesen|bezahlt|' +
  'gekündigt|zugestimmt|abgelehnt|berichtet|erklärt|vereinbart|empfangen|gesendet|' +
  'verlassen|besucht|getroffen|geholfen|übernommen|geleitet)';

export function makeEntityId(): string {
  return Math.random().toString(36).substring(2, 10);
}

/**
 * Modulo-97 International IBAN Checksum Verification (ISO 7064)
 */
export function isValidIban(ibanStr: string): boolean {
  const clean = ibanStr.replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(clean)) return false;
  const rearranged = clean.slice(4) + clean.slice(0, 4);
  let numeric = '';
  for (let i = 0; i < rearranged.length; i++) {
    const code = rearranged.charCodeAt(i);
    if (code >= 65 && code <= 90) {
      numeric += (code - 55).toString();
    } else {
      numeric += rearranged[i];
    }
  }
  let remainder = 0;
  for (let i = 0; i < numeric.length; i += 7) {
    const block = remainder.toString() + numeric.substring(i, i + 7);
    remainder = parseInt(block, 10) % 97;
  }
  return remainder === 1;
}

export function isGranularCatMode(categories?: PiiCategories): boolean {
  const g = categories?.granularity ?? 'coarse';
  return g === 'granular' || g === 'fine';
}

export function isGrammaticallyExcluded(text: string, start: number, end: number): boolean {
  const candidate = text.slice(start, end).toLowerCase();
  const beforeText = text.slice(0, start).trimEnd();
  const wordsBefore = beforeText.match(/[a-zA-ZäöüÄÖÜß]+/g) || [];

  if (wordsBefore.length > 0) {
    const lastWord = wordsBefore[wordsBefore.length - 1].toLowerCase();
    if (DETERMINERS_AND_ARTICLES.has(lastWord)) {
      if (
        lastWord === 'das' &&
        (COMMON_FIRST_NAMES.has(candidate) ||
          COMMON_LAST_NAMES.has(candidate) ||
          ['rose', 'sommer', 'wolf', 'frank', 'vogel', 'ernst'].includes(candidate))
      ) {
        // allow e.g. 'das Rose nach hause geht'
      } else {
        return true;
      }
    }

    if (
      POLYSEMOUS_WORDS.has(candidate) &&
      ['ist', 'war', 'sind', 'waren', 'wird', 'wurde', 'bleibt', 'blieb', 'sehr', 'ziemlich', 'etwas', 'ganz', 'zu', 'so', 'wie', 'voll', 'voller'].includes(lastWord)
    ) {
      return true;
    }

    if (wordsBefore.length >= 2) {
      const secondLast = wordsBefore[wordsBefore.length - 2].toLowerCase();
      if (DETERMINERS_AND_ARTICLES.has(secondLast)) {
        if (ROLE_TOKENS.has(lastWord)) {
          // e.g. 'Unser Mandant Schneider' -> allowed
        } else if (
          secondLast === 'das' &&
          ['rose', 'sommer', 'wolf', 'frank', 'vogel', 'ernst'].includes(candidate) &&
          !['voller', 'ganzer', 'reiner'].includes(lastWord)
        ) {
          // allow
        } else {
          return true;
        }
      }
    }
  }

  const beforeParts = text.slice(Math.max(0, start - 45), start).split(/[.!?\n]/);
  const beforeWin = beforeParts[beforeParts.length - 1] || '';
  const afterWin = (text.slice(end, Math.min(text.length, end + 45)).split(/[.!?\n]/)[0]) || '';
  const windowWords = (beforeWin + ' ' + afterWin).toLowerCase().match(/[a-zA-ZäöüÄÖÜß]+/g) || [];
  if (POLYSEMOUS_WORDS.has(candidate)) {
    for (const w of windowWords) {
      if (OBJECT_ACTION_WORDS.has(w)) return true;
    }
  }

  const afterImmediate = text.slice(end, Math.min(text.length, end + 25));
  if (/^-(?:Straße|Strasse|Str\.|Weg|Platz|Allee|Ring|Gasse|Ufer|Chaussee|Damm|Institut|Klinik|Schule|GmbH|AG)\b/i.test(afterImmediate)) {
    return true;
  }

  return false;
}

export function hasPersonContext(text: string, start: number, end: number): boolean {
  if (isGrammaticallyExcluded(text, start, end)) return false;

  const beforeSlice = text.slice(Math.max(0, start - 60), start);
  const afterSlice = text.slice(end, Math.min(text.length, end + 60));

  const salOrRoleRe = new RegExp(`(?:${SALUTATIONS_PATTERN}|${CONTEXTUAL_ROLE_PATTERN})[ \\t:]*$`);
  if (salOrRoleRe.test(beforeSlice)) return true;
  if (/(?:Name|Vorname|Nachname|Patient|Mandant|Kunde|Vertragspartner|gez\.|gezeichnet|Unterschrift)[: \t]+$/i.test(beforeSlice)) {
    return true;
  }

  const vdBeforeRe = new RegExp(`(?:^|[^a-zA-ZäöüÄÖÜß])${VERBA_DICENDI_PATTERN}[ \\t]+$`);
  const vdAfterRe = new RegExp(`^[ \\t]+${VERBA_DICENDI_PATTERN}(?![a-zA-ZäöüÄÖÜß])`);
  if (vdBeforeRe.test(beforeSlice) || vdAfterRe.test(afterSlice)) return true;

  const actionAfterRe = new RegExp(`^[ \\t]+${ACTION_VERBS_PATTERN}(?![a-zA-ZäöüÄÖÜß])`);
  if (actionAfterRe.test(afterSlice)) return true;

  const auxAfterRe = new RegExp(`^[ \\t]+(?:hat|hatte|ist|war|wird|wurde)\\b[^.!?\\n;]{0,45}?\\b${AUX_PARTICIPLE_VERBS_PATTERN}\\b`);
  if (auxAfterRe.test(afterSlice)) return true;

  if (/(?:^|[^a-zA-ZäöüÄÖÜß])(?:dass|das|weil|ob|wenn|als|während|nachdem|bevor|obwohl|damit|falls)[ \t]+$/.test(beforeSlice)) {
    const subordVerbRe = new RegExp(`\\b(?:${ACTION_VERBS_PATTERN}|${VERBA_DICENDI_PATTERN}|krank|verhindert|anwesend|informiert|einverstanden)\\b`);
    if (subordVerbRe.test(afterSlice.slice(0, 50))) return true;
  }

  if (/(?:^|[^a-zA-ZäöüÄÖÜß])(?:mit|für|von|bei|dank|gegenüber|laut|gemäß)[ \t]+$/.test(beforeSlice)) {
    return true;
  }
  if (/(?:warten|wartet|wartete|warteten|freuen|freut|hoffen|hofft)[ \t]+auf[ \t]+$/i.test(beforeSlice)) {
    return true;
  }

  const mPrev = beforeSlice.match(/([A-ZÄÖÜ][a-zäöüß]{2,20})[ \t]+$/);
  if (mPrev) {
    const prevW = mPrev[1].toLowerCase();
    if (COMMON_FIRST_NAMES.has(prevW) && !POLYSEMOUS_WORDS.has(prevW)) return true;
  }
  const mNext = afterSlice.match(/^[ \t]+([A-ZÄÖÜ][a-zäöüß]{2,25})(?![a-zA-ZäöüÄÖÜß])/);
  if (mNext) {
    const nextW = mNext[1].toLowerCase();
    if (COMMON_LAST_NAMES.has(nextW) && !POLYSEMOUS_WORDS.has(nextW)) return true;
  }

  return false;
}

export function isWhitelistedText(text: string, exceptions?: PiiExceptions): boolean {
  if (!exceptions || !Array.isArray(exceptions.whitelist) || exceptions.whitelist.length === 0) {
    return false;
  }
  const caseSens = Boolean(exceptions.case_sensitive);
  const textCheck = caseSens ? text : text.toLowerCase();
  for (const rawItem of exceptions.whitelist) {
    const item = String(rawItem || '').trim();
    if (!item) continue;
    const itemCheck = caseSens ? item : item.toLowerCase();
    if (itemCheck === textCheck || textCheck.includes(itemCheck) || itemCheck.includes(textCheck)) {
      return true;
    }
  }
  return false;
}

export function spanOverlaps(s1: number, e1: number, spans: [number, number][]): boolean {
  if (s1 < 0 || e1 < 0) return false;
  for (const [s2, e2] of spans) {
    if (!(e1 <= s2 || s1 >= e2)) return true;
  }
  return false;
}

export function emitGranularNameParts(
  matches: PiiMatch[],
  nameText: string,
  start: number,
  end: number,
  confidence: number,
  source: string,
  categories: PiiCategories,
  salutationText = '',
  salutationStart = -1,
  salutationEnd = -1,
  fieldLabel = '',
  discoveredFirst: Set<string> | null = null,
  discoveredLast: Set<string> | null = null
) {
  const granular = isGranularCatMode(categories);
  const tokens = nameText.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return;

  let coreTokens: string[] = [];
  const embeddedTitles: string[] = [];
  const cleanTitleSet = new Set(Array.from(TITLE_TOKENS).map((t) => t.replace(/\.$/, '')));

  for (let idx = 0; idx < tokens.length; idx++) {
    const tok = tokens[idx];
    const cleanTok = tok.toLowerCase().replace(/\.$/, '');
    if (cleanTitleSet.has(cleanTok) && idx < tokens.length - 1) {
      embeddedTitles.push(tok);
    } else {
      coreTokens = tokens.slice(idx);
      break;
    }
  }

  if (coreTokens.length > 0) {
    if (coreTokens.length >= 2) {
      if (discoveredFirst) {
        for (const fnTok of coreTokens.slice(0, -1)) {
          if (!STOPWORDS.has(fnTok.toLowerCase()) && fnTok.length >= 2) {
            discoveredFirst.add(fnTok);
          }
        }
      }
      if (discoveredLast) {
        const lnTok = coreTokens[coreTokens.length - 1];
        if (!STOPWORDS.has(lnTok.toLowerCase()) && lnTok.length >= 2) {
          discoveredLast.add(lnTok);
        }
      }
    } else {
      const singleTok = coreTokens[0];
      const fl = (fieldLabel || '').toLowerCase().trim();
      const salClean = (salutationText || '').toLowerCase().trim();
      const isFormalSal = Boolean(salClean && !INFORMAL_SALUTATIONS.has(salClean)) || embeddedTitles.length > 0;
      if (!STOPWORDS.has(singleTok.toLowerCase()) && singleTok.length >= 2) {
        if (fl === 'nachname' || isFormalSal) {
          if (discoveredLast) discoveredLast.add(singleTok);
        } else if (fl === 'vorname') {
          if (discoveredFirst) discoveredFirst.add(singleTok);
        }
      }
    }
  }

  if (!granular) {
    if (categories.names ?? true) {
      matches.push({ id: makeEntityId(), text: nameText.trim(), category: 'name', start, end, confidence, source });
    }
    return;
  }

  if (salutationText && categories.titles) {
    for (const tTok of salutationText.trim().split(/\s+/)) {
      matches.push({ id: makeEntityId(), text: tTok, category: 'title', start: salutationStart, end: salutationEnd, confidence, source });
    }
  }
  if (embeddedTitles.length > 0 && categories.titles) {
    for (const et of embeddedTitles) {
      matches.push({ id: makeEntityId(), text: et, category: 'title', start, end, confidence, source });
    }
  }
  if (coreTokens.length === 0) return;

  if (coreTokens.length >= 2) {
    if (categories.first_names ?? true) {
      for (const fnTok of coreTokens.slice(0, -1)) {
        matches.push({ id: makeEntityId(), text: fnTok, category: 'first_name', start, end, confidence, source });
      }
    }
    if (categories.last_names ?? true) {
      matches.push({ id: makeEntityId(), text: coreTokens[coreTokens.length - 1], category: 'last_name', start, end, confidence, source });
    }
  } else {
    const singleTok = coreTokens[0];
    const tokLower = singleTok.toLowerCase();
    const fl = (fieldLabel || '').toLowerCase().trim();
    const salClean = (salutationText || '').toLowerCase().trim();
    const isFormalSal = Boolean(salClean && !INFORMAL_SALUTATIONS.has(salClean)) || embeddedTitles.length > 0;

    let isFirst = false;
    if (['vorname', 'first_name', 'first_names'].includes(fl)) {
      isFirst = true;
    } else if (['nachname', 'last_name', 'last_names'].includes(fl)) {
      isFirst = false;
    } else if (isFormalSal) {
      isFirst = false;
    } else if (COMMON_LAST_NAMES.has(tokLower) && !COMMON_FIRST_NAMES.has(tokLower)) {
      isFirst = false;
    } else if (COMMON_FIRST_NAMES.has(tokLower) && !COMMON_LAST_NAMES.has(tokLower)) {
      isFirst = true;
    } else if (COMMON_FIRST_NAMES.has(tokLower)) {
      isFirst = Boolean(categories.first_names);
    }

    if (isFirst && (categories.first_names ?? true)) {
      matches.push({ id: makeEntityId(), text: singleTok, category: 'first_name', start, end, confidence, source });
    } else if (!isFirst && (categories.last_names ?? true)) {
      matches.push({ id: makeEntityId(), text: singleTok, category: 'last_name', start, end, confidence, source });
    }
  }
}

export function detectPiiRules(
  text: string,
  categories: PiiCategories = {},
  exceptions: PiiExceptions = {},
  knownNames: KnownNames | null = null,
  sensitivity: SensitivityLevel = 'balanced'
): PiiMatch[] {
  if (!text) return [];
  const matches: PiiMatch[] = [];
  const isGranular = isGranularCatMode(categories);
  const nonNameSpans: [number, number][] = [];
  const normSens: SensitivityLevel = ['minimal', 'low', 'balanced', 'high', 'maximum'].includes(sensitivity) ? sensitivity : 'balanced';

  // Default flags if not specified
  const catEmails = categories.emails ?? true;
  const catIbans = categories.ibans ?? true;
  const catPhones = categories.phones ?? true;
  const catTaxIds = categories.tax_ids ?? true;
  const catAddresses = categories.addresses ?? true;
  const catDates = categories.dates ?? true;
  const catOrgs = categories.organizations ?? false;
  const catNames = categories.names ?? true;

  // 1. E-Mails (Strict format with valid TLD, avoiding trailing punctuation & greetings)
  const emailRe = /\b[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z]{2,}\b/g;
  let m: RegExpExecArray | null;
  while ((m = emailRe.exec(text)) !== null) {
    const emailVal = m[0];
    // Filter out common false positives on greetings
    if (/^(hallo|hi|guten-tag|moin)@/i.test(emailVal) && !emailVal.includes('.')) continue;
    nonNameSpans.push([m.index, m.index + emailVal.length]);
    if (catEmails) {
      matches.push({ id: makeEntityId(), text: emailVal, category: 'email', start: m.index, end: m.index + emailVal.length, confidence: 1.0, source: 'regex' });
    }
  }

  // 2. IBAN & BIC (with Checksum verification)
  const foundIbans: string[] = [];
  const ibanPositions: number[] = [];
  const ibanRe = /\b[A-Z]{2}\d{2}[ ]?(?:\d{4}[ ]?){2,7}\d{1,4}\b/g;
  while ((m = ibanRe.exec(text)) !== null) {
    const val = m[0].trim();
    const clean = val.replace(/\s+/g, '');
    if (clean.length >= 15) {
      // In minimal & low sensitivity, enforce mod 97 checksum; in balanced/higher accept checksum or valid format
      const isChecksumValid = isValidIban(clean);
      if (normSens === 'minimal' || normSens === 'low') {
        if (!isChecksumValid) continue;
      }
      foundIbans.push(clean);
      ibanPositions.push(m.index);
      nonNameSpans.push([m.index, m.index + m[0].length]);
      if (catIbans) {
        matches.push({
          id: makeEntityId(),
          text: val,
          category: 'iban',
          start: m.index,
          end: m.index + m[0].length,
          confidence: isChecksumValid ? 1.0 : 0.95,
          source: isChecksumValid ? 'checksum' : 'regex'
        });
      }
    }
  }

  const wantBic = isGranular ? (categories.bics ?? true) : catIbans;
  if (wantBic) {
    const bicCat = isGranular ? 'bic' : 'iban';
    const bicRe = /\b(?:BIC|SWIFT)?[:\s]*([A-Z]{4}[A-Z]{2}[A-Z0-9]{2}(?:[A-Z0-9]{3})?)\b/g;
    while ((m = bicRe.exec(text)) !== null) {
      const val = m[1] || m[0];
      // Without a "BIC"/"SWIFT" label any 8- or 11-letter capital word (product codes like
      // "PRODUCTX", OCR noise) would count. Unlabelled BICs need a real country code and an IBAN
      // within 200 characters (B27). (The former "not starting with DE" rule dropped real BICs
      // such as DEUTDEFF.)
      const labelled = /BIC|SWIFT/.test(m[0]);
      if (!labelled) {
        const nearIban = ibanPositions.some((p) => Math.abs(p - m!.index) <= 200);
        if (!nearIban || !BIC_COUNTRIES.has(val.substring(4, 6))) continue;
      }
      if (val.length === 8 || val.length === 11) {
        matches.push({ id: makeEntityId(), text: val, category: bicCat, start: m.index, end: m.index + m[0].length, confidence: 0.95, source: 'regex' });
      }
    }
  }

  // 3. Phones (German mobile and landline patterns)
  if (catPhones) {
    const phoneRe = /(?<![A-Za-z0-9#\-])(?:(?:\+|00)49[ \t\-\/]*(?:[1-9][0-9]{1,4}[ \t\-\/]+)?[0-9]{3,9}|0[1-9][0-9]{1,4}[ \t\-\/]+[0-9]{3,9})(?:[ \t\-\/]+[0-9]{1,5})?\b/g;
    while ((m = phoneRe.exec(text)) !== null) {
      const val = m[0].trim();
      const cleanDigits = val.replace(/\D/g, '');
      if (cleanDigits.length >= 7 && cleanDigits.length <= 15 && !foundIbans.some((ib) => ib.includes(cleanDigits))) {
        nonNameSpans.push([m.index, m.index + m[0].length]);
        matches.push({ id: makeEntityId(), text: val, category: 'phone', start: m.index, end: m.index + m[0].length, confidence: 0.90, source: 'regex' });
      }
    }

    // Labelled numbers ("Tel: …", "Mobil: …"): the label is the evidence, so the value is
    // taken even when OCR misreads digits (O/0, l/1, S/5, B/8 …) or a fold breaks the number.
    const labelPhoneRe = /\b(?:Tel(?:efon)?|Telephone|Phone|Mobil(?:telefon)?|Mob|Handy|Fon|Fax)\.?[ \t]*[:.]?[ \t]*((?:\+|00)?[0-9OoIlSsBPZ()][0-9OoIlSsBPZ() \t\/.\-]{4,24})/gi;
    while ((m = labelPhoneRe.exec(text)) !== null) {
      // Stop at a column gap and drop trailing non-digits (OCR noise next to the number).
      const val = m[1].split(/[ \t]{3,}/)[0].replace(/[^0-9]+$/, '').trim();
      const start = m.index + m[0].lastIndexOf(m[1]);
      const end = start + val.length;
      const digits = (val.match(/\d/g) || []).length;
      const digitLike = (val.match(/[0-9OoIlSsBPZ]/g) || []).length;
      if (digits >= 4 && digitLike >= 6 && !spanOverlaps(start, end, nonNameSpans)) {
        nonNameSpans.push([start, end]);
        matches.push({ id: makeEntityId(), text: val, category: 'phone', start, end, confidence: 0.85, source: 'label' });
      }
    }
  }

  // 4. Tax IDs & Social Security IDs & Passports
  if (catTaxIds) {
    const taxIdRe = /(?:Steuer[- ]?ID|IdNr|Identifikationsnummer)?[:\s]*\b(\d{2}[ \t]?\d{3}[ \t]?\d{3}[ \t]?\d{3})\b/gi;
    while ((m = taxIdRe.exec(text)) !== null) {
      const val = m[1] || m[0];
      const cleanDigits = val.replace(/\D/g, '');
      if (cleanDigits.length === 11 && !foundIbans.some((ib) => ib.includes(cleanDigits))) {
        matches.push({ id: makeEntityId(), text: val, category: 'tax_id', start: m.index, end: m.index + m[0].length, confidence: 0.95, source: 'regex' });
      }
    }

    const steuernrRe = /(?:Steuernummer|St\.-Nr\.)?[:\s]*\b(\d{2,3}[\/\s]\d{3}[\/\s]\d{4,5})\b/gi;
    while ((m = steuernrRe.exec(text)) !== null) {
      const val = m[1] || m[0];
      matches.push({ id: makeEntityId(), text: val, category: 'tax_id', start: m.index, end: m.index + m[0].length, confidence: 0.95, source: 'regex' });
    }
  }

  const wantSsn = isGranular ? (categories.social_security_ids ?? true) : catTaxIds;
  if (wantSsn) {
    const ssnCat = isGranular ? 'social_security_id' : 'tax_id';
    const rvnrRe = /\b\d{2}[ \t]?(?:0[1-9]|[12]\d|3[01])(?:0[1-9]|1[0-2])\d{2}[ \t]?[A-Z][ \t]?\d{3}\b/g;
    while ((m = rvnrRe.exec(text)) !== null) {
      matches.push({ id: makeEntityId(), text: m[0], category: ssnCat, start: m.index, end: m.index + m[0].length, confidence: 0.95, source: 'regex' });
    }
    const kvnrRe = /\b[A-Z]\d{9}\b/g;
    while ((m = kvnrRe.exec(text)) !== null) {
      const prefix = text.substring(Math.max(0, m.index - 35), m.index).toLowerCase();
      if (['invoice', 'rechnung', 'order', 'bestell', 'artikel', 'item', 'sku', 'tracking', '#'].some((w) => prefix.includes(w))) {
        continue;
      }
      matches.push({ id: makeEntityId(), text: m[0], category: ssnCat, start: m.index, end: m.index + m[0].length, confidence: 0.90, source: 'regex' });
    }
  }

  // Ausweis & Pass-IDs
  const passIdRe = /(?:Ausweis[- ]?Nr\.?|Pass[- ]?Nr\.?|Reisepass[- ]?Nr\.?|Personalausweis[- ]?Nr\.?)[:\s]*\b([A-Z0-9]{9,10})\b/gi;
  while ((m = passIdRe.exec(text)) !== null) {
    const val = m[1] || m[0];
    matches.push({ id: makeEntityId(), text: val, category: 'id', start: m.index, end: m.index + m[0].length, confidence: 0.95, source: 'regex' });
  }

  // 5. Addresses (Streets + House Numbers, PLZ + Cities)
  // OCR often misreads "straße" ("Hauptstrans 88", "Leopoldstrabe 14"). From the standard level on, these misreadings
  // count as a street too – a house number has to follow, which keeps words like "Strafe" out.
  const ocrStreet = normSens === 'minimal' || normSens === 'low' ? '' : 'strans|strabe|straBe|stra8e|strafse|strasze|strase|';
  const streetRe = new RegExp(String.raw`\b((?:[A-ZÄÖÜ][a-zäöüß]{1,25}[ \t\-])?[A-ZÄÖÜ][a-zäöüß]{2,25}(?:straße|strasse|str\.|STREET_OCRweg|platz|allee|ring|gasse|ufer|chaussee|damm|zeile|pfad|kamp|anger|steig|stieg|blick|berg|tal|grund|hang|rain|höhe|hoehe|feld|garten|park|markt|tor|brücke|wald|eck|hof|Straße|Strasse|Str\.|Weg|Platz|Allee|Ring|Gasse|Ufer|Chaussee|Damm|Blick|Berg|Tal|Feld))[ \t]+(\d{1,4}[ \t]?[a-zA-Z]?(?:[ \t]?[\/\-][ \t]?\d{1,4})?)\b`.replace('STREET_OCR', ocrStreet), 'g');
  // B5: no /i flag any more – with it the capital-letter checks were void ("sowie Direktor 4").
  // At most 3 spaces between PLZ and city: OCR of two-column layouts puts both columns on one
  // line, and an unlimited gap joined the PLZ of one column with the city of the other.
  const plzCityRe = /\b(\d{5})[ \t]{1,3}([A-ZÄÖÜ][a-zäöüß]{2,25}(?:[- ][A-ZÄÖÜ][a-zäöüß]{2,25})?)\b/g;
  const cityPlzRe = /\b([A-ZÄÖÜ][a-zäöüß]{2,25}),?[ \t]{1,3}(\d{5})\b/g;

  const streetMatches: Array<{ full: string; street: string; house: string; index: number; end: number }> = [];
  while ((m = streetRe.exec(text)) !== null) {
    // "Der Faktor 2", "Direktor 4" – words that only end like a street.
    if (NOT_STREETS.test(m[1].split(/[ \t\-]/).pop() || '')) continue;
    // A form label in front ("Wohnort Leopoldstraße 14") is not part of the address.
    let start = m.index;
    let full = m[0];
    let street = m[1];
    const label = street.match(/^(Wohnort|Wohnhaft|Adresse|Anschrift|Lieferadresse|Rechnungsadresse|Sitz|Standort)[ \t]+/);
    if (label) {
      start += label[0].length;
      full = full.slice(label[0].length);
      street = street.slice(label[0].length);
    }
    nonNameSpans.push([start, m.index + m[0].length]);
    streetMatches.push({ full, street, house: m[2], index: start, end: m.index + m[0].length });
  }

  const plzMatches: Array<{ full: string; plz: string; city: string; index: number; end: number }> = [];
  while ((m = plzCityRe.exec(text)) !== null) {
    nonNameSpans.push([m.index, m.index + m[0].length]);
    plzMatches.push({ full: m[0], plz: m[1], city: m[2], index: m.index, end: m.index + m[0].length });
  }
  while ((m = cityPlzRe.exec(text)) !== null) {
    if (!spanOverlaps(m.index, m.index + m[0].length, nonNameSpans)) {
      nonNameSpans.push([m.index, m.index + m[0].length]);
      plzMatches.push({ full: m[0], plz: m[2], city: m[1], index: m.index, end: m.index + m[0].length });
    }
  }

  // Address blocks: "Word 12" in the lines just above a "PLZ City" / "City, PLZ" line is the
  // street, even when OCR misspells the street name ("Sonnenhaldebtick 10").
  if (plzMatches.length > 0) {
    // K13/B5: house numbers have at most 3 digits here ("Stand 2024", "Kundennummer 4711" are no
    // streets), business words are excluded, and only the nearest non-empty line above the PLZ
    // line counts (it used to be three lines, so "Versand Paket 2" further up was taken).
    const blockStreetRe = /\b([A-ZÄÖÜ][A-Za-zÄÖÜäöüß.\-]{3,30}(?:[ \t][A-ZÄÖÜ][A-Za-zÄÖÜäöüß.\-]{2,30})?)[ \t]{1,3}(\d{1,3}[a-zA-Z]?)\b/g;
    for (const pm of [...plzMatches]) {
      const lineStart = text.lastIndexOf('\n', pm.index - 1) + 1;
      if (lineStart === 0) continue;
      let from = text.lastIndexOf('\n', lineStart - 2) + 1;
      // skip one empty line between street and PLZ line
      if (text.slice(from, lineStart).trim() === '' && from > 0) from = text.lastIndexOf('\n', from - 2) + 1;
      const region = text.slice(from, lineStart);
      blockStreetRe.lastIndex = 0;
      while ((m = blockStreetRe.exec(region)) !== null) {
        const start = from + m.index;
        const end = start + m[0].length;
        const word = m[1].toLowerCase();
        if (STOPWORDS.has(word) || spanOverlaps(start, end, nonNameSpans)) continue;
        if (/^(seite|page|invoice|rechnung|item|qty|nr|no|total|summe|artikel)$/i.test(word)) continue;
        if (BUSINESS_WORDS.test(word.split(/[ \t]/)[0]) || NOT_STREETS.test(m[1].split(/[ \t\-]/).pop() || '')) continue;
        nonNameSpans.push([start, end]);
        streetMatches.push({ full: m[0], street: m[1], house: m[2], index: start, end });
      }
    }
  }

  if (!isGranular) {
    if (catAddresses) {
      for (const sm of streetMatches) {
        matches.push({ id: makeEntityId(), text: sm.full, category: 'address', start: sm.index, end: sm.end, confidence: 0.95, source: 'regex' });
      }
      for (const pm of plzMatches) {
        matches.push({ id: makeEntityId(), text: pm.full, category: 'address', start: pm.index, end: pm.end, confidence: 0.90, source: 'regex' });
      }
    }
  } else {
    for (const sm of streetMatches) {
      if (categories.streets ?? true) {
        matches.push({ id: makeEntityId(), text: sm.street, category: 'street', start: sm.index, end: sm.index + sm.street.length, confidence: 0.95, source: 'regex' });
      }
      if (categories.house_numbers ?? true) {
        matches.push({ id: makeEntityId(), text: sm.house, category: 'house_number', start: sm.end - sm.house.length, end: sm.end, confidence: 0.95, source: 'regex' });
      }
    }
    for (const pm of plzMatches) {
      if (categories.zip_codes ?? true) {
        matches.push({ id: makeEntityId(), text: pm.plz, category: 'zip_code', start: pm.index, end: pm.index + pm.plz.length, confidence: 0.92, source: 'regex' });
      }
      if (categories.cities ?? true) {
        matches.push({ id: makeEntityId(), text: pm.city, category: 'city', start: pm.end - pm.city.length, end: pm.end, confidence: 0.90, source: 'regex' });
      }
    }
  }

  // 6. Dates & Birth Dates
  const birthRe = /(?:geboren[ \t]+am|geb\.|Geburtsdatum[: \t]*)[ \t]*(\d{1,2}\.[ \t]*(?:\d{1,2}|Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)\.?[ \t]*\d{4})/gi;
  const dateRe = /\b(?:0?[1-9]|[12][0-9]|3[01])\.(?:0?[1-9]|1[012])\.(?:19|20)\d\d\b/g;

  if (!isGranular) {
    if (catDates) {
      while ((m = birthRe.exec(text)) !== null) {
        const val = (m[1] || m[0]).trim();
        matches.push({ id: makeEntityId(), text: val, category: 'date', start: m.index, end: m.index + m[0].length, confidence: 0.95, source: 'regex' });
      }
      while ((m = dateRe.exec(text)) !== null) {
        matches.push({ id: makeEntityId(), text: m[0], category: 'date', start: m.index, end: m.index + m[0].length, confidence: 0.85, source: 'regex' });
      }
    }
  } else {
    const birthDateValues = new Set<string>();
    while ((m = birthRe.exec(text)) !== null) {
      const val = (m[1] || m[0]).trim();
      birthDateValues.add(val);
      if (categories.birth_dates ?? true) {
        matches.push({ id: makeEntityId(), text: val, category: 'birth_date', start: m.index, end: m.index + m[0].length, confidence: 0.95, source: 'regex' });
      }
    }
    if (categories.general_dates ?? true) {
      while ((m = dateRe.exec(text)) !== null) {
        const val = m[0].trim();
        if (birthDateValues.has(val)) continue;
        matches.push({ id: makeEntityId(), text: val, category: 'general_date', start: m.index, end: m.index + m[0].length, confidence: 0.85, source: 'regex' });
      }
    }
  }

  // 6b. Values after a field label (same rules as BlackMyData 1.5.3). On a poor scan the value itself is
  // often garbled ("Geburtsdatum 12051669", "(EMail erkamusiermann@webde", "Wohnort Leopoldstrans 14 80802
  // Manche"), so the value patterns above miss it – but the label is legible and is the evidence.
  // Each value stops at a column gap (3+ spaces) or the end of the line.
  const labelValueEnd = (raw: string) => raw.split(/[ \t]{3,}/)[0].replace(/[\s,;]+$/, '');
  const coveredByMatch = (start: number, end: number) => matches.some((x) => x.start <= start && x.end >= end);
  // Matches inside a longer labelled value are replaced by it (one finding for the whole address).
  const absorbInto = (start: number, end: number, cats: string[]) => {
    for (let i = matches.length - 1; i >= 0; i--) {
      if (cats.includes(matches[i].category) && matches[i].start >= start && matches[i].end <= end) matches.splice(i, 1);
    }
  };

  if (catEmails) {
    const labelEmailRe = /(?:^|[^A-Za-zÄÖÜäöüß])(?:E-?Mail(?:-Adresse)?|Mail)[ \t]*[:.]?[ \t]*([^\n]{5,90})/gi;
    while ((m = labelEmailRe.exec(text)) !== null) {
      // The whole value up to a column gap: OCR often splits an address ("erika mustermann@web de"),
      // and it ends before the next field label on the same line ("… Telefon: 0171 …").
      const val = labelValueEnd(m[1].split(/[ \t]+(?=(?:Tel(?:efon)?|Fax|Mobil|Handy|Web|www\.|Internet|IBAN)\b)/i)[0]).replace(/^[(\"'„“]+/, '').replace(/[.:)]+$/, '');
      if (!/@|\w\.\w{2,}/.test(val) || val.length > 70) continue; // "E-Mail senden" is no address
      const start = m.index + m[0].length - m[1].length + m[1].indexOf(val);
      const end = start + val.length;
      if (coveredByMatch(start, end)) continue;
      nonNameSpans.push([start, end]);
      matches.push({ id: makeEntityId(), text: val, category: 'email', start, end, confidence: 0.85, source: 'label' });
    }
  }

  const birthCat = isGranular ? ((categories.birth_dates ?? true) ? 'birth_date' : null) : catDates ? 'date' : null;
  if (birthCat) {
    // No /i flag: it would let the OCR-confusion class [OolISB] match any letter ("24.08.1981 in" → "… i").
    const labelBirthRe = /\b(?:[Gg]eburtsdatum|[Gg]eburtstag|[Gg]eb\.?-?(?:[Dd]atum|[Tt]ag)|[Gg]eb\.|[Gg]eboren(?:[ \t]+am)?|[Dd]ate of [Bb]irth|[Bb]irth ?[Dd]ate|DOB)[ \t]*[:.]?[ \t]*([0-9OolISB][0-9OolISB. \/-]{4,12}[0-9OolISB])/g;
    while ((m = labelBirthRe.exec(text)) !== null) {
      const val = labelValueEnd(m[1]);
      if ((val.match(/[0-9OolISB]/g) || []).length < 6 || (val.match(/\d/g) || []).length < 4) continue;
      const start = m.index + m[0].length - m[1].length;
      const end = start + val.length;
      if (coveredByMatch(start, end)) continue;
      nonNameSpans.push([start, end]);
      matches.push({ id: makeEntityId(), text: val, category: birthCat, start, end, confidence: 0.85, source: 'label' });
    }
  }

  const addrCat = isGranular ? ((categories.streets ?? true) ? 'street' : null) : catAddresses ? 'address' : null;
  if (addrCat) {
    const labelAddrRe = /\b(?:Wohnort|Wohnhaft(?:[ \t]+in)?|Anschrift|Adresse|Wohnadresse|Straße|Strasse|Address)\b[ \t]*[:.]?[ \t]*([^\n]{4,90})/gi;
    while ((m = labelAddrRe.exec(text)) !== null) {
      const val = labelValueEnd(m[1]).replace(/^["'„“]+/, '');
      // An address has a house number or postcode and no "@" (that is the e-mail label "E-Mail-Adresse").
      if (!/\d/.test(val) || val.includes('@') || val.length > 80) continue;
      const end = m.index + m[0].length - m[1].length + m[1].indexOf(val) + val.length;
      const start = end - val.length;
      if (coveredByMatch(start, end)) continue;
      absorbInto(start, end, ['address', 'street', 'house_number', 'zip_code', 'city']);
      nonNameSpans.push([start, end]);
      matches.push({ id: makeEntityId(), text: val, category: addrCat, start, end, confidence: 0.85, source: 'label' });
    }
  }

  // 6c. Names in capital letters after a title in letterheads ("DR. MED. STEFAN KAHLER", OCR also "ARZTPRAXISDR MED …").
  if (catNames || categories.last_names) {
    const capsDoctorRe = /(?:^|[^A-Za-zÄÖÜäöüß]|PRAXIS)(?:DR|PROF)\.?[ \t]*(?:(?:MED|DENT|JUR|RER\.?[ \t]*NAT)\.?[ \t]+)?([A-ZÄÖÜ]{2,20}(?:[ \t\-][A-ZÄÖÜ]{2,20}){1,2})(?![A-Za-zäöüß])/g;
    while ((m = capsDoctorRe.exec(text)) !== null) {
      const val = m[1];
      const end = m.index + m[0].length;
      const start = end - val.length;
      if (coveredByMatch(start, end)) continue;
      nonNameSpans.push([start, end]);
      matches.push({ id: makeEntityId(), text: val, category: isGranular ? 'last_name' : 'name', start, end, confidence: 0.8, source: 'title_caps' });
    }
  }

  // 8. Organizations
  const orgRe = /\b[A-ZÄÖÜ][A-Za-z0-9äöüß.\-&]{1,40}[ \t]+(?:GmbH(?:\s*&\s*Co\.\s*KG)?|AG|KG|OHG|UG(?:\s*\(haftungsbeschränkt\))?|e\.V\.|GbR)\b/g;
  while ((m = orgRe.exec(text)) !== null) {
    nonNameSpans.push([m.index, m.index + m[0].length]);
    if (catOrgs) {
      matches.push({ id: makeEntityId(), text: m[0], category: 'organization', start: m.index, end: m.index + m[0].length, confidence: 0.90, source: 'regex' });
    }
  }

  // 7. Names & Persons
  const wantAnyName = isGranular ? Boolean(categories.first_names || categories.last_names || categories.titles) : catNames;
  const discoveredFirstNames = new Set<string>(knownNames?.first_names ?? []);
  const discoveredLastNames = new Set<string>(knownNames?.last_names ?? []);
  const coveredNameSpans: [number, number][] = [];

  if (wantAnyName) {
    // A. Salutations + Name
    const salNameRe = new RegExp(`(?:^|[^a-zA-ZäöüÄÖÜß])(${SALUTATIONS_PATTERN})[ \\t]+([A-ZÄÖÜ][a-zäöüß]{2,20}(?:[ \\t]+[A-ZÄÖÜ][a-zäöüß]{2,20}){0,2})\\b`, 'g');
    while ((m = salNameRe.exec(text)) !== null) {
      const salPart = m[1].trim();
      const rawNamePart = m[2].trim();
      const rawTokens = rawNamePart.split(/\s+/);
      const validTokens: string[] = [];
      for (const tok of rawTokens) {
        if (TITLE_TOKENS.has(tok.toLowerCase().replace(/\.$/, '')) && validTokens.length === 0) {
          validTokens.push(tok);
        } else if (!STOPWORDS.has(tok.toLowerCase())) {
          validTokens.push(tok);
        } else {
          break;
        }
      }
      if (validTokens.length === 0) continue;
      const namePart = validTokens.join(' ');
      const fullMatchOffset = m[0].indexOf(m[1]);
      const salStart = m.index + fullMatchOffset;
      const salEnd = salStart + m[1].length;
      const sIdx = m.index + m[0].indexOf(m[2]);
      const eIdx = sIdx + namePart.length;

      if (!spanOverlaps(sIdx, eIdx, nonNameSpans) && !isGrammaticallyExcluded(text, sIdx, eIdx)) {
        coveredNameSpans.push([salStart, eIdx]);
        emitGranularNameParts(
          matches, namePart, sIdx, eIdx, 0.95, 'heuristic', categories,
          salPart, salStart, salEnd, '', discoveredFirstNames, discoveredLastNames
        );
      }
    }

    // B. Form Fields
    const fieldNameRe = /\b(Name|Vorname|Nachname|Patient(?:in)?|Mandant(?:in)?|Kunde|Kundin|Vertragspartner(?:in)?|gez\.|gezeichnet|Unterschrift)[: \t]+([A-ZÄÖÜ][a-zäöüß]{2,20}(?:[ \t]+[A-ZÄÖÜ][a-zäöüß]{2,20}){0,2})\b/gi;
    while ((m = fieldNameRe.exec(text)) !== null) {
      const fieldLbl = m[1].trim();
      const rawVal = m[2].trim();
      const validTokens: string[] = [];
      for (const tok of rawVal.split(/\s+/)) {
        if (!STOPWORDS.has(tok.toLowerCase())) {
          validTokens.push(tok);
        } else {
          break;
        }
      }
      if (validTokens.length === 0) continue;
      const val = validTokens.join(' ');
      const sIdx = m.index + m[0].indexOf(m[2]);
      const eIdx = sIdx + val.length;
      if (!spanOverlaps(sIdx, eIdx, nonNameSpans) && !spanOverlaps(sIdx, eIdx, coveredNameSpans)) {
        if (!isGrammaticallyExcluded(text, sIdx, eIdx)) {
          coveredNameSpans.push([sIdx, eIdx]);
          const lblHint = ['vorname', 'nachname'].includes(fieldLbl.toLowerCase()) ? fieldLbl : (validTokens.length === 1 ? 'nachname' : '');
          emitGranularNameParts(matches, val, sIdx, eIdx, 0.95, 'heuristic', categories, '', -1, -1, lblHint, discoveredFirstNames, discoveredLastNames);
        }
      }
    }

    // B2. Contextual Role Triggers (Patient Schmidt, Mieter Müller)
    if (normSens !== 'minimal') {
      const roleNameRe = new RegExp(`\\b(${CONTEXTUAL_ROLE_PATTERN})[ \\t]+([A-ZÄÖÜ][a-zäöüß]{2,25}(?:[ \\t]+[A-ZÄÖÜ][a-zäöüß]{2,25})?)\\b`, 'g');
      while ((m = roleNameRe.exec(text)) !== null) {
        const rawVal = m[2].trim();
        const validTokens: string[] = [];
        for (const tok of rawVal.split(/\s+/)) {
          if (!STOPWORDS.has(tok.toLowerCase())) {
            validTokens.push(tok);
          } else {
            break;
          }
        }
        if (validTokens.length === 0) continue;
        const val = validTokens.join(' ');
        const sIdx = m.index + m[0].indexOf(m[2]);
        const eIdx = sIdx + val.length;
        // A part already found on its own ("Mustermann" from the name list) is replaced by the full name after the role.
        const partOnly = coveredNameSpans.filter(([a, b]) => a < eIdx && b > sIdx).every(([a, b]) => a >= sIdx && b <= eIdx);
        if (!spanOverlaps(sIdx, eIdx, nonNameSpans) && partOnly && validTokens.length > 1) {
          for (let i = matches.length - 1; i >= 0; i--) {
            const x = matches[i];
            if (['name', 'first_name', 'last_name'].includes(x.category) && x.start >= sIdx && x.end <= eIdx) matches.splice(i, 1);
          }
          for (let i = coveredNameSpans.length - 1; i >= 0; i--) {
            if (coveredNameSpans[i][0] >= sIdx && coveredNameSpans[i][1] <= eIdx) coveredNameSpans.splice(i, 1);
          }
        }
        if (!spanOverlaps(sIdx, eIdx, nonNameSpans) && !spanOverlaps(sIdx, eIdx, coveredNameSpans)) {
          if (!isGrammaticallyExcluded(text, sIdx, eIdx)) {
            coveredNameSpans.push([sIdx, eIdx]);
            const lblHint = validTokens.length === 1 ? 'nachname' : '';
            emitGranularNameParts(matches, val, sIdx, eIdx, 0.93, 'context', categories, '', -1, -1, lblHint, discoveredFirstNames, discoveredLastNames);
          }
        }
      }
    }

    // C. Known First Name + Last Name Pair
    if (normSens !== 'minimal') {
      const pairRe = /\b([A-ZÄÖÜ][a-zäöüß]{2,20})[ \t]+([A-ZÄÖÜ][a-zäöüß]{2,25})\b/g;
      while ((m = pairRe.exec(text)) !== null) {
        const first = m[1];
        const last = m[2];
        const sIdx = m.index;
        const eIdx = m.index + m[0].length;
        if (spanOverlaps(sIdx, eIdx, nonNameSpans) || spanOverlaps(sIdx, eIdx, coveredNameSpans)) continue;
        if (COMMON_FIRST_NAMES.has(first.toLowerCase()) && !STOPWORDS.has(first.toLowerCase()) && !STOPWORDS.has(last.toLowerCase())) {
          if (!isGrammaticallyExcluded(text, sIdx, eIdx)) {
            coveredNameSpans.push([sIdx, eIdx]);
            emitGranularNameParts(matches, `${first} ${last}`, sIdx, eIdx, 0.88, 'gazetteer', categories, '', -1, -1, '', discoveredFirstNames, discoveredLastNames);
          }
        }
      }
    }

    // D. Subordinating Clauses ('dass Rose nach hause geht')
    if (normSens !== 'minimal') {
      const subordRe = new RegExp(`\\b(?:dass|das|weil|ob|wenn|als|während|nachdem|bevor|obwohl|damit|falls)\\s+([A-ZÄÖÜ][a-zäöüß]{2,20})\\b[^.!?\\n;]{0,40}?\\b${ACTION_VERBS_PATTERN}\\b`, 'g');
      while ((m = subordRe.exec(text)) !== null) {
        const name = m[1].trim();
        const sIdx = m.index + m[0].indexOf(m[1]);
        const eIdx = sIdx + name.length;
        if (!STOPWORDS.has(name.toLowerCase()) && !spanOverlaps(sIdx, eIdx, nonNameSpans) && !spanOverlaps(sIdx, eIdx, coveredNameSpans)) {
          if (!isGrammaticallyExcluded(text, sIdx, eIdx)) {
            coveredNameSpans.push([sIdx, eIdx]);
            emitGranularNameParts(matches, name, sIdx, eIdx, 0.95, 'context', categories, '', -1, -1, '', discoveredFirstNames, discoveredLastNames);
          }
        }
      }
    }

    // E1 & E2. Verba Dicendi
    if (normSens !== 'minimal') {
      const vdBeforeNameRe = new RegExp(`\\b${VERBA_DICENDI_PATTERN}[ \\t]+([A-ZÄÖÜ][a-zäöüß]{2,25})\\b`, 'g');
      while ((m = vdBeforeNameRe.exec(text)) !== null) {
        const name = m[1].trim();
        const sIdx = m.index + m[0].lastIndexOf(m[1]);
        const eIdx = sIdx + name.length;
        if (!STOPWORDS.has(name.toLowerCase()) && !spanOverlaps(sIdx, eIdx, nonNameSpans) && !spanOverlaps(sIdx, eIdx, coveredNameSpans)) {
          if (!isGrammaticallyExcluded(text, sIdx, eIdx)) {
            coveredNameSpans.push([sIdx, eIdx]);
            emitGranularNameParts(matches, name, sIdx, eIdx, 0.93, 'context', categories, '', -1, -1, '', discoveredFirstNames, discoveredLastNames);
          }
        }
      }

      const vdAfterNameRe = new RegExp(`\\b([A-ZÄÖÜ][a-zäöüß]{2,25})[ \\t]+${VERBA_DICENDI_PATTERN}\\b`, 'g');
      while ((m = vdAfterNameRe.exec(text)) !== null) {
        const name = m[1].trim();
        const sIdx = m.index;
        const eIdx = sIdx + name.length;
        if (!STOPWORDS.has(name.toLowerCase()) && !spanOverlaps(sIdx, eIdx, nonNameSpans) && !spanOverlaps(sIdx, eIdx, coveredNameSpans)) {
          if (!isGrammaticallyExcluded(text, sIdx, eIdx)) {
            coveredNameSpans.push([sIdx, eIdx]);
            emitGranularNameParts(matches, name, sIdx, eIdx, 0.93, 'context', categories, '', -1, -1, '', discoveredFirstNames, discoveredLastNames);
          }
        }
      }
    }

    // F. Action Verbs & Aux Participles
    if (normSens !== 'minimal') {
      const actRe = new RegExp(`\\b([A-ZÄÖÜ][a-zäöüß]{2,25})[ \\t]+${ACTION_VERBS_PATTERN}\\b`, 'g');
      while ((m = actRe.exec(text)) !== null) {
        const name = m[1].trim();
        const nl = name.toLowerCase();
        const sIdx = m.index;
        const eIdx = sIdx + name.length;
        if (!STOPWORDS.has(nl) && (COMMON_FIRST_NAMES.has(nl) || COMMON_LAST_NAMES.has(nl) || POLYSEMOUS_WORDS.has(nl))) {
          if (!spanOverlaps(sIdx, eIdx, nonNameSpans) && !spanOverlaps(sIdx, eIdx, coveredNameSpans) && !isGrammaticallyExcluded(text, sIdx, eIdx)) {
            coveredNameSpans.push([sIdx, eIdx]);
            emitGranularNameParts(matches, name, sIdx, eIdx, 0.90, 'context', categories, '', -1, -1, '', discoveredFirstNames, discoveredLastNames);
          }
        }
      }

      const auxRe = new RegExp(`\\b([A-ZÄÖÜ][a-zäöüß]{2,25})[ \\t]+(?:hat|hatte)\\b[^.!?\\n;]{0,45}?\\b${AUX_PARTICIPLE_VERBS_PATTERN}\\b`, 'g');
      while ((m = auxRe.exec(text)) !== null) {
        const name = m[1].trim();
        const nl = name.toLowerCase();
        const sIdx = m.index;
        const eIdx = sIdx + name.length;
        if (!STOPWORDS.has(nl) && (COMMON_FIRST_NAMES.has(nl) || COMMON_LAST_NAMES.has(nl) || POLYSEMOUS_WORDS.has(nl))) {
          if (!spanOverlaps(sIdx, eIdx, nonNameSpans) && !spanOverlaps(sIdx, eIdx, coveredNameSpans) && !isGrammaticallyExcluded(text, sIdx, eIdx)) {
            coveredNameSpans.push([sIdx, eIdx]);
            emitGranularNameParts(matches, name, sIdx, eIdx, 0.90, 'context', categories, '', -1, -1, '', discoveredFirstNames, discoveredLastNames);
          }
        }
      }
    }

    // H. Standalone First Names, Standalone Last Names & Polysemous Names with Context
    if (normSens !== 'minimal') {
      const wordRe = /\b([A-ZÄÖÜ][a-zäöüß]{2,25})\b/g;
      while ((m = wordRe.exec(text)) !== null) {
        const tok = m[1];
        const tokLower = tok.toLowerCase();
        const sIdx = m.index;
        const eIdx = sIdx + tok.length;

        if (STOPWORDS.has(tokLower)) continue;
        if (spanOverlaps(sIdx, eIdx, nonNameSpans) || spanOverlaps(sIdx, eIdx, coveredNameSpans)) continue;

        if (normSens !== 'maximum' && isGrammaticallyExcluded(text, sIdx, eIdx)) continue;

        const isPoly = POLYSEMOUS_WORDS.has(tokLower);
        const inFirst = COMMON_FIRST_NAMES.has(tokLower);
        const inLast = COMMON_LAST_NAMES.has(tokLower);

        const personCtx = hasPersonContext(text, sIdx, eIdx);
        if (normSens === 'low' && !personCtx) continue;

        if (isPoly) {
          if (personCtx || normSens === 'maximum') {
            coveredNameSpans.push([sIdx, eIdx]);
            const lbl = inFirst && !inLast ? 'vorname' : (!inFirst ? 'nachname' : '');
            emitGranularNameParts(matches, tok, sIdx, eIdx, 0.88, 'context', categories, '', -1, -1, lbl, discoveredFirstNames, discoveredLastNames);
          }
        } else if (inLast && !inFirst) {
          coveredNameSpans.push([sIdx, eIdx]);
          emitGranularNameParts(matches, tok, sIdx, eIdx, 0.88, 'gazetteer', categories, '', -1, -1, 'nachname', discoveredFirstNames, discoveredLastNames);
        } else if (inFirst) {
          coveredNameSpans.push([sIdx, eIdx]);
          emitGranularNameParts(matches, tok, sIdx, eIdx, 0.86, 'gazetteer', categories, '', -1, -1, !inLast ? 'vorname' : '', discoveredFirstNames, discoveredLastNames);
        } else if (normSens === 'high' || normSens === 'maximum') {
          if (personCtx || normSens === 'maximum') {
            coveredNameSpans.push([sIdx, eIdx]);
            emitGranularNameParts(matches, tok, sIdx, eIdx, normSens === 'maximum' ? 0.75 : 0.82, 'candidate', categories, '', -1, -1, '', discoveredFirstNames, discoveredLastNames);
          }
        }
      }
    }

    // H2. High & Maximum Sensitivity Extra Rules: Loose Addresses & Reference IDs
    if ((normSens === 'high' || normSens === 'maximum') && (catAddresses || categories.streets)) {
      const looseStreetRe = /\b([A-ZÄÖÜ][a-zäöüß]{2,25}(?:straße|strasse|str\.|weg|platz|allee|ring|gasse|ufer|chaussee|damm|zeile|pfad|kamp|anger|steig|blick|berg|tal|feld|garten|park|markt|tor|wald|eck|hof))\b/g;
      // Case-sensitive on purpose: with /i, English words such as "Monitor", "String" or "Spring" matched.
      while ((m = looseStreetRe.exec(text)) !== null) {
        if (NOT_STREETS.test(m[0])) continue;
        if (!spanOverlaps(m.index, m.index + m[0].length, nonNameSpans) && !spanOverlaps(m.index, m.index + m[0].length, coveredNameSpans)) {
          nonNameSpans.push([m.index, m.index + m[0].length]);
          matches.push({ id: makeEntityId(), text: m[0], category: isGranular ? 'street' : 'address', start: m.index, end: m.index + m[0].length, confidence: 0.88, source: 'sensitivity_high' });
        }
      }
    }

    if (normSens === 'maximum') {
      const refIdRe = /\b([A-Z]{2,6}[-_/][A-Z0-9]{4,14})\b/g;
      while ((m = refIdRe.exec(text)) !== null) {
        if (!spanOverlaps(m.index, m.index + m[0].length, nonNameSpans) && !spanOverlaps(m.index, m.index + m[0].length, coveredNameSpans)) {
          matches.push({ id: makeEntityId(), text: m[0], category: 'custom', start: m.index, end: m.index + m[0].length, confidence: 0.80, source: 'sensitivity_max' });
        }
      }
    }

    // I. Intra-Page & Document-Wide Coreference Propagation
    const discFirstLower = new Set(Array.from(discoveredFirstNames).map((w) => w.toLowerCase()).filter((w) => !STOPWORDS.has(w)));
    const discLastLower = new Set(Array.from(discoveredLastNames).map((w) => w.toLowerCase()).filter((w) => !STOPWORDS.has(w)));

    if (discFirstLower.size > 0 || discLastLower.size > 0) {
      const corefRe = /\b([A-ZÄÖÜ][a-zäöüß]{2,25})\b/g;
      while ((m = corefRe.exec(text)) !== null) {
        const tok = m[1];
        const tokLower = tok.toLowerCase();
        const sIdx = m.index;
        const eIdx = sIdx + tok.length;
        if (spanOverlaps(sIdx, eIdx, nonNameSpans) || spanOverlaps(sIdx, eIdx, coveredNameSpans)) continue;
        if (isGrammaticallyExcluded(text, sIdx, eIdx)) continue;
        if (discLastLower.has(tokLower)) {
          coveredNameSpans.push([sIdx, eIdx]);
          emitGranularNameParts(matches, tok, sIdx, eIdx, 0.90, 'coreference', categories, '', -1, -1, 'nachname');
        } else if (discFirstLower.has(tokLower)) {
          coveredNameSpans.push([sIdx, eIdx]);
          emitGranularNameParts(matches, tok, sIdx, eIdx, 0.90, 'coreference', categories, '', -1, -1, 'vorname');
        }
      }
    }
  }

  if (knownNames) {
    if (!knownNames.first_names) knownNames.first_names = new Set();
    if (!knownNames.last_names) knownNames.last_names = new Set();
    discoveredFirstNames.forEach((v) => knownNames.first_names.add(v));
    discoveredLastNames.forEach((v) => knownNames.last_names.add(v));
  }

  // 9. Custom Keywords
  if (Array.isArray(categories.custom_keywords)) {
    for (const rawKw of categories.custom_keywords) {
      const kw = String(rawKw || '').trim();
      if (!kw) continue;
      try {
        const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const kwRe = new RegExp(`\\b${escaped}\\b`, 'gi');
        while ((m = kwRe.exec(text)) !== null) {
          matches.push({ id: makeEntityId(), text: m[0], category: 'custom', start: m.index, end: m.index + m[0].length, confidence: 1.0, source: 'custom' });
        }
      } catch {
        // ignore regex errors
      }
    }
  }

  // 10. Misread surnames: once "Florian Weber" is known, "Florian" followed by another word
  // on the same line (e.g. the OCR reading "Florian Wcbor") is redacted together with it.
  if (!isGranular && catNames) {
    const lastByFirst = new Map<string, string>();
    for (const fn of matches) {
      if (fn.category !== 'name' || !/^\S+\s+\S+/.test(fn.text.trim())) continue;
      const [first, ...rest] = fn.text.trim().split(/\s+/);
      if (first.length >= 3 && !STOPWORDS.has(first.toLowerCase())) lastByFirst.set(first, rest.join(' ').toLowerCase());
    }
    for (const [first, last] of lastByFirst) {
      const escaped = first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const contRe = new RegExp(`\\b${escaped}[ \\t]{1,3}([A-Za-zÄÖÜäöüß][A-Za-zÄÖÜäöüß.\\-]{2,30})`, 'g');
      while ((m = contRe.exec(text)) !== null) {
        const word = m[1];
        if (word.toLowerCase() === last || STOPWORDS.has(word.toLowerCase())) continue;
        if (/^(und|oder|mit|hat|ist|war|wird|sagt|sagte|kommt|kam|geht|ging|aus|von|vom|bei|zu|zum|zur|an|am|im|in|auf|für|als|wie|and|or|with|has|is|was|from|for|at|to)$/i.test(word)) continue;
        matches.push({ id: makeEntityId(), text: m[0], category: 'name', start: m.index, end: m.index + m[0].length, confidence: 0.8, source: 'known_name' });
      }
    }
  }

  // Filter Whitelist & Deduplicate per page
  const filtered: PiiMatch[] = [];
  const seen = new Set<string>();
  for (const match of matches) {
    if (isWhitelistedText(match.text, exceptions)) continue;
    const key = `${match.category}:${match.text.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      filtered.push(match);
    }
  }

  return filtered;
}

/**
 * Maps raw detected entity matches to page word bounding box rectangles [x0, y0, x1, y1]
 */
export function mapEntitiesToWordRects(rawEntities: PiiMatch[], pageWords: PageWord[], pageIndex = 0): MappedEntity[] {
  const mapped: MappedEntity[] = [];
  if (!Array.isArray(rawEntities) || !Array.isArray(pageWords) || pageWords.length === 0) return mapped;

  for (const ent of rawEntities) {
    const targetText = (ent.text || '').trim();
    if (!targetText) continue;

    const targetTokens = targetText
      .split(/\s+/)
      .map((t) => t.replace(/^[.,;:!?"'()[\]{}<>«»„“”]+|[.,;:!?"'()[\]{}<>«»„“”]+$/g, '').toLowerCase())
      .filter(Boolean);

    if (targetTokens.length === 0) continue;

    const rects: [number, number, number, number][] = [];

    if (targetTokens.length === 1) {
      const needle = targetTokens[0];
      for (const pw of pageWords) {
        const wClean = pw.clean.toLowerCase();
        if (wClean === needle || (needle.length >= 4 && wClean.includes(needle))) {
          rects.push(pw.rect);
        }
      }
    } else {
      const n = targetTokens.length;
      for (let i = 0; i <= pageWords.length - n; i++) {
        let allMatch = true;
        for (let k = 0; k < n; k++) {
          const wClean = pageWords[i + k].clean.toLowerCase();
          if (wClean !== targetTokens[k] && !wClean.includes(targetTokens[k])) {
            allMatch = false;
            break;
          }
        }
        if (allMatch) {
          let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
          for (let k = 0; k < n; k++) {
            const r = pageWords[i + k].rect;
            minX = Math.min(minX, r[0]);
            minY = Math.min(minY, r[1]);
            maxX = Math.max(maxX, r[2]);
            maxY = Math.max(maxY, r[3]);
          }
          rects.push([minX, minY, maxX, maxY]);
        }
      }
    }

    if (rects.length > 0) {
      mapped.push({
        id: ent.id || makeEntityId(),
        text: targetText,
        category: ent.category || 'name',
        confidence: ent.confidence || 0.9,
        source: ent.source || 'rule',
        pageIndex,
        rects,
        enabled: true
      });
    }
  }

  return mapped;
}

export const CATEGORY_LABELS: Record<string, string> = {
  name: 'Name',
  names: 'Name',
  first_name: 'Vorname',
  first_names: 'Vorname',
  last_name: 'Nachname',
  last_names: 'Nachname',
  title: 'Titel / Anrede',
  titles: 'Titel / Anrede',
  address: 'Adresse',
  addresses: 'Adresse',
  street: 'Straße',
  streets: 'Straße',
  house_number: 'Hausnummer',
  house_numbers: 'Hausnummer',
  zip_code: 'PLZ',
  zip_codes: 'PLZ',
  city: 'Stadt / Ort',
  cities: 'Stadt / Ort',
  email: 'E-Mail',
  emails: 'E-Mail',
  phone: 'Telefon',
  phones: 'Telefon',
  iban: 'IBAN',
  ibans: 'IBAN',
  bic: 'BIC / SWIFT',
  bics: 'BIC / SWIFT',
  tax_id: 'Steuer-ID',
  tax_ids: 'Steuer-ID',
  social_security_id: 'Sozialvers.-Nr.',
  social_security_ids: 'Sozialvers.-Nr.',
  id: 'Ausweis / ID',
  ids: 'Ausweis / ID',
  date: 'Datum',
  dates: 'Datum',
  birth_date: 'Geburtsdatum',
  birth_dates: 'Geburtsdatum',
  general_date: 'Datum',
  general_dates: 'Datum',
  org: 'Firma / Org',
  organization: 'Firma / Org',
  organizations: 'Firma / Org',
  custom: 'Kennung / Ref'
};

export function formatCategoryLabel(category: string): string {
  if (!category) return 'Daten';
  const c = category.toLowerCase();
  return CATEGORY_LABELS[c] || CATEGORY_LABELS[category] || category.toUpperCase();
}

export type CategoryFilterGroup = 'all' | 'names' | 'ibans' | 'addresses' | 'emails' | 'numbers';

export function getCategoryGroup(category: string): CategoryFilterGroup {
  const c = (category || '').toLowerCase();
  if (['name', 'names', 'first_name', 'last_name', 'title', 'titles', 'person'].includes(c)) return 'names';
  if (['iban', 'ibans', 'bic', 'bics'].includes(c)) return 'ibans';
  if (['address', 'addresses', 'street', 'streets', 'house_number', 'zip_code', 'city', 'location'].includes(c)) return 'addresses';
  if (['email', 'emails'].includes(c)) return 'emails';
  return 'numbers';
}

if (typeof window !== 'undefined') {
  (window as any).BlackMyDataPII = {
    detectPiiRulesJS: detectPiiRules,
    detectPiiRules,
    isGrammaticallyExcluded,
    hasPersonContext,
    isWhitelistedText,
    emitGranularNameParts,
    mapEntitiesToWordRects,
    isValidIban,
    formatCategoryLabel,
    getCategoryGroup
  };
}
