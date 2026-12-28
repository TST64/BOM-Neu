/**
 * BOM-NEU – Generator für die Google Sheets
 *
 * So geht's:
 *   1. script.google.com > Neues Projekt, diesen Code einfügen.
 *   2. Direkt unter diesem Text in EINSTELLUNGEN Jahr und Domains anpassen.
 *   3. Funktion "bomAnlegen" ausführen und die Berechtigungen bestätigen.
 *   4. Endet der Lauf mit "Noch nicht fertig", "bomAnlegen" erneut starten.
 *      Das Skript macht dort weiter, wo es aufgehört hat.
 *
 * Weitere Funktionen:
 *   bomPruefen         prüft alle Dateien auf fehlerhafte Bezüge und Werte
 *   bomLinks           zeigt die Links zu allen Dateien im Protokoll
 *   bomNeuBeginnen     vergisst die angelegten Dateien (löscht nichts in Drive)
 *
 * Vorhandene Tabellenblätter werden nie überschrieben.
 */

// ───────────────────────── EINSTELLUNGEN ─────────────────────────

var EINSTELLUNGEN = {
  ORDNER: 'BOM-NEU',
  PLANJAHR: 2027,
  // Platzhalter: bitte durch die echten 8 Domains ersetzen.
  DOMAINS: [
    { id: 'D1', name: 'Domain 1' },
    { id: 'D2', name: 'Domain 2' },
    { id: 'D3', name: 'Domain 3' },
    { id: 'D4', name: 'Domain 4' },
    { id: 'D5', name: 'Domain 5' },
    { id: 'D6', name: 'Domain 6' },
    { id: 'D7', name: 'Domain 7' },
    { id: 'D8', name: 'Domain 8' }
  ],
  // Kleines, frei erfundenes Beispiel in Kern und erster Domain.
  BEISPIELDATEN: true,
  // Tabellen mit Mitarbeiternamen. Erst nach Klärung mit Datenschutz
  // und Betriebsrat auf true setzen.
  PERSONENDATEN: false
};

// ───────────────────────── DATENMODELL ─────────────────────────

var MONATE = ['m01', 'm02', 'm03', 'm04', 'm05', 'm06',
              'm07', 'm08', 'm09', 'm10', 'm11', 'm12'];

// Diese Spalten hängen an jeder Tabelle, die über das Tool bearbeitet wird.
var SYSTEM = ['row_version', 'updated_at', 'updated_by', 'deleted'];

var LISTEN = {
  level: ['FA', 'FP', 'LC', 'OFG', 'MA', 'L1'],
  source: ['MAKE', 'EXT_MAKE', 'BUY'],
  funding: ['BASELINE', 'RISK', 'CHANGE_REQUEST'],
  phasing: ['LINEAR', 'MANUELL'],
  priority: ['0', '1', '2', '3'],
  phase_status: ['GEPLANT', 'LAUFEND', 'ERREICHT', 'ENTFALLEN'],
  role: ['ADMIN', 'CONTROLLER', 'VSM', 'FA_OWNER', 'INTEGRATOR', 'TEAMLEITER', 'LESER'],
  scope_type: ['ALLES', 'WBS', 'CPN', 'DOMAIN', 'TEAM'],
  cr_status: ['ENTWURF', 'EINGEREICHT', 'ZUGESAGT', 'ABGELEHNT'],
  scenario_status: ['ENTWURF', 'GETEILT', 'UEBERNOMMEN', 'VERWORFEN']
};

/**
 * Schema je Tabelle:
 *   spalten  Spaltennamen, die erste ist der Schlüssel (ausser ohneSchluessel)
 *   system   true = Systemspalten anhängen
 *   listen   Spalte -> Name der Auswahlliste
 *   datum, zahl, wahr   Spalten mit Datum, Zahl bzw. TRUE/FALSE
 *   bezug    Spalte -> Zieltabelle, wird in bomPruefen kontrolliert
 */
