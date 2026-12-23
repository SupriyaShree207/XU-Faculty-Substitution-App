// Talks to the Google Sheets database (the Apps Script web app in
// apps-script/Code.gs) and converts between the Sheet's tabs and the
// app's in-memory state.

import { SHEETS_API_URL } from "./config.js";

export const isConfigured = () => /^https?:\/\/\S+\/exec$/.test(SHEETS_API_URL.trim());

async function getJson(params) {
  const res = await fetch(`${SHEETS_API_URL.trim()}?${new URLSearchParams(params)}`, { redirect: "follow" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function postJson(body) {
  // text/plain keeps this a "simple" request, which Apps Script accepts cross-origin.
  const res = await fetch(SHEETS_API_URL.trim(), { method: "POST", body: JSON.stringify(body), redirect: "follow" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function loadRemote() {
  const r = await getJson({ action: "load" });
  if (!r.ok) throw new Error(r.error || "Load failed");
  // schema 2 = the Apps Script that knows the leave tabs. An older deployment
  // can still be read, but would drop leave data when saving.
  return { version: r.version, state: tablesToState(r.tables), empty: isEmpty(r.tables), schema: r.schema || 1 };
}

export async function fetchVersion() {
  const r = await getJson({ action: "version" });
  return r.version;
}

export async function login(user, password) {
  return postJson({ action: "login", user, password });
}

export async function saveRemote(tables, baseVersion, creds) {
  return postJson({ action: "save", user: creds?.user, password: creds?.password, baseVersion, tables });
}

function isEmpty(t) {
  return !(t.Terms?.length || t.Faculty?.length || t.Classes?.length);
}

/* ------------------------------ converters ------------------------------ */

const LIST_SEP = "; ";
const splitList = (s) => String(s || "").split(";").map((x) => x.trim()).filter(Boolean);
const yes = (s) => /^(true|yes|y|1)$/i.test(String(s || "").trim());

export function stateToTables(state) {
  const Timetable = [];
  for (const c of state.classes) {
    const keys = Object.keys(c.schedule || {}).sort();
    for (const key of keys) {
      const [day, period] = key.split("-");
      const s = c.schedule[key];
      Timetable.push({
        Term: c.term, "Class ID": c.id, Class: c.code, Day: day, Period: period,
        Subject: s.subject || "", Teacher: s.teacher || "", Room: s.room || "", Building: s.room ? (s.building || "") : "",
        Lab: s.isLab ? "TRUE" : "",
      });
    }
  }
  return {
    Terms: state.terms.map((t) => ({ ID: t.id, Name: t.name, Current: t.current ? "TRUE" : "" })),
    Faculty: state.staff.map((s) => ({ ID: s.id, Name: s.name, Department: s.department || "", Status: s.status === "Left" ? "Left" : "Active" })),
    Classes: state.classes.map((c) => ({ ID: c.id, Term: c.term, Code: c.code, Program: c.program, Section: c.section, Semester: c.semester, Part: c.part })),
    Timetable,
    Coordinators: state.coordinators.map((r) => ({
      Term: r.term, Class: r.code, Part: r.part,
      "F&M": r.fm?.primary || "", "F&M backups": (r.fm?.options || []).join(LIST_SEP),
      Activity: r.activity?.primary || "", "Activity backups": (r.activity?.options || []).join(LIST_SEP),
      Flag: r.flag ? "TRUE" : "",
    })),
    Absences: state.absences.map((a) => ({ ID: a.id, Date: a.date, Faculty: a.teacherName, "Leave type": a.leaveType || "", Days: a.days == null ? "" : String(a.days), Reason: a.reason || "" })),
    Substitutions: state.substitutions.map((s) => ({
      ID: s.id, Date: s.date, Day: s.day || "", Period: s.period, Class: s.classCode, Subject: s.subject || "",
      "Absent faculty": s.originalTeacher || "", Substitute: s.substituteTeacher || "", Reason: s.reason || "", Note: s.note || "",
    })),
    LeaveTypes: state.leaveTypes.map((t) => ({ Code: t.code, Name: t.name, "Days per year": t.days == null ? "" : String(t.days), Counted: t.counted === false ? "No" : "Yes" })),
    LeaveAllowances: state.leaveAllowances.map((a) => ({ Faculty: a.faculty, "Leave type": a.code, "Days per year": String(a.days) })),
    Settings: Object.entries(state.settings || {}).map(([Key, Value]) => ({ Key, Value: String(Value) })),
    Log: state.log.map((l) => ({ ID: l.id, Time: new Date(l.ts).toISOString(), By: l.by || "", Entry: l.text })),
  };
}

export function tablesToState(t) {
  const classes = (t.Classes || []).map((c) => ({
    id: c.ID, term: c.Term, code: c.Code, program: c.Program, section: c.Section, semester: c.Semester, part: c.Part, schedule: {},
  }));
  const byId = Object.fromEntries(classes.map((c) => [c.id, c]));
  for (const r of t.Timetable || []) {
    const cls = byId[r["Class ID"]] || classes.find((c) => c.code === r.Class && c.term === r.Term);
    if (!cls || !r.Day || !r.Period) continue;
    const slot = { subject: r.Subject, teacher: r.Teacher };
    if (r.Room) { slot.room = r.Room; slot.building = r.Building; slot.isLab = yes(r.Lab); }
    else if (yes(r.Lab)) slot.isLab = true;
    cls.schedule[`${r.Day}-${Number(r.Period)}`] = slot;
  }
  return {
    terms: (t.Terms || []).map((x) => ({ id: x.ID, name: x.Name, current: yes(x.Current) })),
    staff: (t.Faculty || []).map((s) => ({ id: s.ID, name: s.Name, department: s.Department, status: s.Status === "Left" ? "Left" : "Active" })),
    classes,
    coordinators: (t.Coordinators || []).map((r) => {
      const row = {
        term: r.Term, code: r.Class, part: r.Part,
        fm: { primary: r["F&M"], options: splitList(r["F&M backups"]) },
        activity: { primary: r.Activity, options: splitList(r["Activity backups"]) },
      };
      if (yes(r.Flag)) row.flag = true;
      return row;
    }),
    absences: (t.Absences || []).map((a) => ({
      id: a.ID, date: a.Date, teacherName: a.Faculty, reason: a.Reason,
      leaveType: a["Leave type"] || "", days: a.Days === "" || a.Days == null ? 1 : Number(a.Days),
    })),
    substitutions: (t.Substitutions || []).map((s) => ({
      id: s.ID, date: s.Date, day: s.Day, period: Number(s.Period), classCode: s.Class, subject: s.Subject,
      originalTeacher: s["Absent faculty"], substituteTeacher: s.Substitute, ...(s.Reason ? { reason: s.Reason } : {}), ...(s.Note ? { note: s.Note } : {}),
    })),
    leaveTypes: (t.LeaveTypes || []).map((x) => ({ code: x.Code, name: x.Name, days: x["Days per year"] === "" ? null : Number(x["Days per year"]), counted: !/^no$/i.test(x.Counted || "") })),
    leaveAllowances: (t.LeaveAllowances || []).filter((x) => x["Days per year"] !== "").map((x) => ({ faculty: x.Faculty, code: x["Leave type"], days: Number(x["Days per year"]) })),
    settings: Object.fromEntries((t.Settings || []).map((x) => [x.Key, x.Value])),
    log: (t.Log || []).map((l) => ({ id: l.ID, ts: Date.parse(l.Time) || 0, by: l.By, text: l.Entry })).sort((a, b) => b.ts - a.ts),
  };
}

// Only send the tabs that actually changed.
export function changedTables(prev, next) {
  const a = stateToTables(prev), b = stateToTables(next), out = {};
  for (const k of Object.keys(b)) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) out[k] = b[k];
  return out;
}

// Leave types every faculty member has. "Days per year" is blank until an admin
// sets it on the Leave tab; "Other" is logged but never counted against a balance.
export const DEFAULT_LEAVE_TYPES = [
  { code: "CL", name: "Casual Leave", days: null, counted: true },
  { code: "TL", name: "TL", days: null, counted: true },
  { code: "EL", name: "Earned Leave", days: null, counted: true },
  { code: "Other", name: "Other / on duty (not counted)", days: null, counted: false },
];
// Month (1-12) the leave year starts in: 1 = calendar year, 7 = July–June.
export const DEFAULT_SETTINGS = { "Leave year starts": "1" };

// Brings any older saved dataset (no semesters, no faculty status) up to date.
export function normalizeState(s, fallbackTermName = "Odd Semester 2026") {
  const state = {
    terms: s.terms || [], staff: s.staff || [], classes: s.classes || [], coordinators: s.coordinators || [],
    absences: s.absences || [], substitutions: s.substitutions || [], log: s.log || [],
    leaveTypes: s.leaveTypes && s.leaveTypes.length ? s.leaveTypes : DEFAULT_LEAVE_TYPES.map((x) => ({ ...x })),
    leaveAllowances: s.leaveAllowances || [], settings: { ...DEFAULT_SETTINGS, ...(s.settings || {}) },
  };
  state.absences = state.absences.map((a) => ({ ...a, leaveType: a.leaveType || "", days: a.days == null || Number.isNaN(Number(a.days)) ? 1 : Number(a.days) }));
  if (state.terms.length === 0 && (state.classes.length || state.coordinators.length)) {
    state.terms = [{ id: "term_odd2026", name: fallbackTermName, current: true }];
  }
  if (state.terms.length && !state.terms.some((t) => t.current)) state.terms[0].current = true;
  const firstTerm = state.terms[0]?.id;
  state.classes = state.classes.map((c) => ({ ...c, term: c.term || firstTerm, schedule: c.schedule || {} }));
  state.coordinators = state.coordinators.map((r) => ({ ...r, term: r.term || firstTerm }));
  state.staff = state.staff.map((x) => ({ ...x, status: x.status === "Left" ? "Left" : "Active" }));
  state.substitutions = state.substitutions.map((x) => ({ ...x, period: Number(x.period) }));
  return state;
}
