/**
 * BOM-NEU – Server-Teil der Web-App
 *
 * Alles Schreiben läuft durch apiSpeichern: Rechte prüfen, Werte prüfen,
 * Zeilenversion vergleichen, schreiben, protokollieren.
 */

var BOM_TABELLEN = {
  DELIVERABLES: { id: 'deliverable_id', vater: 'l1_id',
    felder: { l1_id: 'text', name: 'text' } },
  PHASES: { id: 'phase_id', vater: 'deliverable_id', vaterTab: 'DELIVERABLES',
    felder: { deliverable_id: 'text', name: 'text', cpn: 'text', start_ms: 'text', start_date: 'datum',
              end_ms: 'text', end_date: 'datum', baseline_end_date: 'datum', status: 'text' } },
  ACTIVITIES: { id: 'activity_id', vater: 'phase_id', vaterTab: 'PHASES',
    felder: { phase_id: 'text', name: 'text', priority: 'text' } },
  TASKS: { id: 'task_id', vater: 'activity_id', vaterTab: 'ACTIVITIES',
    felder: { activity_id: 'text', team_id: 'text', source: 'text', description: 'text', funding: 'text',
              authorized: 'wahr', tbr: 'wahr', hours_total: 'zahl', phasing: 'text',
              m01: 'zahl', m02: 'zahl', m03: 'zahl', m04: 'zahl', m05: 'zahl', m06: 'zahl',
              m07: 'zahl', m08: 'zahl', m09: 'zahl', m10: 'zahl', m11: 'zahl', m12: 'zahl' } }
};
var BOM_REIHENFOLGE = ['DELIVERABLES', 'PHASES', 'ACTIVITIES', 'TASKS'];
var BOM_WERTE = {
  source: ['MAKE', 'EXT_MAKE', 'BUY'],
  funding: ['BASELINE', 'RISK', 'CHANGE_REQUEST'],
  phasing: ['LINEAR', 'MANUELL'],
  priority: ['', '0', '1', '2', '3'],
  status: ['', 'GEPLANT', 'LAUFEND', 'ERREICHT', 'ENTFALLEN']
};
var BOM_CPN = /^\d{2}-\d{6}\/\d+\.\d+$/;

// ───────────────────────── SEITE ─────────────────────────

