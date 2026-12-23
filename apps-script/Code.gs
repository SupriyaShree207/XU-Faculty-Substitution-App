/**
 * XUP Faculty Substitution App — Google Sheets database
 * ------------------------------------------
 * Paste this whole file into Extensions → Apps Script of the Google Sheet
 * that holds the desk's data, run `setup` once, then deploy as a Web app:
 *   Deploy → New deployment → Web app
 *   Execute as: Me      Who has access: Anyone
 *
 * Everyone can READ the data through the web app (the timetable is not
 * secret). Only people listed on the "Admins" tab can WRITE.
 * Keep this Sheet itself shared with nobody but you — the Admins tab holds
 * the admin passwords.
 */

// Tabs the app reads and writes, with their column headers.
const TABLES = {
  Terms:         ['ID', 'Name', 'Current'],
  Faculty:       ['ID', 'Name', 'Department', 'Status'],
  Classes:       ['ID', 'Term', 'Code', 'Program', 'Section', 'Semester', 'Part'],
  Timetable:     ['Term', 'Class ID', 'Class', 'Day', 'Period', 'Subject', 'Teacher', 'Room', 'Building', 'Lab'],
  Coordinators:  ['Term', 'Class', 'Part', 'F&M', 'F&M backups', 'Activity', 'Activity backups', 'Flag'],
  Absences:      ['ID', 'Date', 'Faculty', 'Leave type', 'Days', 'Reason'],
  Substitutions: ['ID', 'Date', 'Day', 'Period', 'Class', 'Subject', 'Absent faculty', 'Substitute', 'Reason', 'Note'],
  LeaveTypes:    ['Code', 'Name', 'Days per year', 'Counted'],
  LeaveAllowances: ['Faculty', 'Leave type', 'Days per year'],
  Settings:      ['Key', 'Value'],
  Log:           ['ID', 'Time', 'By', 'Entry'],
};
const ADMIN_TAB = 'Admins';
const ADMIN_HEADERS = ['Name', 'Password'];

/* ---------------------------- one-time setup ---------------------------- */

function setup() {
  const ss = SpreadsheetApp.getActive();
  Object.keys(TABLES).forEach(function (name) { ensureSheet_(ss, name, TABLES[name]); });
  const admins = ensureSheet_(ss, ADMIN_TAB, ADMIN_HEADERS);
  if (admins.getLastRow() < 2) {
    admins.getRange(2, 1, 1, 2).setValues([['Dr. Supriya Shree', 'change-this-password']]);
  }
  admins.setTabColor('#B23A3A');
  const blank = ss.getSheetByName('Sheet1');
  if (blank && ss.getSheets().length > 1 && blank.getLastRow() === 0) ss.deleteSheet(blank);
  bumpVersion_();
}

function ensureSheet_(ss, name, headers) {
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold').setBackground('#F3F0E7');
  sh.setFrozenRows(1);
  sh.getRange(1, 1, sh.getMaxRows(), headers.length).setNumberFormat('@');
  return sh;
}

/* ------------------------------- web app -------------------------------- */

function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) || 'load';
  if (action === 'load') return json_(load_());
  if (action === 'version') return json_({ ok: true, version: getVersion_() });
  return json_({ ok: false, error: 'Unknown action' });
}

function doPost(e) {
  let body;
  try { body = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: 'Bad request' }); }

  const admin = checkAdmin_(body.user, body.password);
  if (!admin) return json_({ ok: false, auth: false, error: 'Wrong admin name or password.' });
  if (body.action === 'login') return json_({ ok: true, name: admin });

  if (body.action === 'save') {
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(20000)) return json_({ ok: false, busy: true, error: 'Someone else is saving — try again.' });
    try {
      const current = getVersion_();
      if (String(body.baseVersion) !== String(current)) {
        return json_({ ok: false, conflict: true, version: current });
      }
      const ss = SpreadsheetApp.getActive();
      Object.keys(body.tables || {}).forEach(function (name) {
        if (!TABLES[name]) return;
        writeTable_(ss, name, body.tables[name]);
      });
      const version = bumpVersion_();
      return json_({ ok: true, version: version });
    } finally {
      lock.releaseLock();
    }
  }
  return json_({ ok: false, error: 'Unknown action' });
}

/* -------------------------------- helpers ------------------------------- */

function load_() {
  const ss = SpreadsheetApp.getActive();
  const tables = {};
  Object.keys(TABLES).forEach(function (name) {
    const sh = ss.getSheetByName(name);
    if (!sh || sh.getLastRow() < 2) { tables[name] = []; return; }
    const values = sh.getRange(1, 1, sh.getLastRow(), TABLES[name].length).getDisplayValues();
    const head = values[0];
    tables[name] = values.slice(1)
      .filter(function (r) { return r.some(function (c) { return c !== ''; }); })
      .map(function (r) { const o = {}; head.forEach(function (h, i) { o[h] = r[i]; }); return o; });
  });
  return { ok: true, version: getVersion_(), schema: 2, tables: tables };
}

function writeTable_(ss, name, rows) {
  const headers = TABLES[name];
  const sh = ensureSheet_(ss, name, headers);
  const last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, sh.getMaxColumns()).clearContent();
  if (!rows || !rows.length) return;
  const values = rows.map(function (o) { return headers.map(function (h) { return o[h] == null ? '' : String(o[h]); }); });
  if (sh.getMaxRows() < values.length + 1) sh.insertRowsAfter(sh.getMaxRows(), values.length + 1 - sh.getMaxRows());
  const range = sh.getRange(2, 1, values.length, headers.length);
  range.setNumberFormat('@');
  range.setValues(values);
}

function checkAdmin_(user, password) {
  if (!user || !password) return null;
  const sh = SpreadsheetApp.getActive().getSheetByName(ADMIN_TAB);
  if (!sh || sh.getLastRow() < 2) return null;
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, 2).getDisplayValues();
  const u = String(user).trim().toLowerCase();
  for (let i = 0; i < rows.length; i++) {
    if (rows[i][0].trim().toLowerCase() === u && rows[i][1] !== '' && rows[i][1] === String(password)) return rows[i][0].trim();
  }
  return null;
}

function getVersion_() {
  return Number(PropertiesService.getScriptProperties().getProperty('version') || 1);
}
function bumpVersion_() {
  const v = getVersion_() + 1;
  PropertiesService.getScriptProperties().setProperty('version', String(v));
  return v;
}

// Edits typed straight into the Sheet also count as a change, so every open
// copy of the app picks them up on its next refresh.
function onEdit() { bumpVersion_(); }

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