var KERN = {
  CONFIG: { spalten: ['key', 'value', 'beschreibung'] },
  LISTEN: { spalten: ['liste', 'wert'], ohneSchluessel: true },
  DOMAINS: { spalten: ['domain_id', 'name', 'spreadsheet_id', 'active'], wahr: ['active'] },
  LOCATIONS: { spalten: ['location_id', 'name', 'country'] },
  SKILLS: { spalten: ['skill_id', 'name'] },
  TEAMS: {
    spalten: ['team_id', 'name', 'domain_id', 'skill_id', 'location_id', 'source', 'lead_email', 'active'],
    listen: { source: 'source' }, wahr: ['active'],
    bezug: { domain_id: 'DOMAINS', skill_id: 'SKILLS', location_id: 'LOCATIONS' }
  },
  // team_id leer = Satz gilt für Standort + Beschaffungsart.
  RATES: {
    spalten: ['rate_id', 'year', 'source', 'location_id', 'team_id', 'rate_eur'],
    listen: { source: 'source' }, zahl: ['year', 'rate_eur'],
    bezug: { location_id: 'LOCATIONS', team_id: 'TEAMS' }
  },
  // Gemittelter Satz, mit dem der VSM Euro in Stunden umrechnet.
  DOMAIN_RATES: {
    spalten: ['domain_rate_id', 'domain_id', 'year', 'rate_eur'],
    zahl: ['year', 'rate_eur'], bezug: { domain_id: 'DOMAINS' }
  },
  EFFECTIVITY: {
    spalten: ['effectivity_id', 'location_id', 'year', 'hours_per_fte'],
    zahl: ['year', 'hours_per_fte'], bezug: { location_id: 'LOCATIONS' }
  },
  CPN: { spalten: ['cpn', 'title', 'active'], wahr: ['active'] },
  OFG_CPN: {
    spalten: ['ofg_cpn_id', 'ofg_id', 'cpn'],
    bezug: { ofg_id: 'WBS', cpn: 'CPN' }
  },
  WBS: {
    spalten: ['node_id', 'parent_id', 'level', 'name', 'year', 'domain_id',
              'start_date', 'end_date', 'budget_eur', 'description'],
    system: true, listen: { level: 'level' },
    datum: ['start_date', 'end_date'], zahl: ['year', 'budget_eur'],
    bezug: { parent_id: 'WBS', domain_id: 'DOMAINS' }
  },
  CATALOG: {
    spalten: ['item_id', 'supplier', 'name', 'hours_unit', 'price_unit', 'contract_ref', 'active'],
    zahl: ['hours_unit', 'price_unit'], wahr: ['active']
  },
  USERS: { spalten: ['email', 'name', 'active'], wahr: ['active'] },
  SCOPES: {
    spalten: ['scope_id', 'email', 'role', 'scope_type', 'scope_ref',
              'valid_from', 'valid_to', 'deputy_for'],
    system: true, listen: { role: 'role', scope_type: 'scope_type' },
    datum: ['valid_from', 'valid_to'], bezug: { email: 'USERS' }
  },
  SCENARIOS: {
    spalten: ['scenario_id', 'name', 'owner_email', 'basis_date', 'status'],
    system: true, listen: { status: 'scenario_status' }, datum: ['basis_date']
  },
  SCENARIO_DELTAS: {
    spalten: ['delta_id', 'scenario_id', 'object_type', 'object_id', 'field', 'value'],
    system: true, bezug: { scenario_id: 'SCENARIOS' }
  },
  AGG: {
    spalten: ['agg_id', 'year', 'domain_id', 'l1_id', 'cpn', 'skill_id', 'source', 'funding',
              'authorized', 'tbr', 'priority'].concat(MONATE, ['hours', 'fte', 'eur', 'as_of'])
  }
};

var PLAN = {
  DELIVERABLES: {
    spalten: ['deliverable_id', 'l1_id', 'name', 'short_text', 'long_text', 'owner_email'],
    system: true, bezug: { l1_id: 'WBS' }
  },
  PHASES: {
    spalten: ['phase_id', 'deliverable_id', 'name', 'cpn', 'start_ms', 'start_date',
              'end_ms', 'end_date', 'baseline_end_date', 'description', 'acceptance', 'status'],
    system: true, listen: { status: 'phase_status' },
    datum: ['start_date', 'end_date', 'baseline_end_date'],
    bezug: { deliverable_id: 'DELIVERABLES', cpn: 'CPN' }
  },
  // cpn_override leer = CPN der Phase gilt.
  ACTIVITIES: {
    spalten: ['activity_id', 'phase_id', 'name', 'cpn_override', 'priority'],
    system: true, listen: { priority: 'priority' },
    bezug: { phase_id: 'PHASES', cpn_override: 'CPN' }
  },
  TASKS: {
    spalten: ['task_id', 'activity_id', 'team_id', 'source', 'description', 'funding',
              'authorized', 'authorized_by', 'authorized_at', 'tbr', 'hours_total', 'phasing']
              .concat(MONATE, ['note']),
    system: true,
    listen: { source: 'source', funding: 'funding', phasing: 'phasing' },
    zahl: ['hours_total'].concat(MONATE), wahr: ['authorized', 'tbr'],
    bezug: { activity_id: 'ACTIVITIES', team_id: 'TEAMS' }
  },
  BUY_LINES: {
    spalten: ['line_id', 'task_id', 'item_id', 'qty', 'hours_unit', 'price_unit'],
    system: true, zahl: ['qty', 'hours_unit', 'price_unit'],
    bezug: { task_id: 'TASKS', item_id: 'CATALOG' }
  },
  CHANGE_REQUESTS: {
    spalten: ['cr_id', 'task_id', 'reason', 'status', 'requested_by',
              'requested_at', 'decided_by', 'decided_at', 'decision_note'],
    system: true, listen: { status: 'cr_status' }, bezug: { task_id: 'TASKS' }
  },
  CHANGELOG: {
    spalten: ['ts', 'email', 'table', 'row_id', 'field', 'old_value', 'new_value', 'batch_id'],
    ohneSchluessel: true
  }
};