function doGet() {
  if (!kernId_()) {
    return HtmlService.createHtmlOutput('<p style="font:18px sans-serif;margin:40px">Die Datei BOM_KERN ist nicht bekannt. ' +
      'Bitte im Setup <b>bomAnlegen</b> ausführen oder die ID in <b>Konfig</b> eintragen.</p>').setTitle('BOM-NEU');
  }
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('BOM-NEU')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** Im Editor ausführen: prüft die Verbindung zu allen Dateien. */
function verbindungTesten() {
  var d = JSON.parse(apiLaden(''));
  console.log('Verbunden mit BOM_KERN. Angemeldet als ' + (d.nutzer || 'unbekannt') +
    (d.rechte.alles ? ' (darf alles bearbeiten)' : '') + '.\nDomain ' + d.domain + ': ' +
    d.plan.TASKS.length + ' Tasks, ' + d.wbs.length + ' WBS-Knoten, ' + d.teams.length + ' Teams.');
}

// ───────────────────────── LADEN ─────────────────────────

/** Referenzdaten und Planung einer Domain. Ohne domainId: erste verfügbare Domain. */
function apiLaden(domainId) {
  var ss = kernDatei_();
  var kern = {};
  ['CONFIG', 'DOMAINS', 'LOCATIONS', 'TEAMS', 'RATES', 'EFFECTIVITY', 'CPN', 'OFG_CPN', 'WBS'].forEach(function (t) {
    kern[t] = lese_(ss, t);
  });
  var domains = kern.DOMAINS.filter(function (d) { return wahr_(d.active) && d.spreadsheet_id; });
  if (!domains.length) throw new Error('Im Blatt DOMAINS ist keine aktive Domain mit Datei-ID eingetragen.');
  var email = Session.getActiveUser().getEmail();
  var ansicht = ansicht_(ss, email);
  // Ohne Vorgabe dort weitermachen, wo die Person zuletzt war.
  var domain = finde_(domains, 'domain_id', domainId) || finde_(domains, 'domain_id', letzteDomain_(ansicht)) || domains[0];
  var jahr = Number((finde_(kern.CONFIG, 'key', 'plan_year') || {}).value) || new Date().getFullYear();

  var eff = {};
  kern.EFFECTIVITY.forEach(function (z) { if (Number(z.year) === jahr) eff[z.location_id] = Number(z.hours_per_fte); });
  var satz = function (team) {
    var s = kern.RATES.filter(function (r) { return Number(r.year) === jahr; });
    var r = finde_(s, 'team_id', team.team_id) || s.filter(function (x) {
      return !x.team_id && x.location_id === team.location_id && x.source === team.source;
    })[0];
    return r ? Number(r.rate_eur) : 0;
  };
  var aktiv = {};
  kern.CPN.forEach(function (z) { if (wahr_(z.active)) aktiv[z.cpn] = true; });
  var ofgCpn = {};
  kern.OFG_CPN.forEach(function (z) {
    if (aktiv[z.cpn]) (ofgCpn[z.ofg_id] = ofgCpn[z.ofg_id] || []).push(z.cpn);
  });

  return JSON.stringify({
    nutzer: email,
    ansicht: ansicht,
    domain: domain.domain_id,
    domains: domains.map(function (d) { return { id: d.domain_id, name: d.name }; }),
    jahr: jahr,
    rechte: rechte_(ss, kern.WBS, email),
    ofgCpn: ofgCpn,
    teams: kern.TEAMS.filter(function (t) { return wahr_(t.active); }).map(function (t) {
      return { id: t.team_id, name: t.name, skill: t.skill_id, source: t.source,
               rate: satz(t), eff: eff[t.location_id] || 0 };
    }),
    wbs: kern.WBS.map(function (n) {
      return { id: n.node_id, p: n.parent_id, lv: n.level, name: n.name,
               dom: n.domain_id, jahr: n.year, bud: Number(n.budget_eur) || 0 };
    }),
    plan: ladePlan_(domain),
    stand: stand_(domain.domain_id)
  });
}

/** Nur die Planung, für das Nachladen fremder Änderungen. */
function apiPlan(domainId) {
  var d = holeDomain_(domainId);
  // Erst den Stand, dann die Daten: So geht zwischendurch nichts verloren.
  var stand = stand_(domainId);
  return JSON.stringify({ plan: ladePlan_(d), stand: stand });
}

/** Sehr leichter Aufruf: Hat sich seit dem letzten Laden etwas geändert? */
function apiStand(domainId) { return stand_(domainId); }

function ladePlan_(domain) {
  var ss = SpreadsheetApp.openById(domain.spreadsheet_id);
  var plan = {};
  BOM_REIHENFOLGE.forEach(function (t) {
    var def = BOM_TABELLEN[t];
    plan[t] = lese_(ss, t).map(function (z) { return ausgabe_(def, z); });
  });
  return plan;
}

/** Schlanke Form einer Zeile für den Browser. */
function ausgabe_(def, z) {
  var o = { id: z[def.id], ver: Number(z.row_version) || 0, von: z.updated_by, del: wahr_(z.deleted) };
  Object.keys(def.felder).forEach(function (f) {
    var art = def.felder[f];
    o[f] = art === 'zahl' ? Number(z[f]) || 0 : art === 'wahr' ? wahr_(z[f]) : z[f];
  });
  return o;
}

// ───────────────────────── ANSICHT ─────────────────────────

/**
 * Merkt sich je Person Baumbreite, Filter und letzte Stelle im Blatt ANSICHTEN
 * von BOM_KERN. Das Blatt legt die App beim ersten Mal selbst an.
 */
function apiAnsicht(json) {
  var email = Session.getActiveUser().getEmail();
  if (!email) return '';
  if (typeof json !== 'string' || json.length > 45000) throw new Error('Die gemerkte Ansicht ist zu groß.');
  JSON.parse(json);
  var sperre = LockService.getScriptLock();
  if (!sperre.tryLock(10000)) throw new Error('Gerade beschäftigt.');
  try {
    var ss = kernDatei_();
    var sh = ss.getSheetByName('ANSICHTEN');
    if (!sh) {
      sh = ss.insertSheet('ANSICHTEN', ss.getSheets().length);
      sh.getRange(1, 1, 1, 3).setValues([['email', 'ansicht', 'updated_at']]).setFontWeight('bold');
    }
    var i = oeffne_(ss, 'ANSICHTEN').index[email];
    var zeile = i === undefined ? sh.getLastRow() + 1 : i + 2;
    platz_(sh, zeile);
    sh.getRange(zeile, 1, 1, 3).setValues([[email, json, new Date().toISOString()]]);
  } finally {
    sperre.releaseLock();
  }
  return '';
}

function ansicht_(ss, email) {
  if (!email || !ss.getSheetByName('ANSICHTEN')) return '';
  return (finde_(lese_(ss, 'ANSICHTEN'), 'email', email) || {}).ansicht || '';
}

function letzteDomain_(ansicht) {
  try { return JSON.parse(ansicht).dom; } catch (e) { return ''; }
}

// ───────────────────────── RECHTE ─────────────────────────

/**
 * Welche Teile der Planung darf diese Person bearbeiten?
 * alles: alle Bereiche, l1: einzelne Activities Level 1, cpn: einzelne CPNs.
 * Vertretungen sind normale Zeilen in SCOPES mit Enddatum.
 */
function rechte_(ss, wbs, email) {
  var r = { alles: false, l1: {}, cpn: {} };
  if (!email) return r;
  var heute = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var kinder = {};
  wbs.forEach(function (n) { (kinder[n.parent_id] = kinder[n.parent_id] || []).push(n); });
  var sammle = function (n) {
    if (n.level === 'L1') r.l1[n.node_id] = 1;
    (kinder[n.node_id] || []).forEach(sammle);
  };
  lese_(ss, 'SCOPES').forEach(function (s) {
    if (String(s.email).toLowerCase() !== email.toLowerCase()) return;
    if (s.role !== 'ADMIN' && s.role !== 'INTEGRATOR') return;
    if (s.valid_from && s.valid_from > heute || s.valid_to && s.valid_to < heute) return;
    if (s.scope_type === 'ALLES') r.alles = true;
    else if (s.scope_type === 'CPN') r.cpn[s.scope_ref] = 1;
    else if (s.scope_type === 'WBS') wbs.filter(function (n) { return n.node_id === s.scope_ref; }).forEach(sammle);
    else if (s.scope_type === 'DOMAIN') {
      wbs.forEach(function (n) { if (n.level === 'L1' && n.domain_id === s.scope_ref) r.l1[n.node_id] = 1; });
    }
  });
  return r;
}

// ───────────────────────── SPEICHERN ─────────────────────────

/**
 * paket: { id, ops: [{ t, id, ver, neu, f: { feld: wert } }] }
 * Das Paket wird ganz oder gar nicht geschrieben.
 * Antwort: { ok, ver: { 'TASKS|TA-1': 2 }, stand } oder { konflikte: [...] } oder { fehler: [...] }
 */
function apiSpeichern(domainId, paketJson) {
  var paket = JSON.parse(paketJson);
  var email = Session.getActiveUser().getEmail();
  var sperre = LockService.getScriptLock();
  if (!sperre.tryLock(25000)) return JSON.stringify({ besetzt: true });
  try {
    var kern = kernDatei_();
    var wbs = lese_(kern, 'WBS');
    var rechte = rechte_(kern, wbs, email);
    var ss = SpreadsheetApp.openById(holeDomain_(domainId).spreadsheet_id);
    var tab = {};
    BOM_REIHENFOLGE.forEach(function (t) { tab[t] = oeffne_(ss, t); });

    var l1 = {};
    wbs.forEach(function (n) { if (n.level === 'L1' && n.domain_id === domainId) l1[n.node_id] = true; });

    // 1. Versionen vergleichen
    var konflikte = [];
    paket.ops.forEach(function (op) {
      var def = BOM_TABELLEN[op.t];
      if (!def) throw new Error('Unbekannte Tabelle: ' + op.t);
      var da = tab[op.t].index[op.id];
      if (op.neu ? da !== undefined : da === undefined || Number(tab[op.t].zeilen[da].row_version) !== op.ver) {
        konflikte.push({ t: op.t, id: op.id, zeile: da === undefined ? null : ausgabe_(def, tab[op.t].zeilen[da]) });
      }
    });
    if (konflikte.length) return JSON.stringify({ konflikte: konflikte });

    // 2. Im Speicher anwenden, damit die Prüfung den neuen Stand sieht
    var jetzt = new Date().toISOString();
    var fehler = [], ver = {}, log = [], beruehrt = {};
    var melde = function (op, text) { fehler.push({ t: op.t, id: op.id, text: text }); };
    paket.ops.forEach(function (op) {
      if (!op.neu && !darf_(rechte, bereich_(tab, op.t, op.id))) melde(op, 'Dieser Bereich ist für dich nur lesbar');
    });
    paket.ops.forEach(function (op) {
      var def = BOM_TABELLEN[op.t], T = tab[op.t], i = T.index[op.id];
      if (op.neu) {
        if (!/^[A-Z]+-[A-Za-z0-9]+$/.test(op.id)) melde(op, 'Ungültige ID');
        var leer = {};
        T.kopf.forEach(function (f) { leer[f] = ''; });
        leer[def.id] = op.id; leer.row_version = 0; leer.deleted = false;
        i = T.index[op.id] = T.zeilen.push(leer) - 1;
        log.push([jetzt, email, op.t, op.id, '*', '', 'neu', paket.id]);
      }
      var z = T.zeilen[i];
      Object.keys(op.f).forEach(function (feld) {
        var art = feld === 'deleted' ? 'wahr' : def.felder[feld];
        if (!art) { melde(op, 'Feld ' + feld + ' ist nicht änderbar'); return; }
        var w = op.f[feld];
        var p = pruefeWert_(feld, art, w);
        if (p) { melde(op, p); return; }
        if (!op.neu) log.push([jetzt, email, op.t, op.id, feld, String(z[feld]), String(w), paket.id]);
        if (feld === 'authorized' && wahr_(z[feld]) !== w) {
          z.authorized_by = w ? email : ''; z.authorized_at = w ? jetzt : '';
        }
        z[feld] = w;
      });
      z.row_version = (Number(z.row_version) || 0) + 1;
      z.updated_at = jetzt; z.updated_by = email;
      ver[op.t + '|' + op.id] = z.row_version;
      (beruehrt[op.t] = beruehrt[op.t] || {})[i] = true;
    });

    // 3. Bezüge, Zeiträume, Summen und Rechte am Zielort prüfen
    if (!fehler.length) paket.ops.forEach(function (op) {
      var def = BOM_TABELLEN[op.t], z = tab[op.t].zeilen[tab[op.t].index[op.id]];
      var b = bereich_(tab, op.t, op.id);
      if (!b.l1 || !l1[b.l1]) return melde(op, 'Der übergeordnete Eintrag fehlt oder gehört zu einer anderen Domain');
      if (!darf_(rechte, b)) return melde(op, 'Dieser Bereich ist für dich nur lesbar');
      if (wahr_(z.deleted)) return;
      if (op.t !== 'TASKS' && !String(z.name).trim()) melde(op, 'Name fehlt');
      if (op.t === 'PHASES') {
        if (z.cpn && !BOM_CPN.test(z.cpn)) melde(op, 'Die CPN hat nicht das Format 04-001234/1.4');
        if (z.start_date && z.end_date && z.end_date < z.start_date) melde(op, 'Das Ende liegt vor dem Start');
      }
      if (op.t === 'TASKS') {
        if (!z.team_id) melde(op, 'Team fehlt');
        var summe = 0;
        for (var m = 1; m <= 12; m++) summe += Number(z['m' + (m < 10 ? '0' : '') + m]) || 0;
        if (Math.abs(summe - (Number(z.hours_total) || 0)) > 0.05) melde(op, 'Monatssumme passt nicht zur Gesamtzahl');
      }
    });
    if (fehler.length) return JSON.stringify({ fehler: fehler });

    // 4. Schreiben: Eltern zuerst, damit nie ein Kind ohne Vater dasteht
    BOM_REIHENFOLGE.forEach(function (t) {
      if (beruehrt[t]) schreibe_(tab[t], BOM_TABELLEN[t], Object.keys(beruehrt[t]).map(Number));
    });
    haengeAn_(ss.getSheetByName('CHANGELOG'), log);
    SpreadsheetApp.flush();
    return JSON.stringify({ ok: true, ver: ver, stand: neuerStand_(domainId) });
  } finally {
    sperre.releaseLock();
  }
}

/** Zu welcher Activity Level 1 und CPN gehört ein Element? */
function bereich_(tab, t, id) {
  var b = { l1: '', cpn: '' };
  while (t) {
    var i = tab[t].index[id];
    if (i === undefined) return b;
    var z = tab[t].zeilen[i];
    if (t === 'PHASES') b.cpn = z.cpn;
    if (t === 'DELIVERABLES') b.l1 = z.l1_id;
    id = z[BOM_TABELLEN[t].vater];
    t = BOM_TABELLEN[t].vaterTab;
  }
  return b;
}

function darf_(r, b) { return r.alles || !!r.l1[b.l1] || !!(b.cpn && r.cpn[b.cpn]); }

function pruefeWert_(feld, art, w) {
  if (art === 'zahl') return typeof w === 'number' && isFinite(w) && w >= 0 ? '' : feld + ' muss eine Zahl ab 0 sein';
  if (art === 'wahr') return typeof w === 'boolean' ? '' : feld + ' muss ja oder nein sein';
  if (typeof w !== 'string' || w.length > 5000) return feld + ' ist kein gültiger Text';
  if (art === 'datum') return w === '' || /^\d{4}-\d{2}-\d{2}$/.test(w) ? '' : feld + ' ist kein gültiges Datum';
  if (BOM_WERTE[feld] && BOM_WERTE[feld].indexOf(w) < 0) return feld + ': "' + w + '" ist nicht erlaubt';
  return '';
}

// ───────────────────────── SHEETS ─────────────────────────

/** Das Setup merkt sich die ID von BOM_KERN in den Skripteigenschaften. */
function kernId_() {
  return KERN_ID || PropertiesService.getScriptProperties().getProperty('KERN');
}

function kernDatei_() {
  var id = kernId_();
  if (!id) throw new Error('Die Datei BOM_KERN ist nicht bekannt. Bitte bomAnlegen ausführen oder die ID in Konfig eintragen.');
  return SpreadsheetApp.openById(id);
}

function holeDomain_(domainId) {
  var d = finde_(lese_(kernDatei_(), 'DOMAINS'), 'domain_id', domainId);
  if (!d || !d.spreadsheet_id) throw new Error('Zur Domain ' + domainId + ' ist keine Datei eingetragen.');
  return d;
}

function finde_(zeilen, feld, wert) {
  if (wert === '' || wert === undefined || wert === null) return undefined;
  return zeilen.filter(function (z) { return z[feld] === wert; })[0];
}

function wahr_(w) { return w === true || String(w).toUpperCase() === 'TRUE'; }

/** Blatt komplett lesen. Leere Zeilen bleiben als null, damit die Zeilennummern stimmen. */
function oeffne_(ss, name) {
  var sh = ss.getSheetByName(name);
  if (!sh) throw new Error('Das Blatt ' + name + ' fehlt in ' + ss.getName() + '.');
  var werte = sh.getDataRange().getValues();
  var kopf = werte.shift().filter(function (f) { return f !== ''; });
  var zone = ss.getSpreadsheetTimeZone();
  var index = {};
  var zeilen = werte.map(function (z, i) {
    var o = {}, voll = false;
    kopf.forEach(function (f, s) {
      var w = z[s];
      if (Object.prototype.toString.call(w) === '[object Date]') w = Utilities.formatDate(w, zone, 'yyyy-MM-dd');
      if (w !== '') voll = true;
      o[f] = w;
    });
    if (!voll) return null;
    if (o[kopf[0]] !== '') index[o[kopf[0]]] = i;
    return o;
  });
  return { sh: sh, kopf: kopf, zeilen: zeilen, index: index };
}

/** Nur die gültigen Zeilen eines Blatts. */
function lese_(ss, name) {
  return oeffne_(ss, name).zeilen.filter(function (z) { return z && !wahr_(z.deleted); });
}

/** Schreibt die Zeilen mit den genannten Nummern, benachbarte in einem Block. */
function schreibe_(T, def, nummern) {
  nummern.sort(function (a, b) { return a - b; });
  platz_(T.sh, T.zeilen.length + 1);
  for (var i = 0; i < nummern.length;) {
    var j = i;
    while (j + 1 < nummern.length && nummern[j + 1] === nummern[j] + 1) j++;
    var block = nummern.slice(i, j + 1).map(function (n) {
      return T.kopf.map(function (f) { return zelle_(T.zeilen[n][f], def.felder[f] === 'datum'); });
    });
    T.sh.getRange(nummern[i] + 2, 1, block.length, T.kopf.length).setValues(block);
    i = j + 1;
  }
}

function zelle_(w, datum) {
  if (datum && w) {
    var t = String(w).split('-');
    return new Date(Number(t[0]), Number(t[1]) - 1, Number(t[2]), 12);
  }
  // Text, der mit "=" beginnt, darf nicht zur Formel werden.
  return typeof w === 'string' && w.charAt(0) === '=' ? "'" + w : w;
}

function haengeAn_(sh, zeilen) {
  if (!zeilen.length) return;
  var ab = sh.getLastRow() + 1;
  platz_(sh, ab + zeilen.length - 1);
  sh.getRange(ab, 1, zeilen.length, zeilen[0].length).setValues(zeilen.map(function (z) {
    return z.map(function (w) { return zelle_(w, false); });
  }));
}

function platz_(sh, zeilen) {
  var max = sh.getMaxRows();
  // Neue Zeilen übernehmen Format und Prüfregeln der letzten Zeile.
  if (zeilen > max) sh.insertRowsAfter(max, zeilen - max + 200);
}

// Zähler je Domain. Er steigt mit jedem Speichern, offene Browser fragen ihn ab.
function stand_(domainId) {
  return Number(PropertiesService.getScriptProperties().getProperty('STAND_' + domainId)) || 0;
}
function neuerStand_(domainId) {
  var n = stand_(domainId) + 1;
  PropertiesService.getScriptProperties().setProperty('STAND_' + domainId, String(n));
  return n;
}