var PERSONEN = {
  EMPLOYEES: {
    spalten: ['employee_id', 'team_id', 'name', 'fte_share', 'valid_from', 'valid_to'],
    system: true, zahl: ['fte_share'], datum: ['valid_from', 'valid_to'],
    bezug: { team_id: 'TEAMS' }
  },
  ASSIGNMENTS: {
    spalten: ['assignment_id', 'employee_id', 'task_id'].concat(MONATE),
    system: true, zahl: MONATE,
    bezug: { employee_id: 'EMPLOYEES', task_id: 'TASKS' }
  }
};

var CPN_FORMAT = /^\d{2}-\d{6}\/\d+\.\d+$/;
var MAX_LAUFZEIT_MS = 4.5 * 60 * 1000; // Google bricht nach 6 Minuten ab
var VORRAT_ZEILEN = 500;

// ───────────────────────── ANLEGEN ─────────────────────────

function bomAnlegen() {
  var start = Date.now();
  var props = PropertiesService.getScriptProperties();
  var ordner = holeOrdner_(props);

  var kern = holeDatei_(props, 'KERN', 'BOM_KERN', ordner);
  if (!baueDatei_(kern, KERN, start)) return nochNichtFertig_();
  fuelleKern_(kern);

  var schema = planSchema_();
  var ids = {};
  for (var i = 0; i < EINSTELLUNGEN.DOMAINS.length; i++) {
    if (Date.now() - start > MAX_LAUFZEIT_MS) return nochNichtFertig_();
    var d = EINSTELLUNGEN.DOMAINS[i];
    var datei = holeDatei_(props, 'PLAN_' + d.id, 'BOM_PLAN_' + d.id, ordner);
    if (!baueDatei_(datei, schema, start)) return nochNichtFertig_();
    ids[d.id] = datei.getId();
    if (i === 0 && EINSTELLUNGEN.BEISPIELDATEN) fuelleBeispielPlan_(datei);
  }
  trageDateiIdsEin_(kern, ids);
  SpreadsheetApp.flush();

  console.log('Fertig: 1 Kerndatei und ' + EINSTELLUNGEN.DOMAINS.length + ' Planungsdateien.');
  bomLinks();
}

function nochNichtFertig_() {
  SpreadsheetApp.flush();
  console.log('Noch nicht fertig: Bitte "bomAnlegen" erneut starten. ' +
              'Das Skript macht dort weiter, wo es aufgehört hat.');
}

function planSchema_() {
  var s = {};
  Object.keys(PLAN).forEach(function (k) { s[k] = PLAN[k]; });
  if (EINSTELLUNGEN.PERSONENDATEN) {
    Object.keys(PERSONEN).forEach(function (k) { s[k] = PERSONEN[k]; });
  }
  return s;
}

function holeOrdner_(props) {
  var id = props.getProperty('ORDNER');
  if (id) return DriveApp.getFolderById(id);
  var o = DriveApp.createFolder(EINSTELLUNGEN.ORDNER);
  props.setProperty('ORDNER', o.getId());
  return o;
}

function holeDatei_(props, key, name, ordner) {
  var id = props.getProperty(key);
  if (id) return SpreadsheetApp.openById(id);
  var ss = SpreadsheetApp.create(name);
  props.setProperty(key, ss.getId());
  DriveApp.getFileById(ss.getId()).moveTo(ordner);
  return ss;
}

/** Legt fehlende Blätter an. Gibt false zurück, wenn die Zeit knapp wird. */
function baueDatei_(ss, schema, start) {
  var namen = Object.keys(schema);
  for (var i = 0; i < namen.length; i++) {
    if (Date.now() - start > MAX_LAUFZEIT_MS) return false;
    if (!ss.getSheetByName(namen[i])) baueBlatt_(ss, namen[i], schema[namen[i]]);
  }
  // Das leere Standardblatt ("Tabellenblatt1", "Sheet1") entfernen.
  ss.getSheets().forEach(function (sh) {
    if (!schema[sh.getName()] && sh.getLastRow() === 0 && ss.getSheets().length > 1) {
      ss.deleteSheet(sh);
    }
  });
  return true;
}

function kopf_(def) {
  return def.system ? def.spalten.concat(SYSTEM) : def.spalten.slice();
}

function baueBlatt_(ss, name, def) {
  var kopf = kopf_(def);
  // Erst unter Arbeitsnamen bauen: Bricht der Lauf ab, entsteht das Blatt neu.
  var tmpName = '_tmp_' + name;
  var alt = ss.getSheetByName(tmpName);
  if (alt) ss.deleteSheet(alt);
  var sh = ss.insertSheet(tmpName);

  passeGroesseAn_(sh, VORRAT_ZEILEN + 1, kopf.length);
  // Alles als Text, damit IDs wie "04-001234/1.4" nicht zu Datumswerten werden.
  sh.getRange(1, 1, VORRAT_ZEILEN + 1, kopf.length).setNumberFormat('@');
  sh.getRange(1, 1, 1, kopf.length).setValues([kopf])
    .setFontWeight('bold').setBackground('#1f3a5f').setFontColor('#ffffff');
  sh.setFrozenRows(1);

  var spalte = function (feld) {
    return sh.getRange(2, kopf.indexOf(feld) + 1, VORRAT_ZEILEN, 1);
  };
  var pruefung = function () { return SpreadsheetApp.newDataValidation(); };
  Object.keys(def.listen || {}).forEach(function (feld) {
    spalte(feld).setDataValidation(
      pruefung().requireValueInList(LISTEN[def.listen[feld]], true).setAllowInvalid(false).build());
  });
  (def.datum || []).forEach(function (feld) {
    spalte(feld).setNumberFormat('yyyy-mm-dd')
      .setDataValidation(pruefung().requireDate().setAllowInvalid(false).build());
  });
  (def.zahl || []).forEach(function (feld) {
    spalte(feld).setNumberFormat(feld === 'year' ? '0' : '#,##0.0#')
      .setDataValidation(pruefung().requireNumberGreaterThanOrEqualTo(0).setAllowInvalid(false).build());
  });
  var wahr = (def.wahr || []).concat(def.system ? ['deleted'] : []);
  // Keine Kontrollkästchen: Leere Zeilen würden sonst als gefüllt zählen.
  wahr.forEach(function (feld) { spalte(feld).setNumberFormat('General'); });
  if (def.system) spalte('row_version').setNumberFormat('0');

  // Warnung bei Handänderungen: Geschrieben wird später nur über das Tool.
  sh.protect().setDescription('BOM: Änderungen bitte über das Tool').setWarningOnly(true);
  sh.setName(name);
}

function passeGroesseAn_(sh, zeilen, spalten) {
  var r = sh.getMaxRows(), c = sh.getMaxColumns();
  if (r > zeilen) sh.deleteRows(zeilen + 1, r - zeilen);
  if (r < zeilen) sh.insertRowsAfter(r, zeilen - r);
  if (c > spalten) sh.deleteColumns(spalten + 1, c - spalten);
  if (c < spalten) sh.insertColumnsAfter(c, spalten - c);
}

// ───────────────────────── INHALTE ─────────────────────────

/** Schreibt Objekte in ein Blatt, aber nur, wenn es noch leer ist. */
function schreibeWennLeer_(ss, name, def, objekte) {
  var sh = ss.getSheetByName(name);
  if (sh.getLastRow() > 1 || !objekte.length) return;
  var kopf = kopf_(def);
  var jetzt = new Date().toISOString();
  var werte = objekte.map(function (o) {
    return kopf.map(function (feld) {
      if (o[feld] !== undefined) return o[feld];
      if (def.system && feld === 'row_version') return 1;
      if (def.system && feld === 'updated_at') return jetzt;
      if (def.system && feld === 'updated_by') return 'setup';
      if (def.system && feld === 'deleted') return false;
      return '';
    });
  });
  sh.getRange(2, 1, werte.length, kopf.length).setValues(werte);
}

function fuelleKern_(ss) {
  var j = EINSTELLUNGEN.PLANJAHR;
  var s = function (name, objekte) { schreibeWennLeer_(ss, name, KERN[name], objekte); };

  s('CONFIG', [
    { key: 'schema_version', value: '1', beschreibung: 'Version des Datenmodells' },
    { key: 'plan_year', value: String(j), beschreibung: 'Aktives Planjahr' }
  ]);
  var listen = [];
  Object.keys(LISTEN).forEach(function (l) {
    LISTEN[l].forEach(function (w) { listen.push({ liste: l, wert: w }); });
  });
  s('LISTEN', listen);
  s('DOMAINS', EINSTELLUNGEN.DOMAINS.map(function (d) {
    return { domain_id: d.id, name: d.name, active: true };
  }));

  var ich = Session.getEffectiveUser().getEmail();
  s('USERS', [{ email: ich, name: 'Administrator', active: true }]);
  s('SCOPES', [{ scope_id: 'SC-1', email: ich, role: 'ADMIN', scope_type: 'ALLES' }]);

  if (EINSTELLUNGEN.BEISPIELDATEN) fuelleBeispielKern_(s, j);
}

/** Alle Namen, Sätze und Budgets sind frei erfunden. */
function fuelleBeispielKern_(s, j) {
  var d1 = EINSTELLUNGEN.DOMAINS[0].id;
  s('LOCATIONS', [
    { location_id: 'LOC-A', name: 'Standort A (Beispiel)', country: 'DE' },
    { location_id: 'LOC-B', name: 'Standort B (Beispiel)', country: 'ES' }
  ]);
  s('SKILLS', ['PMNT', 'STRESS', 'DESIGN', 'INTEGRATION'].map(function (k) {
    return { skill_id: k, name: k };
  }));
  s('TEAMS', [
    { team_id: '1AWMD2', name: 'Design Movables Wing', domain_id: d1, skill_id: 'DESIGN', location_id: 'LOC-A', source: 'MAKE', active: true },
    { team_id: '1AWMS1', name: 'Stress Movables Wing (Beispiel)', domain_id: d1, skill_id: 'STRESS', location_id: 'LOC-B', source: 'MAKE', active: true },
    { team_id: 'EXT-01', name: 'Subsidiary Design (Beispiel)', domain_id: d1, skill_id: 'DESIGN', location_id: 'LOC-B', source: 'EXT_MAKE', active: true },
    { team_id: 'BUY-01', name: 'Subkontraktor Stress (Beispiel)', domain_id: d1, skill_id: 'STRESS', location_id: 'LOC-B', source: 'BUY', active: true }
  ]);
  s('RATES', [
    { rate_id: 'R-1', year: j, source: 'MAKE', location_id: 'LOC-A', rate_eur: 100 },
    { rate_id: 'R-2', year: j, source: 'MAKE', location_id: 'LOC-B', rate_eur: 80 },
    { rate_id: 'R-3', year: j, source: 'EXT_MAKE', location_id: 'LOC-B', rate_eur: 60 },
    { rate_id: 'R-4', year: j, source: 'BUY', location_id: 'LOC-B', rate_eur: 70 }
  ]);
  s('DOMAIN_RATES', [{ domain_rate_id: 'DR-1', domain_id: d1, year: j, rate_eur: 90 }]);
  s('EFFECTIVITY', [
    { effectivity_id: 'E-1', location_id: 'LOC-A', year: j, hours_per_fte: 1500 },
    { effectivity_id: 'E-2', location_id: 'LOC-B', year: j, hours_per_fte: 1600 }
  ]);
  s('CPN', [
    { cpn: '04-001234/1.4', title: 'Beispielprojekt, M0 bis M5', active: true },
    { cpn: '04-001234/2.1', title: 'Beispielprojekt, M5 bis M12', active: true }
  ]);
  s('WBS', [
    { node_id: 'FA-1', level: 'FA', name: 'Financial Activity (Beispiel)' },
    { node_id: 'FP-1', parent_id: 'FA-1', level: 'FP', name: 'Financial Product (Beispiel)' },
    { node_id: 'LC-1', parent_id: 'FP-1', level: 'LC', name: 'Lifecycle Stage (Beispiel)' },
    { node_id: 'OFG-1', parent_id: 'LC-1', level: 'OFG', name: 'OFG (Beispiel)', year: j },
    { node_id: 'MA-1', parent_id: 'OFG-1', level: 'MA', name: 'Macro-Activity (Beispiel)', year: j, budget_eur: 1200000 },
    { node_id: 'L1-1', parent_id: 'MA-1', level: 'L1', name: 'Activity Level 1 (Beispiel)', year: j, domain_id: d1,
      start_date: datum_(j, 1, 1), end_date: datum_(j, 12, 31), budget_eur: 150000 }
  ]);
  s('OFG_CPN', [
    { ofg_cpn_id: 'OC-1', ofg_id: 'OFG-1', cpn: '04-001234/1.4' },
    { ofg_cpn_id: 'OC-2', ofg_id: 'OFG-1', cpn: '04-001234/2.1' }
  ]);
  s('CATALOG', [
    { item_id: 'ITEM-01', supplier: 'Lieferant X', name: 'Festigkeitsnachweis klein', hours_unit: 40, price_unit: 2800, active: true },
    { item_id: 'ITEM-03', supplier: 'Lieferant X', name: 'Zeichnungssatz Standard', hours_unit: 25, price_unit: 1750, active: true }
  ]);
}

function fuelleBeispielPlan_(ss) {
  var j = EINSTELLUNGEN.PLANJAHR;
  var s = function (name, objekte) { schreibeWennLeer_(ss, name, PLAN[name], objekte); };
  var p1 = [datum_(j, 3, 31), datum_(j, 6, 30)];
  var p2 = [datum_(j, 6, 30), datum_(j, 12, 31)];

  s('DELIVERABLES', [{ deliverable_id: 'DEL-1', l1_id: 'L1-1', name: 'Modifikation Klappe (Beispiel)',
    short_text: 'Konstruktion und Nachweis einer Modifikation' }]);
  s('PHASES', [
    { phase_id: 'PH-1', deliverable_id: 'DEL-1', name: 'M0 bis M5', cpn: '04-001234/1.4', start_ms: 'M0', start_date: p1[0],
      end_ms: 'M5', end_date: p1[1], baseline_end_date: p1[1], description: 'Konzept', acceptance: 'Konzept freigegeben', status: 'GEPLANT' },
    { phase_id: 'PH-2', deliverable_id: 'DEL-1', name: 'M5 bis M12', cpn: '04-001234/2.1', start_ms: 'M5', start_date: p2[0],
      end_ms: 'M12', end_date: p2[1], baseline_end_date: p2[1], description: 'Detailkonstruktion', acceptance: 'Zeichnungen freigegeben', status: 'GEPLANT' }
  ]);
  s('ACTIVITIES', [
    { activity_id: 'AC-1', phase_id: 'PH-1', name: 'Konzept erstellen', priority: '0' },
    { activity_id: 'AC-2', phase_id: 'PH-2', name: 'Details konstruieren', priority: '1' }
  ]);

  var task = function (id, ac, team, source, funding, auth, tbr, std, phase, text) {
    var t = { task_id: id, activity_id: ac, team_id: team, source: source, description: text, funding: funding,
              authorized: auth, tbr: tbr, hours_total: std, phasing: 'LINEAR' };
    verteileLinear(std, phase[0], phase[1], j).forEach(function (h, i) { t[MONATE[i]] = h; });
    return t;
  };
  s('TASKS', [
    task('TA-1', 'AC-1', '1AWMD2', 'MAKE', 'BASELINE', true, true, 100, p1, 'Konzeptentwurf'),
    task('TA-2', 'AC-1', '1AWMS1', 'MAKE', 'RISK', true, true, 60, p1, 'Vorauslegung'),
    task('TA-3', 'AC-1', '1AWMD2', 'MAKE', 'CHANGE_REQUEST', false, true, 100, p1, 'Mehraufwand Konzept'),
    task('TA-4', 'AC-2', 'EXT-01', 'EXT_MAKE', 'BASELINE', true, true, 300, p2, 'Zeichnungen'),
    task('TA-5', 'AC-2', 'BUY-01', 'BUY', 'BASELINE', false, false, 200, p2, 'Festigkeitsnachweise')
  ]);
  s('BUY_LINES', [{ line_id: 'BL-1', task_id: 'TA-5', item_id: 'ITEM-01', qty: 5, hours_unit: 40, price_unit: 2800 }]);
  s('CHANGE_REQUESTS', [{ cr_id: 'CR-1', task_id: 'TA-3', reason: 'Zusätzliche Variante gefordert', status: 'EINGEREICHT' }]);
}

function trageDateiIdsEin_(kern, ids) {
  var sh = kern.getSheetByName('DOMAINS');
  var n = sh.getLastRow() - 1;
  if (n < 1) return;
  var bereich = sh.getRange(2, 1, n, 3);
  var werte = bereich.getValues().map(function (z) {
    return [z[0], z[1], ids[z[0]] || z[2]];
  });
  bereich.setValues(werte);
}

// ───────────────────────── RECHENREGELN ─────────────────────────

function datum_(j, m, t) { return new Date(j, m - 1, t, 12); }

/**
 * Verteilt Stunden linear auf die 12 Monate eines Jahres.
 *  - Start am Monatsletzten: Arbeit beginnt im Folgemonat.
 *  - Angebrochene Monate zählen anteilig nach Kalendertagen.
 *  - Ohne Start gilt der 1.1., ohne Ende der 31.12.
 *  - Auf 0,1 h gerundet, der Rest liegt im letzten Monat.
 */
function verteileLinear(stunden, start, ende, jahr) {
  var leer = MONATE.map(function () { return 0; });
  var von = start ? tag_(start) : Date.UTC(jahr, 0, 1);
  var bis = ende ? tag_(ende) : Date.UTC(jahr, 11, 31);
  if (bis < von) throw new Error('Das Ende liegt vor dem Start.');
  var s = new Date(von);
  var folgetag = von + 864e5;
  // Nur verschieben, wenn die Phase danach noch Zeit hat.
  if (new Date(folgetag).getUTCMonth() !== s.getUTCMonth() && folgetag <= bis) von = folgetag;
  von = Math.max(von, Date.UTC(jahr, 0, 1));
  bis = Math.min(bis, Date.UTC(jahr, 11, 31));
  if (bis < von) return leer;

  var gewichte = leer.map(function (_, m) {
    var a = Date.UTC(jahr, m, 1), e = Date.UTC(jahr, m + 1, 0);
    var tage = (Math.min(e, bis) - Math.max(a, von)) / 864e5 + 1;
    return Math.max(0, tage) / new Date(e).getUTCDate();
  });
  var summe = gewichte.reduce(function (x, y) { return x + y; }, 0);
  var letzter = -1;
  gewichte.forEach(function (g, i) { if (g > 0) letzter = i; });
  var verteilt = 0;
  return gewichte.map(function (g, i) {
    if (g === 0) return 0;
    if (i === letzter) return runde_(stunden - verteilt);
    var h = Math.floor(stunden * g / summe * 10 + 1e-9) / 10;
    verteilt = runde_(verteilt + h);
    return h;
  });
}

function tag_(d) { return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); }
function runde_(x) { return Math.round(x * 100) / 100; }

// ───────────────────────── PRÜFEN ─────────────────────────

/** Prüft Schlüssel, Bezüge, Ebenen, CPN-Format, Zeiträume und Monatssummen. */
function bomPruefen() {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('KERN')) throw new Error('Bitte zuerst "bomAnlegen" ausführen.');
  var fehler = [];
  var kern = leseDatei_(SpreadsheetApp.openById(props.getProperty('KERN')), KERN);
  pruefeTabellen_('BOM_KERN', KERN, kern, kern, fehler);
  pruefeWbs_(kern.WBS, fehler);
  kern.CPN.forEach(function (z) {
    if (!CPN_FORMAT.test(z.cpn)) fehler.push('BOM_KERN / CPN: "' + z.cpn + '" hat nicht das Format 04-001234/1.4');
  });

  var schema = planSchema_();
  EINSTELLUNGEN.DOMAINS.forEach(function (d) {
    var id = props.getProperty('PLAN_' + d.id);
    var datei = 'BOM_PLAN_' + d.id;
    if (!id) { fehler.push(datei + ': Datei fehlt'); return; }
    var plan = leseDatei_(SpreadsheetApp.openById(id), schema);
    var alle = {};
    Object.keys(kern).forEach(function (k) { alle[k] = kern[k]; });
    Object.keys(plan).forEach(function (k) { alle[k] = plan[k]; });
    pruefeTabellen_(datei, schema, plan, alle, fehler);
    pruefePlan_(datei, d.id, plan, kern, fehler);
  });

  if (!fehler.length) console.log('Keine Fehler gefunden.');
  else console.log(fehler.length + ' Fehler gefunden:\n' + fehler.join('\n'));
  return fehler;
}

function leseDatei_(ss, schema) {
  var daten = {};
  Object.keys(schema).forEach(function (name) {
    var sh = ss.getSheetByName(name);
    if (!sh) throw new Error('Blatt fehlt: ' + name + '. Bitte "bomAnlegen" ausführen.');
    var werte = sh.getDataRange().getValues();
    var kopf = werte[0];
    var fehlend = kopf_(schema[name]).filter(function (f) { return kopf.indexOf(f) < 0; });
    if (fehlend.length) throw new Error('Spalten fehlen in ' + name + ': ' + fehlend.join(', '));
    daten[name] = [];
    for (var i = 1; i < werte.length; i++) {
      if (werte[i].join('') === '') continue;
      var o = { _zeile: i + 1 };
      kopf.forEach(function (f, s) { o[f] = werte[i][s]; });
      if (!istWahr_(o.deleted)) daten[name].push(o);
    }
  });
  return daten;
}

function istWahr_(w) { return w === true || String(w).toUpperCase() === 'TRUE'; }

function pruefeTabellen_(datei, schema, eigene, alle, fehler) {
  var index = {};
  var schluessel = function (tab) {
    if (!index[tab]) {
      index[tab] = {};
      var def = KERN[tab] || PLAN[tab] || PERSONEN[tab];
      alle[tab].forEach(function (z) { index[tab][z[def.spalten[0]]] = true; });
    }
    return index[tab];
  };
  Object.keys(schema).forEach(function (tab) {
    var def = schema[tab], gesehen = {};
    if (def.ohneSchluessel) return;
    eigene[tab].forEach(function (z) {
      var ort = datei + ' / ' + tab + ' Zeile ' + z._zeile + ': ';
      var id = z[def.spalten[0]];
      if (id === '') fehler.push(ort + def.spalten[0] + ' fehlt');
      else if (gesehen[id]) fehler.push(ort + 'ID "' + id + '" ist doppelt');
      gesehen[id] = true;
      (def.wahr || []).forEach(function (feld) {
        if (['TRUE', 'FALSE', ''].indexOf(String(z[feld]).toUpperCase()) < 0) {
          fehler.push(ort + feld + ' muss TRUE oder FALSE sein');
        }
      });
      Object.keys(def.bezug || {}).forEach(function (feld) {
        if (z[feld] !== '' && !schluessel(def.bezug[feld])[z[feld]]) {
          fehler.push(ort + feld + ' "' + z[feld] + '" gibt es in ' + def.bezug[feld] + ' nicht');
        }
      });
    });
  });
}

function pruefeWbs_(wbs, fehler) {
  var ebene = {};
  wbs.forEach(function (z) { ebene[z.node_id] = z.level; });
  wbs.forEach(function (z) {
    var ort = 'BOM_KERN / WBS Zeile ' + z._zeile + ': ';
    var stufe = LISTEN.level.indexOf(z.level);
    if (stufe < 0) { fehler.push(ort + 'unbekannte Ebene "' + z.level + '"'); return; }
    if (stufe === 0 && z.parent_id !== '') fehler.push(ort + 'eine Financial Activity hat keinen Vater');
    if (stufe > 0 && ebene[z.parent_id] !== LISTEN.level[stufe - 1]) {
      fehler.push(ort + 'der Vater von ' + z.level + ' muss ' + LISTEN.level[stufe - 1] + ' sein');
    }
    if (stufe >= 3 && !z.year) fehler.push(ort + 'ab OFG ist das Jahr Pflicht');
    if (z.level === 'L1' && !z.domain_id) fehler.push(ort + 'Activity Level 1 braucht eine Domain');
  });
}

function pruefePlan_(datei, domainId, plan, kern, fehler) {
  var l1 = {};
  kern.WBS.forEach(function (z) { if (z.level === 'L1') l1[z.node_id] = z.domain_id; });
  plan.DELIVERABLES.forEach(function (z) {
    if (l1[z.l1_id] !== domainId) {
      fehler.push(datei + ' / DELIVERABLES Zeile ' + z._zeile + ': l1_id gehört nicht zu Domain ' + domainId);
    }
  });
  plan.PHASES.forEach(function (z) {
    if (z.start_date && z.end_date && z.end_date < z.start_date) {
      fehler.push(datei + ' / PHASES Zeile ' + z._zeile + ': Ende liegt vor dem Start');
    }
  });
  plan.TASKS.forEach(function (z) {
    var ort = datei + ' / TASKS Zeile ' + z._zeile + ': ';
    var summe = MONATE.reduce(function (x, m) { return x + Number(z[m] || 0); }, 0);
    if (Math.abs(summe - Number(z.hours_total || 0)) > 0.05) {
      fehler.push(ort + 'Monatssumme ' + runde_(summe) + ' passt nicht zu ' + z.hours_total + ' Stunden');
    }
    if (z.team_id === '') fehler.push(ort + 'Team fehlt');
  });
}

// ───────────────────────── HILFEN ─────────────────────────

function bomLinks() {
  var props = PropertiesService.getScriptProperties();
  var zeilen = ['KERN'].concat(EINSTELLUNGEN.DOMAINS.map(function (d) { return 'PLAN_' + d.id; }))
    .map(function (k) {
      var id = props.getProperty(k);
      return 'BOM_' + k + ': ' + (id ? 'https://docs.google.com/spreadsheets/d/' + id + '/edit' : 'noch nicht angelegt');
    });
  console.log(zeilen.join('\n'));
}

function bomNeuBeginnen() {
  PropertiesService.getScriptProperties().deleteAllProperties();
  console.log('Zurückgesetzt. "bomAnlegen" erzeugt jetzt einen neuen Ordner. ' +
              'Die bisherigen Dateien liegen unverändert in Drive.');
}
