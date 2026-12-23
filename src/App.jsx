import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { isConfigured, loadRemote, fetchVersion, saveRemote, login as apiLogin, changedTables, normalizeState, DEFAULT_LEAVE_TYPES } from "./sheetsApi.js";
import { REFRESH_EVERY_MS } from "./config.js";
import { EVEN_2026 } from "./data/even2026.js";
import {
  CalendarDays, Users, Search, Repeat, Building2, ClipboardList,
  LayoutGrid, UserX, Save, Plus, Trash2, X, ShieldCheck, Eye,
  ChevronRight, AlertTriangle, CheckCircle2, Download, Upload, Pencil, Star,
  BarChart3, LogOut, RefreshCw, CalendarRange, Replace, CalendarCheck
} from "lucide-react";

/* ============================= CONSTANTS ============================= */

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
// Bell schedules. UG classes run 9:00–2:50; M.Com starts two periods earlier
// (7:00–1:00). "Clock" numbers the eight distinct time slots of the day, so
// classes on different bell schedules can be compared: M.Com P3 and UG P1 are
// both clock 3 (9:00–9:50), and a teacher in either is busy at that time.
const CLOCK = [
  { c: 1, time: "7:00–7:50" }, { c: 2, time: "7:55–8:45" }, { c: 3, time: "9:00–9:50" }, { c: 4, time: "9:55–10:45" },
  { c: 5, time: "10:50–11:40" }, { c: 6, time: "12:10–1:00" }, { c: 7, time: "1:05–1:55" }, { c: 8, time: "2:00–2:50" },
];
const BELLS = {
  UG: [1, 2, 3, 4, 5, 6].map((n) => ({ n, clock: n + 2, time: CLOCK[n + 1].time })),
  PG: [1, 2, 3, 4, 5, 6].map((n) => ({ n, clock: n, time: CLOCK[n - 1].time })),
};
const isPGCode = (code) => /^M\.?\s?Com/i.test(code || "");
const bellsFor = (code) => (isPGCode(code) ? BELLS.PG : BELLS.UG);
const clockOf = (code, period) => bellsFor(code).find((b) => b.n === Number(period))?.clock ?? Number(period) + 2;
const timeOf = (code, period) => bellsFor(code).find((b) => b.n === Number(period))?.time || "";
/* ---- leave ---- */
const leaveTypeOf = (state, code) => (state.leaveTypes || DEFAULT_LEAVE_TYPES).find((t) => t.code === code);
const leaveLabel = (state, code) => {
  const t = leaveTypeOf(state, code);
  if (!t) return code || "";
  return t.name && t.name !== t.code ? `${t.code} (${t.name})` : t.code;
};
const leaveStartMonth = (state) => Math.min(12, Math.max(1, Number(state.settings?.["Leave year starts"]) || 1));
// The leave year a date falls in, named by the year it starts in.
const leaveYearOf = (state, date) => {
  const [y, m] = date.split("-").map(Number);
  return m >= leaveStartMonth(state) ? y : y - 1;
};
const leaveYearLabel = (state, y) => {
  const m = leaveStartMonth(state);
  if (m === 1) return String(y);
  const mon = (mm) => new Date(2000, mm - 1, 1).toLocaleString("en-IN", { month: "short" });
  return `${mon(m)} ${y} – ${mon(m === 1 ? 12 : m - 1)} ${y + 1}`;
};
const allowanceFor = (state, faculty, code) => {
  const own = (state.leaveAllowances || []).find((a) => a.faculty === faculty && a.code === code);
  if (own) return own.days;
  const t = leaveTypeOf(state, code);
  return t && t.days != null && !Number.isNaN(t.days) ? t.days : null;
};
// "CL (Casual Leave) — family function": why a teacher was away on a date.
const absenceReason = (state, date, teacher) => {
  const a = state.absences.find((x) => x.date === date && x.teacherName === teacher);
  if (!a) return "";
  return [a.leaveType ? leaveLabel(state, a.leaveType) : "", a.reason || ""].filter(Boolean).join(" — ") + (a.days === 0.5 ? " (half day)" : "");
};
const fmtDays = (n) => (Math.round(n * 2) / 2).toString();

const clockLabel = (c) => {
  const ug = c >= 3 ? `UG P${c - 2}` : null, pg = c <= 6 ? `M.Com P${c}` : null;
  return [ug, pg].filter(Boolean).join(" · ");
};
const BUILDINGS = ["University Building", "College Building (SXCMT)"];

function dayFromDate(dateStr) {
  if (!dateStr) return null;
  const d = new Date(dateStr + "T00:00:00");
  const idx = d.getDay(); // 0 Sun ... 6 Sat
  const map = { 1: "Monday", 2: "Tuesday", 3: "Wednesday", 4: "Thursday", 5: "Friday", 6: "Saturday", 0: null };
  return map[idx];
}
function slotKey(day, period) { return `${day}-${period}`; }
function uid(prefix = "id") { return `${prefix}_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-4)}`; }

/* ============================= SEED DATA ============================= */
/* Verified in full from the uploaded class-timetable PDF */
const seedSchedule = {
 "B.Com-1 A": {
  "Monday-1": {
   "subject": "Statistics",
   "teacher": "Mr. Ajit Kumar"
  },
  "Monday-3": {
   "subject": "Data Analysis Using Excel",
   "teacher": "Dr. Farhan Khalid",
   "room": "Computer Lab 4",
   "building": "University Building",
   "isLab": true
  },
  "Monday-4": {
   "subject": "Micro. Economics",
   "teacher": "Ms. Riya Mishra"
  },
  "Monday-5": {
   "subject": "Financial Accounting",
   "teacher": "Ms. Rina Kumari"
  },
  "Tuesday-1": {
   "subject": "Gender, Sexuality And Culture",
   "teacher": "Dr. Anurag Ambasta"
  },
  "Tuesday-2": {
   "subject": "Environmental Studies",
   "teacher": "Mr. Sumit Ram"
  },
  "Tuesday-3": {
   "subject": "Micro. Economics",
   "teacher": "Ms. Riya Mishra"
  },
  "Tuesday-4": {
   "subject": "Statistics",
   "teacher": "Mr. Ajit Kumar"
  },
  "Tuesday-5": {
   "subject": "Data Analysis Using Excel",
   "teacher": "Dr. Farhan Khalid",
   "room": "Computer Lab 4",
   "building": "University Building",
   "isLab": true
  },
  "Wednesday-1": {
   "subject": "Financial Accounting",
   "teacher": "Ms. Rina Kumari"
  },
  "Wednesday-2": {
   "subject": "Environmental Studies",
   "teacher": "Mr. Sumit Ram"
  },
  "Wednesday-3": {
   "subject": "Micro. Economics",
   "teacher": "Ms. Riya Mishra"
  },
  "Wednesday-4": {
   "subject": "Data Analysis Using Excel",
   "teacher": "Dr. Farhan Khalid",
   "room": "Computer Lab 4",
   "building": "University Building",
   "isLab": true
  },
  "Wednesday-5": {
   "subject": "Gender, Sexuality And Culture",
   "teacher": "Dr. Anurag Ambasta"
  },
  "Thursday-1": {
   "subject": "Financial Accounting",
   "teacher": "Ms. Rina Kumari"
  },
  "Thursday-3": {
   "subject": "Functional English",
   "teacher": "Dr. Sana Asif"
  },
  "Thursday-5": {
   "subject": "Micro. Economics",
   "teacher": "Ms. Riya Mishra"
  },
  "Thursday-6": {
   "subject": "Data Analysis Using Excel",
   "teacher": "Dr. Farhan Khalid",
   "room": "Computer Lab 4",
   "building": "University Building",
   "isLab": true
  },
  "Friday-1": {
   "subject": "Functional English",
   "teacher": "Dr. Sana Asif"
  },
  "Friday-3": {
   "subject": "Statistics",
   "teacher": "Mr. Ajit Kumar"
  },
  "Friday-5": {
   "subject": "Gender, Sexuality And Culture",
   "teacher": "Dr. Anurag Ambasta"
  },
  "Saturday-1": {
   "subject": "Statistics",
   "teacher": "Mr. Ajit Kumar"
  },
  "Saturday-2": {
   "subject": "Financial Accounting",
   "teacher": "Ms. Rina Kumari"
  },
  "Saturday-3": {
   "subject": "Foundation & Mentoring",
   "teacher": "Dr. Farhan Khalid"
  },
  "Saturday-4": {
   "subject": "Activity",
   "teacher": "Dr. Farhan Khalid"
  }
 },
 "B.Com-1 B": {
  "Monday-1": {
   "subject": "Data Analysis Using Excel",
   "teacher": "Ms. Tanya",
   "room": "Computer Lab 4",
   "building": "University Building",
   "isLab": true
  },
  "Monday-2": {
   "subject": "Statistics",
   "teacher": "Mr. Ajit Kumar"
  },
  "Monday-4": {
   "subject": "Financial Accounting",
   "teacher": "Ms. Rina Kumari"
  },
  "Monday-5": {
   "subject": "Micro. Economics",
   "teacher": "Dr. Kalpana Kumari"
  },
  "Monday-6": {
   "subject": "Data Analysis Using Excel",
   "teacher": "Ms. Tanya",
   "room": "Computer Lab 4",
   "building": "University Building",
   "isLab": true
  },
  "Tuesday-1": {
   "subject": "Micro. Economics",
   "teacher": "Dr. Kalpana Kumari"
  },
  "Tuesday-2": {
   "subject": "Gender, Sexuality And Culture",
   "teacher": "Mr. Abhishek Anand"
  },
  "Tuesday-3": {
   "subject": "Financial Accounting",
   "teacher": "Ms. Rina Kumari"
  },
  "Tuesday-4": {
   "subject": "Data Analysis Using Excel",
   "teacher": "Ms. Tanya",
   "room": "Computer Lab 4",
   "building": "University Building",
   "isLab": true
  },
  "Tuesday-5": {
   "subject": "Statistics",
   "teacher": "Mr. Ajit Kumar"
  },
  "Wednesday-1": {
   "subject": "Micro. Economics",
   "teacher": "Dr. Kalpana Kumari"
  },
  "Wednesday-2": {
   "subject": "Statistics",
   "teacher": "Mr. Ajit Kumar"
  },
  "Wednesday-4": {
   "subject": "Environmental Studies",
   "teacher": "Mr. Sumit Ram"
  },
  "Thursday-1": {
   "subject": "Gender, Sexuality And Culture",
   "teacher": "Mr. Abhishek Anand"
  },
  "Thursday-2": {
   "subject": "Functional English",
   "teacher": "Dr. Sana Asif"
  },
  "Thursday-4": {
   "subject": "Micro. Economics",
   "teacher": "Dr. Kalpana Kumari"
  },
  "Thursday-5": {
   "subject": "Statistics",
   "teacher": "Mr. Ajit Kumar"
  },
  "Friday-1": {
   "subject": "Financial Accounting",
   "teacher": "Ms. Rina Kumari"
  },
  "Friday-3": {
   "subject": "Gender, Sexuality And Culture",
   "teacher": "Mr. Abhishek Anand"
  },
  "Friday-4": {
   "subject": "Environmental Studies",
   "teacher": "Mr. Sumit Ram"
  },
  "Friday-5": {
   "subject": "Functional English",
   "teacher": "Dr. Sana Asif"
  },
  "Friday-6": {
   "subject": "Data Analysis Using Excel",
   "teacher": "Ms. Tanya",
   "room": "Computer Lab 4",
   "building": "University Building",
   "isLab": true
  },
  "Saturday-1": {
   "subject": "Financial Accounting",
   "teacher": "Ms. Rina Kumari"
  },
  "Saturday-3": {
   "subject": "Foundation & Mentoring",
   "teacher": "Ms. Rina Kumari"
  },
  "Saturday-4": {
   "subject": "Activity",
   "teacher": "Ms. Rina Kumari"
  }
 },
 "M.Com-1": {
  "Monday-1": {
   "subject": "Working Capital Management",
   "teacher": "Dr. Ashok Kumar"
  },
  "Monday-2": {
   "subject": "Corporate Financial Reporting",
   "teacher": "Dr. Rachna Thakkar"
  },
  "Monday-4": {
   "subject": "Taxation",
   "teacher": "Ms. Priya Gupta"
  },
  "Monday-5": {
   "subject": "Statistics",
   "teacher": "Mr. Ajit Kumar"
  },
  "Tuesday-1": {
   "subject": "Excel LAB",
   "teacher": "Ms. Tracy J Reid"
  },
  "Tuesday-2": {
   "subject": "Taxation",
   "teacher": "Ms. Priya Gupta"
  },
  "Tuesday-3": {
   "subject": "Working Capital Management",
   "teacher": "Dr. Ashok Kumar"
  },
  "Tuesday-4": {
   "subject": "ECONOMICS",
   "teacher": "Mr. Bidyanand Choudhary"
  },
  "Tuesday-5": {
   "subject": "Corporate Financial Reporting",
   "teacher": "Dr. Rachna Thakkar"
  },
  "Wednesday-3": {
   "subject": "ECONOMICS",
   "teacher": "Mr. Bidyanand Choudhary"
  },
  "Wednesday-4": {
   "subject": "Taxation",
   "teacher": "Ms. Priya Gupta"
  },
  "Wednesday-5": {
   "subject": "Excel LAB",
   "teacher": "Ms. Tracy J Reid"
  },
  "Thursday-1": {
   "subject": "Statistics",
   "teacher": "Mr. Ajit Kumar"
  },
  "Thursday-2": {
   "subject": "Corporate Financial Reporting",
   "teacher": "Dr. Rachna Thakkar"
  },
  "Thursday-3": {
   "subject": "Taxation",
   "teacher": "Ms. Priya Gupta"
  },
  "Thursday-4": {
   "subject": "Working Capital Management",
   "teacher": "Dr. Ashok Kumar"
  },
  "Thursday-5": {
   "subject": "Excel",
   "teacher": "Ms. Tracy J Reid"
  },
  "Friday-1": {
   "subject": "Statistics",
   "teacher": "Mr. Ajit Kumar"
  },
  "Friday-2": {
   "subject": "ECONOMICS",
   "teacher": "Mr. Bidyanand Choudhary"
  },
  "Friday-3": {
   "subject": "Excel",
   "teacher": "Ms. Tracy J Reid"
  },
  "Friday-5": {
   "subject": "Working Capital Management",
   "teacher": "Dr. Ashok Kumar"
  },
  "Saturday-1": {
   "subject": "ECONOMICS",
   "teacher": "Mr. Bidyanand Choudhary"
  },
  "Saturday-2": {
   "subject": "Statistics",
   "teacher": "Mr. Ajit Kumar"
  },
  "Saturday-3": {
   "subject": "Corporate Financial Reporting",
   "teacher": "Dr. Rachna Thakkar"
  }
 },
 "B.Com-2 A": {
  "Monday-1": {
   "subject": "Functional Hindi",
   "teacher": "Fr. Edward Mendonca, SJ"
  },
  "Monday-2": {
   "subject": "Financial Statement Analysis",
   "teacher": "Dr. Rachna Thakkar"
  },
  "Monday-3": {
   "subject": "Forensic Acc.",
   "teacher": "Dr. Ashok Kumar"
  },
  "Monday-4": {
   "subject": "Personal Finance",
   "teacher": "Ms. Shweta Ranjan"
  },
  "Monday-5": {
   "subject": "Basics of Public Finance",
   "teacher": "Ms. Riya Mishra"
  },
  "Tuesday-1": {
   "subject": "Personal Finance",
   "teacher": "Ms. Shweta Ranjan"
  },
  "Tuesday-3": {
   "subject": "Digital Content Creation",
   "teacher": "Mr. Vikas Kumar"
  },
  "Tuesday-4": {
   "subject": "Financial Statement Analysis",
   "teacher": "Dr. Rachna Thakkar"
  },
  "Wednesday-1": {
   "subject": "Emotional Intelligence",
   "teacher": "Ms. Shilpa Sharma"
  },
  "Wednesday-2": {
   "subject": "Basics of Public Finance",
   "teacher": "Ms. Riya Mishra"
  },
  "Wednesday-3": {
   "subject": "Forensic Acc.",
   "teacher": "Dr. Ashok Kumar"
  },
  "Wednesday-4": {
   "subject": "Digital Content Creation",
   "teacher": "Mr. Vikas Kumar"
  },
  "Thursday-2": {
   "subject": "Financial Statement Analysis",
   "teacher": "Dr. Rachna Thakkar"
  },
  "Thursday-3": {
   "subject": "Basics of Public Finance",
   "teacher": "Ms. Riya Mishra"
  },
  "Thursday-4": {
   "subject": "Personal Finance",
   "teacher": "Ms. Shweta Ranjan"
  },
  "Thursday-5": {
   "subject": "Forensic Acc.",
   "teacher": "Dr. Ashok Kumar"
  },
  "Friday-1": {
   "subject": "Financial Statement Analysis",
   "teacher": "Dr. Rachna Thakkar"
  },
  "Friday-2": {
   "subject": "Emotional Intelligence",
   "teacher": "Ms. Shilpa Sharma"
  },
  "Friday-3": {
   "subject": "Functional Hindi",
   "teacher": "Ms. Fabiola Barla"
  },
  "Friday-4": {
   "subject": "Personal Finance",
   "teacher": "Ms. Shweta Ranjan"
  },
  "Friday-5": {
   "subject": "Digital Content Creation",
   "teacher": "Mr. Vikas Kumar"
  },
  "Saturday-1": {
   "subject": "Basics of Public Finance",
   "teacher": "Ms. Riya Mishra"
  },
  "Saturday-2": {
   "subject": "Forensic Acc.",
   "teacher": "Dr. Ashok Kumar"
  },
  "Saturday-3": {
   "subject": "Activity",
   "teacher": "Dr. Ashok Kumar"
  },
  "Saturday-4": {
   "subject": "Foundation & Mentoring",
   "teacher": "Dr. Ashok Kumar"
  }
 },
 "B.Com-2 B": {
  "Monday-1": {
   "subject": "Principles Of Life Insurance",
   "teacher": "Ms. Shweta Ranjan"
  },
  "Monday-2": {
   "subject": "Digital Content Creation",
   "teacher": "Ms. Priyanka Singh"
  },
  "Monday-3": {
   "subject": "Functional Hindi",
   "teacher": "Ms. Fabiola Barla"
  },
  "Tuesday-1": {
   "subject": "Principles and Practices of Banking",
   "teacher": "Mr. Ajit Kumar"
  },
  "Tuesday-2": {
   "subject": "Basics of Public Finance",
   "teacher": "Dr. Kalpana Kumari"
  },
  "Tuesday-4": {
   "subject": "Principles Of Life Insurance",
   "teacher": "Ms. Shweta Ranjan"
  },
  "Tuesday-5": {
   "subject": "Emotional Intelligence",
   "teacher": "Ms. Shilpa Sharma"
  },
  "Tuesday-6": {
   "subject": "Personal Finance",
   "teacher": "Ms. Tanya"
  },
  "Wednesday-1": {
   "subject": "Digital Content Creation",
   "teacher": "Ms. Priyanka Singh"
  },
  "Wednesday-3": {
   "subject": "Personal Finance",
   "teacher": "Ms. Tanya"
  },
  "Wednesday-4": {
   "subject": "Basics of Public Finance",
   "teacher": "Dr. Kalpana Kumari"
  },
  "Wednesday-5": {
   "subject": "Principles and Practices of Banking",
   "teacher": "Mr. Ajit Kumar"
  },
  "Thursday-1": {
   "subject": "Principles and Practices of Banking",
   "teacher": "Mr. Ajit Kumar"
  },
  "Thursday-2": {
   "subject": "Personal Finance",
   "teacher": "Ms. Tanya"
  },
  "Thursday-3": {
   "subject": "Principles Of Life Insurance",
   "teacher": "Ms. Shweta Ranjan"
  },
  "Thursday-4": {
   "subject": "Digital Content Creation",
   "teacher": "Ms. Priyanka Singh"
  },
  "Thursday-5": {
   "subject": "Emotional Intelligence",
   "teacher": "Ms. Shilpa Sharma"
  },
  "Friday-1": {
   "subject": "Personal Finance",
   "teacher": "Ms. Tanya"
  },
  "Friday-2": {
   "subject": "Principles and Practices of Banking",
   "teacher": "Mr. Ajit Kumar"
  },
  "Friday-4": {
   "subject": "Basics of Public Finance",
   "teacher": "Dr. Kalpana Kumari"
  },
  "Friday-5": {
   "subject": "Principles Of Life Insurance",
   "teacher": "Ms. Shweta Ranjan"
  },
  "Saturday-1": {
   "subject": "Basics of Public Finance",
   "teacher": "Dr. Kalpana Kumari"
  },
  "Saturday-2": {
   "subject": "Functional Hindi",
   "teacher": "Fr. Edward Mendonca, SJ"
  },
  "Saturday-3": {
   "subject": "Activity",
   "teacher": "Dr. Kalpana Kumari"
  },
  "Saturday-4": {
   "subject": "Foundation & Mentoring",
   "teacher": "Dr. Rachna Thakkar"
  }
 },
 "BCP-3": {
  "Monday-1": {
   "subject": "Principles and Practices of Banking",
   "teacher": "Ms. Tracy J Reid"
  },
  "Monday-2": {
   "subject": "Financial Institution Services and Market",
   "teacher": "Dr. Farhan Khalid"
  },
  "Monday-4": {
   "subject": "Principles and Practices of Banking",
   "teacher": "Ms. Tracy J Reid"
  },
  "Tuesday-1": {
   "subject": "Security Analysis & Portfolio Management",
   "teacher": "Ms. Priya Gupta"
  },
  "Tuesday-2": {
   "subject": "Financial Institution Services and Market",
   "teacher": "Dr. Farhan Khalid"
  },
  "Tuesday-4": {
   "subject": "Principles and Practices of Insurance",
   "teacher": "Dr. Ashok Kumar"
  },
  "Wednesday-1": {
   "subject": "Principles and Practices of Banking",
   "teacher": "Ms. Tracy J Reid"
  },
  "Wednesday-2": {
   "subject": "Placement Seminar",
   "teacher": ""
  },
  "Wednesday-4": {
   "subject": "Principles and Practices of Insurance",
   "teacher": "Dr. Ashok Kumar"
  },
  "Thursday-1": {
   "subject": "Principles and Practices of Insurance",
   "teacher": "Dr. Ashok Kumar"
  },
  "Thursday-3": {
   "subject": "Financial Institution Services and Market",
   "teacher": "Dr. Farhan Khalid"
  },
  "Thursday-4": {
   "subject": "Security Analysis & Portfolio Management",
   "teacher": "Ms. Priya Gupta"
  },
  "Friday-1": {
   "subject": "Security Analysis & Portfolio Management",
   "teacher": "Ms. Priya Gupta"
  },
  "Friday-2": {
   "subject": "Principles and Practices of Insurance",
   "teacher": "Dr. Ashok Kumar"
  },
  "Friday-3": {
   "subject": "Financial Institution Services and Market",
   "teacher": "Dr. Farhan Khalid"
  },
  "Saturday-1": {
   "subject": "Principles and Practices of Banking",
   "teacher": "Ms. Tracy J Reid"
  },
  "Saturday-2": {
   "subject": "Security Analysis & Portfolio Management",
   "teacher": "Ms. Priya Gupta"
  },
  "Saturday-3": {
   "subject": "Activity",
   "teacher": "Ms. Tracy J Reid"
  },
  "Saturday-4": {
   "subject": "Foundation & Mentoring",
   "teacher": "Ms. Priya Gupta"
  }
 },
 "BBA-1 A": {
  "Monday-1": {
   "subject": "Functional English",
   "teacher": "Dr. Sameer Hasan"
  },
  "Monday-2": {
   "subject": "Business Statistics And Logic I",
   "teacher": "Dr. Manish Kumar"
  },
  "Monday-3": {
   "subject": "Fundamentals Of Digital Fluency (T)",
   "teacher": "Dr. Piyush Verma"
  },
  "Monday-4": {
   "subject": "Indian Knowledge System (Iks): Culture, Civilization & Vision",
   "teacher": "Dr. Somprity"
  },
  "Tuesday-1": {
   "subject": "Indian Knowledge System (Iks): Culture, Civilization & Vision",
   "teacher": "Dr. Somprity"
  },
  "Tuesday-2": {
   "subject": "Corporate Citizenship",
   "teacher": "Ms. Neha Pradhan"
  },
  "Tuesday-3": {
   "subject": "Principles Of Management",
   "teacher": "Dr. Piyush R Sahay"
  },
  "Tuesday-5": {
   "subject": "Fundamentals Of Accounting",
   "teacher": "Ms. Rina Kumari"
  },
  "Wednesday-1": {
   "subject": "Fundamentals Of Digital Fluency (T)",
   "teacher": "Dr. Piyush Verma"
  },
  "Wednesday-2": {
   "subject": "Business Statistics And Logic I",
   "teacher": "Dr. Manish Kumar"
  },
  "Wednesday-4": {
   "subject": "Principles Of Management",
   "teacher": "Dr. Piyush R Sahay"
  },
  "Wednesday-5": {
   "subject": "Fundamentals Of Accounting",
   "teacher": "Ms. Rina Kumari"
  },
  "Thursday-1": {
   "subject": "Fundamental Of Digital Fluency LAB",
   "teacher": "Dr. Piyush Verma",
   "room": "Computer Lab 4",
   "building": "University Building",
   "isLab": true
  },
  "Thursday-2": {
   "subject": "Principles Of Management",
   "teacher": "Dr. Piyush R Sahay"
  },
  "Thursday-3": {
   "subject": "Functional English",
   "teacher": "Dr. Sameer Hasan"
  },
  "Thursday-4": {
   "subject": "Fundamentals Of Accounting",
   "teacher": "Ms. Rina Kumari"
  },
  "Friday-1": {
   "subject": "Business Statistics And Logic I",
   "teacher": "Dr. Manish Kumar"
  },
  "Friday-2": {
   "subject": "Principles Of Management",
   "teacher": "Dr. Piyush R Sahay"
  },
  "Friday-3": {
   "subject": "Fundamentals Of Accounting",
   "teacher": "Ms. Rina Kumari"
  },
  "Friday-4": {
   "subject": "Corporate Citizenship",
   "teacher": "Ms. Neha Pradhan"
  },
  "Friday-5": {
   "subject": "Fundamental Of Digital Fluency LAB",
   "teacher": "Dr. Piyush Verma",
   "room": "Computer Lab 4",
   "building": "University Building",
   "isLab": true
  },
  "Saturday-1": {
   "subject": "Business Statistics And Logic I",
   "teacher": "Dr. Manish Kumar"
  },
  "Saturday-2": {
   "subject": "Corporate Citizenship",
   "teacher": "Ms. Neha Pradhan"
  },
  "Saturday-3": {
   "subject": "Foundation & Mentoring",
   "teacher": "Ms. Shilpa Sharma"
  },
  "Saturday-4": {
   "subject": "Activity",
   "teacher": "Ms. Neha Pradhan"
  }
 },
 "BBA-1 B": {
  "Monday-1": {
   "subject": "Corporate Citizenship",
   "teacher": "Dr. Anas Rayees"
  },
  "Monday-2": {
   "subject": "Indian Knowledge System (Iks): Culture, Civilization & Vision",
   "teacher": "Mr. Abhishek Anand"
  },
  "Monday-3": {
   "subject": "Fundamentals Of Accounting",
   "teacher": "Ms. Tanya"
  },
  "Monday-4": {
   "subject": "Business Statistics And Logic I",
   "teacher": "Dr. Manish Kumar"
  },
  "Tuesday-1": {
   "subject": "Functional English",
   "teacher": "Dr. Sameer Hasan"
  },
  "Tuesday-2": {
   "subject": "Principles Of Management",
   "teacher": "Dr. Jyotsna Rai"
  },
  "Tuesday-3": {
   "subject": "Business Statistics And Logic I",
   "teacher": "Dr. Manish Kumar"
  },
  "Tuesday-4": {
   "subject": "Corporate Citizenship",
   "teacher": "Dr. Anas Rayees"
  },
  "Wednesday-1": {
   "subject": "Fundamentals Of Accounting",
   "teacher": "Ms. Tanya"
  },
  "Wednesday-2": {
   "subject": "Fundamentals Of Digital Fluency (T)",
   "teacher": "Ms. Vandana Verma"
  },
  "Wednesday-3": {
   "subject": "Principles Of Management",
   "teacher": "Dr. Jyotsna Rai"
  },
  "Wednesday-5": {
   "subject": "Indian Knowledge System (Iks): Culture, Civilization & Vision",
   "teacher": "Mr. Abhishek Anand"
  },
  "Thursday-1": {
   "subject": "Corporate Citizenship",
   "teacher": "Dr. Anas Rayees"
  },
  "Thursday-2": {
   "subject": "Principles Of Management",
   "teacher": "Dr. Jyotsna Rai"
  },
  "Thursday-3": {
   "subject": "Fundamentals Of Accounting",
   "teacher": "Ms. Tanya"
  },
  "Thursday-4": {
   "subject": "Business Statistics And Logic I",
   "teacher": "Dr. Manish Kumar"
  },
  "Friday-1": {
   "subject": "Fundamentals Of Digital Fluency (T)",
   "teacher": "Ms. Vandana Verma"
  },
  "Friday-2": {
   "subject": "Fundamental Of Digital Fluency LAB",
   "teacher": "Ms. Sonam Kumari",
   "room": "Computer Lab 4",
   "building": "University Building",
   "isLab": true
  },
  "Friday-3": {
   "subject": "Functional English",
   "teacher": "Dr. Sameer Hasan"
  },
  "Friday-5": {
   "subject": "Fundamentals Of Accounting",
   "teacher": "Ms. Tanya"
  },
  "Friday-6": {
   "subject": "Business Statistics And Logic I",
   "teacher": "Dr. Manish Kumar"
  },
  "Saturday-1": {
   "subject": "Fundamental Of Digital Fluency LAB",
   "teacher": "Ms. Sonam Kumari",
   "room": "Computer Lab 4",
   "building": "University Building",
   "isLab": true
  },
  "Saturday-2": {
   "subject": "Principles Of Management",
   "teacher": "Dr. Jyotsna Rai"
  },
  "Saturday-3": {
   "subject": "Foundation & Mentoring",
   "teacher": "Ms. Tanya"
  },
  "Saturday-4": {
   "subject": "Activity",
   "teacher": "Dr. Sameer Hasan"
  }
 },
 "BBA-1 C": {
  "Monday-1": {
   "subject": "Indian Knowledge System (Iks): Culture, Civilization & Vision",
   "teacher": "Dr. Somprity"
  },
  "Monday-2": {
   "subject": "Principles Of Management",
   "teacher": "Dr. Anas Rayees"
  },
  "Monday-3": {
   "subject": "Fundamentals Of Accounting",
   "teacher": "Ms. Tracy J Reid"
  },
  "Monday-4": {
   "subject": "Business Statistics And Logic I",
   "teacher": "Mr. Ajit Kumar"
  },
  "Tuesday-1": {
   "subject": "Functional English",
   "teacher": "Dr. Archana Sinha"
  },
  "Tuesday-2": {
   "subject": "Principles Of Management",
   "teacher": "Dr. Anas Rayees"
  },
  "Tuesday-3": {
   "subject": "Fundamentals Of Accounting",
   "teacher": "Ms. Tracy J Reid"
  },
  "Tuesday-4": {
   "subject": "Corporate Citizenship",
   "teacher": "Dr. Piyush R Sahay"
  },
  "Wednesday-1": {
   "subject": "Principles Of Management",
   "teacher": "Dr. Anas Rayees"
  },
  "Wednesday-2": {
   "subject": "Fundamentals Of Accounting",
   "teacher": "Ms. Tracy J Reid"
  },
  "Wednesday-3": {
   "subject": "Business Statistics And Logic I",
   "teacher": "Mr. Ajit Kumar"
  },
  "Wednesday-4": {
   "subject": "Functional English",
   "teacher": "Dr. Archana Sinha"
  },
  "Wednesday-5": {
   "subject": "Fundamental Of Digital Fluency LAB",
   "teacher": "Ms. Kumari Sneha",
   "room": "Computer Lab 4",
   "building": "University Building",
   "isLab": true
  },
  "Thursday-1": {
   "subject": "Corporate Citizenship",
   "teacher": "Dr. Piyush R Sahay"
  },
  "Thursday-2": {
   "subject": "Business Statistics And Logic I",
   "teacher": "Mr. Ajit Kumar"
  },
  "Thursday-3": {
   "subject": "Fundamentals Of Digital Fluency (T)",
   "teacher": "Ms. Kumari Sneha"
  },
  "Friday-1": {
   "subject": "Fundamental Of Digital Fluency LAB",
   "teacher": "Ms. Kumari Sneha",
   "room": "Computer Lab 4",
   "building": "University Building",
   "isLab": true
  },
  "Friday-2": {
   "subject": "Fundamentals Of Accounting",
   "teacher": "Ms. Tracy J Reid"
  },
  "Friday-3": {
   "subject": "Corporate Citizenship",
   "teacher": "Dr. Piyush R Sahay"
  },
  "Friday-4": {
   "subject": "Business Statistics And Logic I",
   "teacher": "Mr. Ajit Kumar"
  },
  "Friday-5": {
   "subject": "Fundamentals Of Digital Fluency (T)",
   "teacher": "Ms. Kumari Sneha"
  },
  "Saturday-1": {
   "subject": "Indian Knowledge System (Iks): Culture, Civilization & Vision",
   "teacher": "Dr. Somprity"
  },
  "Saturday-2": {
   "subject": "Principles Of Management",
   "teacher": "Dr. Anas Rayees"
  },
  "Saturday-3": {
   "subject": "Foundation & Mentoring",
   "teacher": "Dr. Somprity"
  },
  "Saturday-4": {
   "subject": "Activity",
   "teacher": "Dr. Anas Rayees / Mr. Ajit Kumar"
  }
 },
 "BBA-1 D": {
  "Monday-1": {
   "subject": "Fundamentals Of Digital Fluency (T)",
   "teacher": "Dr. Supriya Shree"
  },
  "Monday-2": {
   "subject": "Fundamentals Of Accounting",
   "teacher": "Ms. Shweta Ranjan"
  },
  "Monday-3": {
   "subject": "Corporate Citizenship",
   "teacher": "Dr. Jyotsna Rai"
  },
  "Monday-4": {
   "subject": "Principles Of Management",
   "teacher": "Dr. Upasana"
  },
  "Monday-5": {
   "subject": "Fundamental Of Digital Fluency LAB",
   "teacher": "Dr. Supriya Shree",
   "room": "Computer Lab 4",
   "building": "University Building",
   "isLab": true
  },
  "Tuesday-1": {
   "subject": "Corporate Citizenship",
   "teacher": "Dr. Jyotsna Rai"
  },
  "Tuesday-2": {
   "subject": "Business Statistics And Logic I",
   "teacher": "Mr. Ajit Kumar"
  },
  "Tuesday-3": {
   "subject": "Fundamentals Of Accounting",
   "teacher": "Ms. Shweta Ranjan"
  },
  "Tuesday-5": {
   "subject": "Functional English",
   "teacher": "Dr. Sameer Hasan"
  },
  "Tuesday-6": {
   "subject": "Indian Knowledge System (Iks): Culture, Civilization & Vision",
   "teacher": "Dr. Archana Sinha"
  },
  "Wednesday-1": {
   "subject": "Business Statistics And Logic I",
   "teacher": "Mr. Ajit Kumar"
  },
  "Wednesday-2": {
   "subject": "Fundamentals Of Accounting",
   "teacher": "Ms. Shweta Ranjan"
  },
  "Wednesday-3": {
   "subject": "Principles Of Management",
   "teacher": "Dr. Upasana"
  },
  "Wednesday-4": {
   "subject": "Corporate Citizenship",
   "teacher": "Dr. Jyotsna Rai"
  },
  "Thursday-1": {
   "subject": "Indian Knowledge System (Iks): Culture, Civilization & Vision",
   "teacher": "Dr. Archana Sinha"
  },
  "Thursday-2": {
   "subject": "Principles Of Management",
   "teacher": "Dr. Upasana"
  },
  "Thursday-4": {
   "subject": "Business Statistics And Logic I",
   "teacher": "Mr. Ajit Kumar"
  },
  "Thursday-5": {
   "subject": "Fundamental Of Digital Fluency LAB",
   "teacher": "Dr. Supriya Shree",
   "room": "Computer Lab 4",
   "building": "University Building",
   "isLab": true
  },
  "Friday-1": {
   "subject": "Fundamentals Of Accounting",
   "teacher": "Ms. Shweta Ranjan"
  },
  "Friday-3": {
   "subject": "Principles Of Management",
   "teacher": "Dr. Upasana"
  },
  "Friday-4": {
   "subject": "Fundamentals Of Digital Fluency (T)",
   "teacher": "Dr. Supriya Shree"
  },
  "Saturday-1": {
   "subject": "Functional English",
   "teacher": "Dr. Sameer Hasan"
  },
  "Saturday-2": {
   "subject": "Business Statistics And Logic I",
   "teacher": "Mr. Ajit Kumar"
  },
  "Saturday-3": {
   "subject": "Foundation & Mentoring",
   "teacher": "Ms. Shweta Ranjan"
  },
  "Saturday-4": {
   "subject": "Activity",
   "teacher": "Ms. Shweta Ranjan"
  }
 },
 "BBA-1 E": {
  "Monday-1": {
   "subject": "Principles Of Management",
   "teacher": "Ms. Neha Pradhan"
  },
  "Monday-2": {
   "subject": "Fundamentals Of Digital Fluency (T)",
   "teacher": "Mr. Raju Kumar",
   "room": "Computer Lab 4",
   "building": "University Building",
   "isLab": true
  },
  "Monday-3": {
   "subject": "Business Statistics And Logic I",
   "teacher": "Dr. Manish Kumar"
  },
  "Monday-4": {
   "subject": "Fundamental Of Digital Fluency LAB",
   "teacher": "Mr. Raju Kumar",
   "room": "Computer Lab 4",
   "building": "University Building",
   "isLab": true
  },
  "Monday-5": {
   "subject": "Principles Of Management",
   "teacher": "Ms. Neha Pradhan"
  },
  "Tuesday-1": {
   "subject": "Fundamentals Of Accounting",
   "teacher": "Ms. Tanya"
  },
  "Tuesday-2": {
   "subject": "Fundamental Of Digital Fluency LAB",
   "teacher": "Mr. Raju Kumar",
   "room": "Computer Lab 4",
   "building": "University Building",
   "isLab": true
  },
  "Tuesday-3": {
   "subject": "Indian Knowledge System (Iks): Culture, Civilization & Vision",
   "teacher": "Mr. Abhishek Anand"
  },
  "Tuesday-4": {
   "subject": "Business Statistics And Logic I",
   "teacher": "Dr. Manish Kumar"
  },
  "Tuesday-5": {
   "subject": "Corporate Citizenship",
   "teacher": "Dr. Anas Rayees"
  },
  "Wednesday-1": {
   "subject": "Principles Of Management",
   "teacher": "Ms. Neha Pradhan"
  },
  "Wednesday-2": {
   "subject": "Corporate Citizenship",
   "teacher": "Dr. Anas Rayees"
  },
  "Wednesday-4": {
   "subject": "Fundamentals Of Accounting",
   "teacher": "Ms. Tanya"
  },
  "Wednesday-5": {
   "subject": "Business Statistics And Logic I",
   "teacher": "Dr. Manish Kumar"
  },
  "Thursday-1": {
   "subject": "Functional English",
   "teacher": "Sr. Dr. Grace, SCSC"
  },
  "Thursday-2": {
   "subject": "Fundamentals Of Digital Fluency (T)",
   "teacher": "Mr. Raju Kumar",
   "room": "Computer Lab 4",
   "building": "University Building",
   "isLab": true
  },
  "Thursday-3": {
   "subject": "Business Statistics And Logic I",
   "teacher": "Dr. Manish Kumar"
  },
  "Thursday-4": {
   "subject": "Fundamentals Of Accounting",
   "teacher": "Ms. Tanya"
  },
  "Friday-1": {
   "subject": "Corporate Citizenship",
   "teacher": "Dr. Anas Rayees"
  },
  "Friday-2": {
   "subject": "Functional English",
   "teacher": "Sr. Dr. Grace, SCSC"
  },
  "Friday-4": {
   "subject": "Fundamentals Of Accounting",
   "teacher": "Ms. Tanya"
  },
  "Saturday-1": {
   "subject": "Principles Of Management",
   "teacher": "Ms. Neha Pradhan"
  },
  "Saturday-2": {
   "subject": "Indian Knowledge System (Iks): Culture, Civilization & Vision",
   "teacher": "Mr. Abhishek Anand"
  },
  "Saturday-3": {
   "subject": "Foundation & Mentoring",
   "teacher": "Dr. Manish Kumar"
  },
  "Saturday-4": {
   "subject": "Activity",
   "teacher": "Ms. Tanya"
  }
 },
 "BBA-1 F": {
  "Monday-1": {
   "subject": "Principles Of Management",
   "teacher": "Mr. Arindam Roy"
  },
  "Monday-2": {
   "subject": "Indian Knowledge System (Iks): Culture, Civilization & Vision",
   "teacher": "Dr. Archana Sinha"
  },
  "Monday-3": {
   "subject": "Business Statistics And Logic I",
   "teacher": "Fr. Dr. Sherry George, SJ"
  },
  "Monday-4": {
   "subject": "Corporate Citizenship",
   "teacher": "Dr. Shilpi Kavita"
  },
  "Tuesday-1": {
   "subject": "Fundamental Of Digital Fluency LAB",
   "teacher": "Mr. Raju Kumar",
   "room": "Computer Lab 4",
   "building": "University Building",
   "isLab": true
  },
  "Tuesday-2": {
   "subject": "Functional English",
   "teacher": "Sr. Dr. Grace, SCSC"
  },
  "Tuesday-3": {
   "subject": "Business Statistics And Logic I",
   "teacher": "Fr. Dr. Sherry George, SJ"
  },
  "Wednesday-1": {
   "subject": "Fundamentals Of Accounting",
   "teacher": "Ms. Shweta Ranjan"
  },
  "Wednesday-2": {
   "subject": "Corporate Citizenship",
   "teacher": "Dr. Shilpi Kavita"
  },
  "Wednesday-3": {
   "subject": "Business Statistics And Logic I",
   "teacher": "Fr. Dr. Sherry George, SJ"
  },
  "Wednesday-4": {
   "subject": "Functional English",
   "teacher": "Sr. Dr. Grace, SCSC"
  },
  "Wednesday-5": {
   "subject": "Principles Of Management",
   "teacher": "Mr. Arindam Roy"
  },
  "Thursday-1": {
   "subject": "Fundamentals Of Accounting",
   "teacher": "Ms. Shweta Ranjan"
  },
  "Thursday-2": {
   "subject": "Corporate Citizenship",
   "teacher": "Dr. Shilpi Kavita"
  },
  "Thursday-3": {
   "subject": "Business Statistics And Logic I",
   "teacher": "Fr. Dr. Sherry George, SJ"
  },
  "Thursday-4": {
   "subject": "Fundamentals Of Digital Fluency (T)",
   "teacher": "Mr. Raju Kumar",
   "room": "Computer Lab 4",
   "building": "University Building",
   "isLab": true
  },
  "Thursday-5": {
   "subject": "Principles Of Management",
   "teacher": "Mr. Arindam Roy"
  },
  "Friday-1": {
   "subject": "Principles Of Management",
   "teacher": "Mr. Arindam Roy"
  },
  "Friday-2": {
   "subject": "Fundamentals Of Accounting",
   "teacher": "Ms. Shweta Ranjan"
  },
  "Friday-3": {
   "subject": "Indian Knowledge System (Iks): Culture, Civilization & Vision",
   "teacher": "Dr. Archana Sinha"
  },
  "Friday-4": {
   "subject": "Fundamental Of Digital Fluency LAB",
   "teacher": "Mr. Raju Kumar",
   "room": "Computer Lab 4",
   "building": "University Building",
   "isLab": true
  },
  "Saturday-1": {
   "subject": "Fundamentals Of Accounting",
   "teacher": "Ms. Shweta Ranjan"
  },
  "Saturday-2": {
   "subject": "Fundamentals Of Digital Fluency (T)",
   "teacher": "Mr. Raju Kumar",
   "room": "Computer Lab 4",
   "building": "University Building",
   "isLab": true
  },
  "Saturday-3": {
   "subject": "Foundation & Mentoring",
   "teacher": "Dr. Sameer Hasan"
  },
  "Saturday-4": {
   "subject": "Activity",
   "teacher": "Mr. Raju Kumar"
  }
 },
 "BBA-2 A": {
  "Monday-1": {
   "subject": "Business Communication",
   "teacher": "Sr. Dr. Grace, SCSC"
  },
  "Monday-2": {
   "subject": "Management Information System (Mis) For Business",
   "teacher": "Ms. Vandana Verma"
  },
  "Monday-3": {
   "subject": "Business Environment And Public Policy",
   "teacher": "Dr. Anas Rayees"
  },
  "Monday-4": {
   "subject": "Human Resource Management",
   "teacher": "Dr. Jyotsna Rai"
  },
  "Monday-5": {
   "subject": "Legal And Ethical Issues In Business",
   "teacher": "Mr. Arindam Roy"
  },
  "Monday-6": {
   "subject": "Emotional Intelligence",
   "teacher": "Mr. Abhishek Anand"
  },
  "Tuesday-1": {
   "subject": "Basics of Public Finance",
   "teacher": "Mr. Bidyanand Choudhary"
  },
  "Tuesday-3": {
   "subject": "Management Information System (Mis) For Business",
   "teacher": "Ms. Vandana Verma"
  },
  "Tuesday-4": {
   "subject": "Functional Hindi",
   "teacher": "Ms. Fabiola Barla"
  },
  "Tuesday-5": {
   "subject": "Legal And Ethical Issues In Business",
   "teacher": "Mr. Arindam Roy"
  },
  "Tuesday-6": {
   "subject": "Business Environment And Public Policy",
   "teacher": "Dr. Anas Rayees"
  },
  "Wednesday-1": {
   "subject": "Human Resource Management",
   "teacher": "Dr. Jyotsna Rai"
  },
  "Wednesday-2": {
   "subject": "Business Communication",
   "teacher": "Sr. Dr. Grace, SCSC"
  },
  "Wednesday-3": {
   "subject": "Legal And Ethical Issues In Business",
   "teacher": "Mr. Arindam Roy"
  },
  "Wednesday-4": {
   "subject": "Basics of Public Finance",
   "teacher": "Mr. Bidyanand Choudhary"
  },
  "Thursday-1": {
   "subject": "Legal And Ethical Issues In Business",
   "teacher": "Mr. Arindam Roy"
  },
  "Thursday-2": {
   "subject": "Business Communication",
   "teacher": "Sr. Dr. Grace, SCSC"
  },
  "Thursday-4": {
   "subject": "Management Information System (Mis) For Business",
   "teacher": "Ms. Vandana Verma"
  },
  "Thursday-5": {
   "subject": "Human Resource Management",
   "teacher": "Dr. Jyotsna Rai"
  },
  "Thursday-6": {
   "subject": "Business Environment And Public Policy",
   "teacher": "Dr. Anas Rayees"
  },
  "Friday-1": {
   "subject": "Functional Hindi",
   "teacher": "Fr. Edward Mendonca, SJ"
  },
  "Friday-2": {
   "subject": "Basics of Public Finance",
   "teacher": "Mr. Bidyanand Choudhary"
  },
  "Friday-3": {
   "subject": "Business Environment And Public Policy",
   "teacher": "Dr. Anas Rayees"
  },
  "Friday-5": {
   "subject": "Emotional Intelligence",
   "teacher": "Mr. Abhishek Anand"
  },
  "Saturday-1": {
   "subject": "Human Resource Management",
   "teacher": "Dr. Jyotsna Rai"
  },
  "Saturday-2": {
   "subject": "Basics of Public Finance",
   "teacher": "Mr. Bidyanand Choudhary"
  },
  "Saturday-3": {
   "subject": "Activity",
   "teacher": "Sr. Dr. Grace, SCSC"
  },
  "Saturday-4": {
   "subject": "Foundation & Mentoring",
   "teacher": "Ms. Tracy J Reid"
  }
 },
 "BBA-2 B": {
  "Monday-1": {
   "subject": "Basics of Public Finance",
   "teacher": "Ms. Riya Mishra"
  },
  "Monday-2": {
   "subject": "Legal And Ethical Issues In Business",
   "teacher": "Dr. Jyotsna Rai"
  },
  "Monday-3": {
   "subject": "Emotional Intelligence",
   "teacher": "Dr. Anurag Ambasta"
  },
  "Monday-4": {
   "subject": "Human Resource Management",
   "teacher": "Dr. Piyush R Sahay"
  },
  "Tuesday-1": {
   "subject": "Business Environment And Public Policy",
   "teacher": "Dr. Anas Rayees"
  },
  "Tuesday-2": {
   "subject": "Human Resource Management",
   "teacher": "Dr. Piyush R Sahay"
  },
  "Tuesday-3": {
   "subject": "Functional Hindi",
   "teacher": "Ms. Fabiola Barla"
  },
  "Tuesday-5": {
   "subject": "Basics of Public Finance",
   "teacher": "Ms. Riya Mishra"
  },
  "Wednesday-1": {
   "subject": "Business Communication",
   "teacher": "Dr. Anurag Ambasta"
  },
  "Wednesday-2": {
   "subject": "Legal And Ethical Issues In Business",
   "teacher": "Dr. Jyotsna Rai"
  },
  "Wednesday-3": {
   "subject": "Emotional Intelligence",
   "teacher": "Dr. Anurag Ambasta"
  },
  "Wednesday-4": {
   "subject": "Business Environment And Public Policy",
   "teacher": "Dr. Anas Rayees"
  },
  "Wednesday-5": {
   "subject": "Management Information System (Mis) For Business",
   "teacher": "Ms. Neha Pradhan"
  },
  "Thursday-1": {
   "subject": "Management Information System (Mis) For Business",
   "teacher": "Ms. Neha Pradhan"
  },
  "Thursday-2": {
   "subject": "Business Communication",
   "teacher": "Dr. Anurag Ambasta"
  },
  "Thursday-3": {
   "subject": "Business Environment And Public Policy",
   "teacher": "Dr. Anas Rayees"
  },
  "Thursday-4": {
   "subject": "Legal And Ethical Issues In Business",
   "teacher": "Dr. Jyotsna Rai"
  },
  "Thursday-5": {
   "subject": "Human Resource Management",
   "teacher": "Dr. Piyush R Sahay"
  },
  "Thursday-6": {
   "subject": "Basics of Public Finance",
   "teacher": "Ms. Riya Mishra"
  },
  "Friday-1": {
   "subject": "Legal And Ethical Issues In Business",
   "teacher": "Dr. Jyotsna Rai"
  },
  "Friday-2": {
   "subject": "Business Communication",
   "teacher": "Dr. Anurag Ambasta"
  },
  "Friday-3": {
   "subject": "Management Information System (Mis) For Business",
   "teacher": "Ms. Neha Pradhan"
  },
  "Friday-4": {
   "subject": "Basics of Public Finance",
   "teacher": "Ms. Riya Mishra"
  },
  "Friday-6": {
   "subject": "Business Environment And Public Policy",
   "teacher": "Dr. Anas Rayees"
  },
  "Saturday-1": {
   "subject": "Functional Hindi",
   "teacher": "Fr. Edward Mendonca, SJ"
  },
  "Saturday-2": {
   "subject": "Human Resource Management",
   "teacher": "Dr. Piyush R Sahay"
  },
  "Saturday-3": {
   "subject": "Activity",
   "teacher": "Dr. Jyotsna Rai"
  },
  "Saturday-4": {
   "subject": "Foundation & Mentoring",
   "teacher": "Dr. Upasana"
  }
 },
 "BBA-2 C": {
  "Monday-1": {
   "subject": "Human Resource Management",
   "teacher": "Ms. Shilpa Sharma"
  },
  "Monday-2": {
   "subject": "Business Communication",
   "teacher": "Dr. Sameer Hasan"
  },
  "Monday-3": {
   "subject": "Basics of Public Finance",
   "teacher": "Mr. Bidyanand Choudhary"
  },
  "Monday-4": {
   "subject": "Emotional Intelligence",
   "teacher": "Dr. Sana Asif"
  },
  "Monday-5": {
   "subject": "Management Information System (Mis) For Business",
   "teacher": "Dr. Mukesh Kumar"
  },
  "Tuesday-1": {
   "subject": "Human Resource Management",
   "teacher": "Ms. Shilpa Sharma"
  },
  "Tuesday-2": {
   "subject": "Business Environment And Public Policy",
   "teacher": "Dr. Upasana"
  },
  "Tuesday-3": {
   "subject": "Basics of Public Finance",
   "teacher": "Mr. Bidyanand Choudhary"
  },
  "Tuesday-4": {
   "subject": "Business Communication",
   "teacher": "Dr. Sameer Hasan"
  },
  "Tuesday-5": {
   "subject": "Emotional Intelligence",
   "teacher": "Dr. Sana Asif"
  },
  "Wednesday-1": {
   "subject": "Business Environment And Public Policy",
   "teacher": "Dr. Upasana"
  },
  "Wednesday-2": {
   "subject": "Basics of Public Finance",
   "teacher": "Mr. Bidyanand Choudhary"
  },
  "Wednesday-4": {
   "subject": "Functional Hindi",
   "teacher": "Ms. Fabiola Barla"
  },
  "Wednesday-5": {
   "subject": "Legal And Ethical Issues In Business",
   "teacher": "Dr. Anas Rayees"
  },
  "Thursday-1": {
   "subject": "Functional Hindi",
   "teacher": "Fr. Edward Mendonca, SJ"
  },
  "Thursday-2": {
   "subject": "Management Information System (Mis) For Business",
   "teacher": "Dr. Mukesh Kumar"
  },
  "Thursday-3": {
   "subject": "Human Resource Management",
   "teacher": "Ms. Shilpa Sharma"
  },
  "Thursday-4": {
   "subject": "Legal And Ethical Issues In Business",
   "teacher": "Dr. Anas Rayees"
  },
  "Thursday-5": {
   "subject": "Business Environment And Public Policy",
   "teacher": "Dr. Upasana"
  },
  "Thursday-6": {
   "subject": "Business Communication",
   "teacher": "Dr. Sameer Hasan"
  },
  "Friday-1": {
   "subject": "Basics of Public Finance",
   "teacher": "Mr. Bidyanand Choudhary"
  },
  "Friday-2": {
   "subject": "Business Environment And Public Policy",
   "teacher": "Dr. Upasana"
  },
  "Friday-4": {
   "subject": "Legal And Ethical Issues In Business",
   "teacher": "Dr. Anas Rayees"
  },
  "Friday-5": {
   "subject": "Human Resource Management",
   "teacher": "Ms. Shilpa Sharma"
  },
  "Saturday-1": {
   "subject": "Legal And Ethical Issues In Business",
   "teacher": "Dr. Anas Rayees"
  },
  "Saturday-2": {
   "subject": "Management Information System (Mis) For Business",
   "teacher": "Dr. Mukesh Kumar"
  },
  "Saturday-3": {
   "subject": "Activity",
   "teacher": "Dr. Mukesh Kumar"
  },
  "Saturday-4": {
   "subject": "Foundation & Mentoring",
   "teacher": "Mr. Arindam Roy"
  }
 },
 "BBA-2 D": {
  "Monday-1": {
   "subject": "Legal And Ethical Issues In Business",
   "teacher": "Dr. Upasana"
  },
  "Monday-2": {
   "subject": "Functional Hindi",
   "teacher": "Fr. Edward Mendonca, SJ"
  },
  "Monday-3": {
   "subject": "Human Resource Management",
   "teacher": "Ms. Shilpa Sharma"
  },
  "Monday-4": {
   "subject": "Business Communication",
   "teacher": "Dr. Sameer Hasan"
  },
  "Tuesday-1": {
   "subject": "Management Information System (Mis) For Business",
   "teacher": "Ms. Neha Pradhan"
  },
  "Tuesday-2": {
   "subject": "Human Resource Management",
   "teacher": "Ms. Shilpa Sharma"
  },
  "Tuesday-4": {
   "subject": "Business Environment And Public Policy",
   "teacher": "Mr. Arindam Roy"
  },
  "Tuesday-5": {
   "subject": "Basics of Public Finance",
   "teacher": "Mr. Bidyanand Choudhary"
  },
  "Tuesday-6": {
   "subject": "Legal And Ethical Issues In Business",
   "teacher": "Dr. Upasana"
  },
  "Wednesday-1": {
   "subject": "Business Environment And Public Policy",
   "teacher": "Mr. Arindam Roy"
  },
  "Wednesday-2": {
   "subject": "Management Information System (Mis) For Business",
   "teacher": "Ms. Neha Pradhan"
  },
  "Wednesday-3": {
   "subject": "Basics of Public Finance",
   "teacher": "Mr. Bidyanand Choudhary"
  },
  "Wednesday-4": {
   "subject": "Emotional Intelligence",
   "teacher": "Dr. Sana Asif"
  },
  "Wednesday-5": {
   "subject": "Human Resource Management",
   "teacher": "Ms. Shilpa Sharma"
  },
  "Thursday-1": {
   "subject": "Basics of Public Finance",
   "teacher": "Mr. Bidyanand Choudhary"
  },
  "Thursday-3": {
   "subject": "Management Information System (Mis) For Business",
   "teacher": "Ms. Neha Pradhan"
  },
  "Thursday-4": {
   "subject": "Functional Hindi",
   "teacher": "Ms. Fabiola Barla"
  },
  "Thursday-5": {
   "subject": "Business Communication",
   "teacher": "Dr. Sameer Hasan"
  },
  "Thursday-6": {
   "subject": "Emotional Intelligence",
   "teacher": "Dr. Sana Asif"
  },
  "Friday-1": {
   "subject": "Human Resource Management",
   "teacher": "Ms. Shilpa Sharma"
  },
  "Friday-2": {
   "subject": "Business Communication",
   "teacher": "Dr. Sameer Hasan"
  },
  "Friday-3": {
   "subject": "Basics of Public Finance",
   "teacher": "Mr. Bidyanand Choudhary"
  },
  "Friday-4": {
   "subject": "Legal And Ethical Issues In Business",
   "teacher": "Dr. Upasana"
  },
  "Friday-5": {
   "subject": "Business Environment And Public Policy",
   "teacher": "Mr. Arindam Roy"
  },
  "Saturday-1": {
   "subject": "Business Environment And Public Policy",
   "teacher": "Mr. Arindam Roy"
  },
  "Saturday-2": {
   "subject": "Legal And Ethical Issues In Business",
   "teacher": "Dr. Upasana"
  },
  "Saturday-3": {
   "subject": "Activity",
   "teacher": "Mr. Arindam Roy"
  },
  "Saturday-4": {
   "subject": "Foundation & Mentoring",
   "teacher": "Dr. Jyotsna Rai"
  }
 },
 "BBA-3 A": {
  "Monday-2": {
   "subject": "E-Commerce",
   "teacher": "Mr. Arindam Roy"
  },
  "Monday-3": {
   "subject": "Retail Management",
   "teacher": "Dr. Piyush R Sahay"
  },
  "Monday-4": {
   "subject": "Security Analysis & Portfolio Management",
   "teacher": "Dr. Farhan Khalid"
  },
  "Tuesday-1": {
   "subject": "Security Analysis & Portfolio Management",
   "teacher": "Dr. Farhan Khalid"
  },
  "Tuesday-2": {
   "subject": "Indian Financial System",
   "teacher": "Ms. Tracy J Reid"
  },
  "Tuesday-3": {
   "subject": "E-Commerce",
   "teacher": "Mr. Arindam Roy"
  },
  "Wednesday-1": {
   "subject": "Retail Management",
   "teacher": "Dr. Piyush R Sahay"
  },
  "Wednesday-2": {
   "subject": "Placement Seminar",
   "teacher": ""
  },
  "Wednesday-3": {
   "subject": "Security Analysis & Portfolio Management",
   "teacher": "Dr. Farhan Khalid"
  },
  "Thursday-1": {
   "subject": "Security Analysis & Portfolio Management",
   "teacher": "Dr. Farhan Khalid"
  },
  "Thursday-2": {
   "subject": "Indian Financial System",
   "teacher": "Ms. Tracy J Reid"
  },
  "Thursday-3": {
   "subject": "Retail Management",
   "teacher": "Dr. Piyush R Sahay"
  },
  "Thursday-4": {
   "subject": "E-Commerce",
   "teacher": "Mr. Arindam Roy"
  },
  "Friday-1": {
   "subject": "On Job Training",
   "teacher": "Dr. Piyush R Sahay"
  },
  "Friday-2": {
   "subject": "E-Commerce",
   "teacher": "Mr. Arindam Roy"
  },
  "Friday-3": {
   "subject": "Indian Financial System",
   "teacher": "Ms. Tracy J Reid"
  },
  "Saturday-1": {
   "subject": "Retail Management",
   "teacher": "Dr. Piyush R Sahay"
  },
  "Saturday-2": {
   "subject": "Indian Financial System",
   "teacher": "Ms. Tracy J Reid"
  },
  "Saturday-3": {
   "subject": "Activity",
   "teacher": "Dr. Piyush R Sahay"
  },
  "Saturday-4": {
   "subject": "Foundation & Mentoring",
   "teacher": "Dr. Piyush R Sahay"
  }
 },
 "BBA-3 B": {
  "Monday-1": {
   "subject": "Retail Management",
   "teacher": "Dr. Jyotsna Rai"
  },
  "Monday-2": {
   "subject": "On Job Training",
   "teacher": "Dr. Piyush R Sahay"
  },
  "Monday-3": {
   "subject": "Security Analysis & Portfolio Management",
   "teacher": "Ms. Priya Gupta"
  },
  "Tuesday-1": {
   "subject": "E-Commerce",
   "teacher": "Mr. Arindam Roy"
  },
  "Tuesday-2": {
   "subject": "Security Analysis & Portfolio Management",
   "teacher": "Ms. Priya Gupta"
  },
  "Tuesday-3": {
   "subject": "Indian Financial System",
   "teacher": "Dr. Farhan Khalid"
  },
  "Tuesday-4": {
   "subject": "Retail Management",
   "teacher": "Dr. Jyotsna Rai"
  },
  "Wednesday-1": {
   "subject": "Indian Financial System",
   "teacher": "Dr. Farhan Khalid"
  },
  "Wednesday-2": {
   "subject": "Placement Seminar",
   "teacher": ""
  },
  "Wednesday-3": {
   "subject": "Security Analysis & Portfolio Management",
   "teacher": "Ms. Priya Gupta"
  },
  "Thursday-1": {
   "subject": "Retail Management",
   "teacher": "Dr. Jyotsna Rai"
  },
  "Thursday-2": {
   "subject": "Security Analysis & Portfolio Management",
   "teacher": "Ms. Priya Gupta"
  },
  "Thursday-3": {
   "subject": "E-Commerce",
   "teacher": "Mr. Arindam Roy"
  },
  "Friday-1": {
   "subject": "Indian Financial System",
   "teacher": "Dr. Farhan Khalid"
  },
  "Friday-2": {
   "subject": "Retail Management",
   "teacher": "Dr. Jyotsna Rai"
  },
  "Friday-3": {
   "subject": "E-Commerce",
   "teacher": "Mr. Arindam Roy"
  },
  "Saturday-1": {
   "subject": "Indian Financial System",
   "teacher": "Dr. Farhan Khalid"
  },
  "Saturday-2": {
   "subject": "E-Commerce",
   "teacher": "Mr. Arindam Roy"
  },
  "Saturday-3": {
   "subject": "Activity",
   "teacher": "Ms. Priya Gupta"
  },
  "Saturday-4": {
   "subject": "Foundation & Mentoring",
   "teacher": "Dr. Anurag Ambasta"
  }
 },
 "BCA-1 A": {
  "Monday-1": {
   "subject": "Environmental Studies",
   "teacher": "Mr. Sumit Ram"
  },
  "Monday-2": {
   "subject": "Problem Solving Techniques Using C Language",
   "teacher": "Dr. Mukesh Kumar"
  },
  "Monday-3": {
   "subject": "Operating system",
   "teacher": "Dr. Rakesh Pathak"
  },
  "Monday-5": {
   "subject": "Mathematical Foundation to Computer Science-I",
   "teacher": "Mr. Abhijit Vibhas"
  },
  "Tuesday-1": {
   "subject": "Operating system LAB",
   "teacher": "Dr. Rakesh Pathak",
   "room": "Computer Lab 5",
   "building": "University Building",
   "isLab": true
  },
  "Tuesday-2": {
   "subject": "Mathematical Foundation to Computer Science-I",
   "teacher": "Mr. Abhijit Vibhas"
  },
  "Tuesday-3": {
   "subject": "Introduction to Psychology",
   "teacher": "Dr. Shalu Kumari"
  },
  "Tuesday-4": {
   "subject": "Problem Solving Techniques Using C Language",
   "teacher": "Dr. Mukesh Kumar"
  },
  "Tuesday-5": {
   "subject": "Problem Solving Techniques Using C Language LAB",
   "teacher": "Dr. Mukesh Kumar",
   "room": "Computer Lab 5",
   "building": "University Building",
   "isLab": true
  },
  "Tuesday-6": {
   "subject": "Environmental Studies",
   "teacher": "Mr. Sumit Ram"
  },
  "Wednesday-1": {
   "subject": "Problem Solving Techniques Using C Language LAB",
   "teacher": "Dr. Mukesh Kumar",
   "room": "Computer Lab 5",
   "building": "University Building",
   "isLab": true
  },
  "Wednesday-2": {
   "subject": "Operating system",
   "teacher": "Dr. Rakesh Pathak"
  },
  "Wednesday-4": {
   "subject": "Mathematical Foundation to Computer Science-I",
   "teacher": "Mr. Abhijit Vibhas"
  },
  "Thursday-1": {
   "subject": "Mathematical Foundation to Computer Science-I",
   "teacher": "Mr. Abhijit Vibhas"
  },
  "Thursday-2": {
   "subject": "Introduction to Psychology",
   "teacher": "Dr. Shalu Kumari"
  },
  "Thursday-3": {
   "subject": "Problem Solving Techniques Using C Language LAB",
   "teacher": "Dr. Mukesh Kumar",
   "room": "Computer Lab 5",
   "building": "University Building",
   "isLab": true
  },
  "Thursday-4": {
   "subject": "Functional English",
   "teacher": "Dr. Sameer Hasan"
  },
  "Friday-1": {
   "subject": "Mathematical Foundation to Computer Science-I",
   "teacher": "Mr. Abhijit Vibhas"
  },
  "Friday-2": {
   "subject": "Operating system LAB",
   "teacher": "Dr. Rakesh Pathak",
   "room": "Computer Lab 5",
   "building": "University Building",
   "isLab": true
  },
  "Friday-3": {
   "subject": "Problem Solving Techniques Using C Language",
   "teacher": "Dr. Mukesh Kumar"
  },
  "Friday-4": {
   "subject": "Functional English",
   "teacher": "Dr. Sameer Hasan"
  },
  "Friday-6": {
   "subject": "Problem Solving Techniques Using C Language LAB",
   "teacher": "Dr. Mukesh Kumar",
   "room": "Computer Lab 5",
   "building": "University Building",
   "isLab": true
  },
  "Saturday-1": {
   "subject": "Introduction to Psychology",
   "teacher": "Dr. Shalu Kumari"
  },
  "Saturday-2": {
   "subject": "Operating system",
   "teacher": "Dr. Rakesh Pathak"
  },
  "Saturday-3": {
   "subject": "Foundation & Mentoring",
   "teacher": "Dr. Supriya Shree"
  },
  "Saturday-4": {
   "subject": "Activity",
   "teacher": "Dr. Shalu Kumari"
  }
 },
 "BCA-1 B": {
  "Monday-1": {
   "subject": "Introduction to Psychology",
   "teacher": "Dr. Shalu Kumari"
  },
  "Monday-2": {
   "subject": "Operating system",
   "teacher": "Dr. Supriya Shree"
  },
  "Monday-3": {
   "subject": "Problem Solving Techniques Using C Language LAB",
   "teacher": "Ms. Sonam Kumari",
   "room": "Computer Lab 5",
   "building": "University Building",
   "isLab": true
  },
  "Monday-4": {
   "subject": "Environmental Studies",
   "teacher": "Mr. Sumit Ram"
  },
  "Tuesday-1": {
   "subject": "Introduction to Psychology",
   "teacher": "Dr. Shalu Kumari"
  },
  "Tuesday-2": {
   "subject": "Mathematical Foundation to Computer Science-I",
   "teacher": "Dr. Prakash Kumar Upadhyay"
  },
  "Tuesday-3": {
   "subject": "Operating system",
   "teacher": "Dr. Supriya Shree"
  },
  "Tuesday-4": {
   "subject": "Operating system LAB",
   "teacher": "Dr. Supriya Shree",
   "room": "Computer Lab 5",
   "building": "University Building",
   "isLab": true
  },
  "Wednesday-1": {
   "subject": "Environmental Studies",
   "teacher": "Mr. Sumit Ram"
  },
  "Wednesday-2": {
   "subject": "Mathematical Foundation to Computer Science-I",
   "teacher": "Dr. Prakash Kumar Upadhyay"
  },
  "Wednesday-3": {
   "subject": "Problem Solving Techniques Using C Language LAB",
   "teacher": "Ms. Sonam Kumari",
   "room": "Computer Lab 5",
   "building": "University Building",
   "isLab": true
  },
  "Wednesday-4": {
   "subject": "Operating system",
   "teacher": "Dr. Supriya Shree"
  },
  "Wednesday-5": {
   "subject": "Problem Solving Techniques Using C Language",
   "teacher": "Ms. Sonam Kumari"
  },
  "Thursday-1": {
   "subject": "Functional English",
   "teacher": "Dr. Sameer Hasan"
  },
  "Thursday-2": {
   "subject": "Mathematical Foundation to Computer Science-I",
   "teacher": "Dr. Prakash Kumar Upadhyay"
  },
  "Thursday-3": {
   "subject": "Problem Solving Techniques Using C Language",
   "teacher": "Ms. Sonam Kumari"
  },
  "Thursday-4": {
   "subject": "Operating system LAB",
   "teacher": "Dr. Supriya Shree",
   "room": "Computer Lab 5",
   "building": "University Building",
   "isLab": true
  },
  "Thursday-5": {
   "subject": "Problem Solving Techniques Using C Language LAB",
   "teacher": "Ms. Sonam Kumari",
   "room": "Computer Lab 5",
   "building": "University Building",
   "isLab": true
  },
  "Friday-1": {
   "subject": "Functional English",
   "teacher": "Dr. Sameer Hasan"
  },
  "Friday-2": {
   "subject": "Introduction to Psychology",
   "teacher": "Dr. Shalu Kumari"
  },
  "Friday-3": {
   "subject": "Problem Solving Techniques Using C Language LAB",
   "teacher": "Ms. Sonam Kumari",
   "room": "Computer Lab 5",
   "building": "University Building",
   "isLab": true
  },
  "Friday-4": {
   "subject": "Mathematical Foundation to Computer Science-I",
   "teacher": "Dr. Prakash Kumar Upadhyay"
  },
  "Saturday-1": {
   "subject": "Mathematical Foundation to Computer Science-I",
   "teacher": "Dr. Prakash Kumar Upadhyay"
  },
  "Saturday-2": {
   "subject": "Problem Solving Techniques Using C Language",
   "teacher": "Ms. Sonam Kumari"
  },
  "Saturday-3": {
   "subject": "Foundation & Mentoring",
   "teacher": "Ms. Akanksha Giri"
  },
  "Saturday-4": {
   "subject": "Activity",
   "teacher": "Dr. Supriya Shree"
  }
 },
 "BCA-1 C": {
  "Monday-1": {
   "subject": "Problem Solving Techniques Using C Language",
   "teacher": "Dr. Piyush Verma"
  },
  "Monday-2": {
   "subject": "Operating system LAB",
   "teacher": "Ms. Sonam Kumari",
   "room": "Computer Lab 5",
   "building": "University Building",
   "isLab": true
  },
  "Monday-3": {
   "subject": "Introduction to Psychology",
   "teacher": "Dr. Shalu Kumari"
  },
  "Monday-5": {
   "subject": "Problem Solving Techniques Using C Language LAB",
   "teacher": "Dr. Piyush Verma",
   "room": "Computer Lab 5",
   "building": "University Building",
   "isLab": true
  },
  "Tuesday-1": {
   "subject": "Operating system",
   "teacher": "Ms. Sonam Kumari"
  },
  "Tuesday-2": {
   "subject": "Functional English",
   "teacher": "Dr. Sana Asif"
  },
  "Tuesday-3": {
   "subject": "Operating system LAB",
   "teacher": "Ms. Sonam Kumari",
   "room": "Computer Lab 5",
   "building": "University Building",
   "isLab": true
  },
  "Tuesday-4": {
   "subject": "Mathematical Foundation to Computer Science-I",
   "teacher": "Dr. Prakash Kumar Upadhyay"
  },
  "Wednesday-1": {
   "subject": "Operating system",
   "teacher": "Ms. Sonam Kumari"
  },
  "Wednesday-2": {
   "subject": "Problem Solving Techniques Using C Language LAB",
   "teacher": "Dr. Piyush Verma",
   "room": "Computer Lab 5",
   "building": "University Building",
   "isLab": true
  },
  "Wednesday-3": {
   "subject": "Mathematical Foundation to Computer Science-I",
   "teacher": "Dr. Prakash Kumar Upadhyay"
  },
  "Wednesday-4": {
   "subject": "Problem Solving Techniques Using C Language",
   "teacher": "Dr. Piyush Verma"
  },
  "Thursday-1": {
   "subject": "Environmental Studies",
   "teacher": "Dr. Somprity"
  },
  "Thursday-2": {
   "subject": "Problem Solving Techniques Using C Language",
   "teacher": "Dr. Piyush Verma"
  },
  "Thursday-3": {
   "subject": "Mathematical Foundation to Computer Science-I",
   "teacher": "Dr. Prakash Kumar Upadhyay"
  },
  "Thursday-4": {
   "subject": "Introduction to Psychology",
   "teacher": "Dr. Shalu Kumari"
  },
  "Thursday-5": {
   "subject": "Functional English",
   "teacher": "Dr. Sana Asif"
  },
  "Friday-1": {
   "subject": "Problem Solving Techniques Using C Language LAB",
   "teacher": "Dr. Piyush Verma",
   "room": "Computer Lab 5",
   "building": "University Building",
   "isLab": true
  },
  "Friday-2": {
   "subject": "Environmental Studies",
   "teacher": "Dr. Somprity"
  },
  "Friday-3": {
   "subject": "Mathematical Foundation to Computer Science-I",
   "teacher": "Dr. Prakash Kumar Upadhyay"
  },
  "Friday-4": {
   "subject": "Introduction to Psychology",
   "teacher": "Dr. Shalu Kumari"
  },
  "Friday-5": {
   "subject": "Operating system",
   "teacher": "Ms. Sonam Kumari"
  },
  "Saturday-1": {
   "subject": "Problem Solving Techniques Using C Language LAB",
   "teacher": "Dr. Piyush Verma",
   "room": "Computer Lab 5",
   "building": "University Building",
   "isLab": true
  },
  "Saturday-2": {
   "subject": "Mathematical Foundation to Computer Science-I",
   "teacher": "Dr. Prakash Kumar Upadhyay"
  },
  "Saturday-3": {
   "subject": "Foundation & Mentoring",
   "teacher": "Ms. Sonam Kumari"
  },
  "Saturday-4": {
   "subject": "Activity",
   "teacher": "Ms. Sonam Kumari"
  }
 },
 "BCA-1 D": {
  "Monday-1": {
   "subject": "Problem Solving Techniques Using C Language LAB",
   "teacher": "Ms. Akanksha Giri",
   "room": "Computer Lab 5",
   "building": "University Building",
   "isLab": true
  },
  "Monday-2": {
   "subject": "Mathematical Foundation to Computer Science-I",
   "teacher": "Mr. Abhijit Vibhas"
  },
  "Monday-3": {
   "subject": "Functional English",
   "teacher": "Dr. Sana Asif"
  },
  "Monday-4": {
   "subject": "Introduction to Psychology",
   "teacher": "Dr. Shalu Kumari"
  },
  "Monday-5": {
   "subject": "Problem Solving Techniques Using C Language",
   "teacher": "Ms. Akanksha Giri"
  },
  "Tuesday-1": {
   "subject": "Problem Solving Techniques Using C Language",
   "teacher": "Ms. Akanksha Giri"
  },
  "Tuesday-2": {
   "subject": "Problem Solving Techniques Using C Language LAB",
   "teacher": "Ms. Akanksha Giri",
   "room": "Computer Lab 5",
   "building": "University Building",
   "isLab": true
  },
  "Tuesday-4": {
   "subject": "Functional English",
   "teacher": "Dr. Sana Asif"
  },
  "Tuesday-5": {
   "subject": "Operating system",
   "teacher": "Mr. Raju Kumar"
  },
  "Wednesday-1": {
   "subject": "Operating system",
   "teacher": "Mr. Raju Kumar"
  },
  "Wednesday-2": {
   "subject": "Mathematical Foundation to Computer Science-I",
   "teacher": "Mr. Abhijit Vibhas"
  },
  "Wednesday-3": {
   "subject": "Introduction to Psychology",
   "teacher": "Dr. Shalu Kumari"
  },
  "Wednesday-4": {
   "subject": "Operating system LAB",
   "teacher": "Mr. Raju Kumar",
   "room": "Computer Lab 5",
   "building": "University Building",
   "isLab": true
  },
  "Wednesday-5": {
   "subject": "Problem Solving Techniques Using C Language LAB",
   "teacher": "Ms. Akanksha Giri",
   "room": "Computer Lab 5",
   "building": "University Building",
   "isLab": true
  },
  "Thursday-1": {
   "subject": "Operating system LAB",
   "teacher": "Mr. Raju Kumar",
   "room": "Computer Lab 5",
   "building": "University Building",
   "isLab": true
  },
  "Thursday-2": {
   "subject": "Problem Solving Techniques Using C Language",
   "teacher": "Ms. Akanksha Giri"
  },
  "Thursday-4": {
   "subject": "Mathematical Foundation to Computer Science-I",
   "teacher": "Mr. Abhijit Vibhas"
  },
  "Thursday-5": {
   "subject": "Operating system",
   "teacher": "Mr. Raju Kumar"
  },
  "Friday-1": {
   "subject": "Environmental Studies",
   "teacher": "Mr. Sumit Ram"
  },
  "Friday-2": {
   "subject": "Mathematical Foundation to Computer Science-I",
   "teacher": "Mr. Abhijit Vibhas"
  },
  "Friday-3": {
   "subject": "Introduction to Psychology",
   "teacher": "Dr. Shalu Kumari"
  },
  "Friday-5": {
   "subject": "Problem Solving Techniques Using C Language LAB",
   "teacher": "Ms. Akanksha Giri",
   "room": "Computer Lab 5",
   "building": "University Building",
   "isLab": true
  },
  "Saturday-1": {
   "subject": "Mathematical Foundation to Computer Science-I",
   "teacher": "Mr. Abhijit Vibhas"
  },
  "Saturday-2": {
   "subject": "Environmental Studies",
   "teacher": "Mr. Sumit Ram"
  },
  "Saturday-3": {
   "subject": "Foundation & Mentoring",
   "teacher": "Mr. Sumit Kumar"
  },
  "Saturday-4": {
   "subject": "Activity",
   "teacher": "Ms. Akanksha Giri"
  }
 },
 "BCA-2 A": {
  "Monday-1": {
   "subject": "Python Programming LAB (BCA 2A)",
   "teacher": "Dr. Mukesh Kumar",
   "room": "Computer Lab 1",
   "building": "University Building",
   "isLab": true
  },
  "Monday-2": {
   "subject": "Design and Analysis of Algorithm",
   "teacher": "Dr. Prakash Kumar Upadhyay"
  },
  "Monday-3": {
   "subject": "Relational Database Management System",
   "teacher": "Mr. Raju Kumar"
  },
  "Monday-4": {
   "subject": "Functional Hindi",
   "teacher": "Ms. Fabiola Barla"
  },
  "Monday-5": {
   "subject": "Probability & Statistics",
   "teacher": "Dr. Manish Kumar"
  },
  "Monday-6": {
   "subject": "Organisational Behaviour",
   "teacher": "Dr. Upasana"
  },
  "Tuesday-1": {
   "subject": "Probability & Statistics",
   "teacher": "Dr. Manish Kumar"
  },
  "Tuesday-2": {
   "subject": "Functional Hindi",
   "teacher": "Fr. Edward Mendonca, SJ"
  },
  "Tuesday-3": {
   "subject": "Python Programming LAB (BCA 2A)",
   "teacher": "Dr. Mukesh Kumar",
   "room": "Computer Lab 1",
   "building": "University Building",
   "isLab": true
  },
  "Tuesday-4": {
   "subject": "Relational Database Management System",
   "teacher": "Mr. Raju Kumar"
  },
  "Tuesday-5": {
   "subject": "Understanding Human Rights",
   "teacher": "Dr. Somprity"
  },
  "Tuesday-6": {
   "subject": "RDBMS LAB (BCA 2 A)",
   "teacher": "Mr. Raju Kumar",
   "room": "Computer Lab 1",
   "building": "University Building",
   "isLab": true
  },
  "Wednesday-1": {
   "subject": "Design and Analysis of Algorithm",
   "teacher": "Dr. Prakash Kumar Upadhyay"
  },
  "Wednesday-2": {
   "subject": "Relational Database Management System",
   "teacher": "Mr. Raju Kumar"
  },
  "Wednesday-3": {
   "subject": "Python Programming",
   "teacher": "Dr. Mukesh Kumar"
  },
  "Wednesday-4": {
   "subject": "Organisational Behaviour",
   "teacher": "Dr. Upasana"
  },
  "Wednesday-5": {
   "subject": "RDBMS LAB (BCA 2 A)",
   "teacher": "Mr. Raju Kumar",
   "room": "Computer Lab 1",
   "building": "University Building",
   "isLab": true
  },
  "Thursday-1": {
   "subject": "Design and Analysis of Algorithm",
   "teacher": "Dr. Prakash Kumar Upadhyay"
  },
  "Thursday-2": {
   "subject": "Probability & Statistics",
   "teacher": "Dr. Manish Kumar"
  },
  "Thursday-3": {
   "subject": "Organisational Behaviour",
   "teacher": "Dr. Upasana"
  },
  "Thursday-4": {
   "subject": "Understanding Human Rights",
   "teacher": "Dr. Somprity"
  },
  "Thursday-5": {
   "subject": "Python Programming LAB (BCA 2A)",
   "teacher": "Dr. Mukesh Kumar",
   "room": "Computer Lab 1",
   "building": "University Building",
   "isLab": true
  },
  "Friday-1": {
   "subject": "RDBMS LAB (BCA 2 A)",
   "teacher": "Mr. Raju Kumar",
   "room": "Computer Lab 1",
   "building": "University Building",
   "isLab": true
  },
  "Friday-2": {
   "subject": "Python Programming",
   "teacher": "Dr. Mukesh Kumar"
  },
  "Friday-3": {
   "subject": "Probability & Statistics",
   "teacher": "Dr. Manish Kumar"
  },
  "Friday-4": {
   "subject": "Python Programming LAB (BCA 2A)",
   "teacher": "Dr. Mukesh Kumar",
   "room": "Computer Lab 1",
   "building": "University Building",
   "isLab": true
  },
  "Saturday-1": {
   "subject": "RDBMS LAB (BCA 2 A)",
   "teacher": "Mr. Raju Kumar",
   "room": "Computer Lab 1",
   "building": "University Building",
   "isLab": true
  },
  "Saturday-2": {
   "subject": "Probability & Statistics",
   "teacher": "Dr. Manish Kumar"
  },
  "Saturday-3": {
   "subject": "Activity",
   "teacher": "Dr. Upasana"
  },
  "Saturday-4": {
   "subject": "Foundation & Mentoring",
   "teacher": "Ms. Vandana Verma"
  }
 },
 "BCA-2 B": {
  "Monday-1": {
   "subject": "Probability & Statistics",
   "teacher": "Dr. Manish Kumar"
  },
  "Monday-2": {
   "subject": "Python Programming LAB(BCA 2B)",
   "teacher": "Mr. Sumit Kumar",
   "room": "Computer Lab 1",
   "building": "University Building",
   "isLab": true
  },
  "Monday-3": {
   "subject": "RDBMS LAB (BCA 2 B)",
   "teacher": "Ms. Kumari Sneha",
   "room": "Computer Lab 1",
   "building": "University Building",
   "isLab": true
  },
  "Monday-5": {
   "subject": "Functional Hindi",
   "teacher": "Ms. Fabiola Barla"
  },
  "Monday-6": {
   "subject": "Python Programming",
   "teacher": "Mr. Sumit Kumar"
  },
  "Tuesday-1": {
   "subject": "Organisational Behaviour",
   "teacher": "Dr. Upasana"
  },
  "Tuesday-2": {
   "subject": "Design and Analysis of Algorithm",
   "teacher": "Mr. Sumit Kumar"
  },
  "Tuesday-3": {
   "subject": "Relational Database Management System",
   "teacher": "Ms. Kumari Sneha"
  },
  "Tuesday-4": {
   "subject": "Python Programming LAB(BCA 2B)",
   "teacher": "Mr. Sumit Kumar",
   "room": "Computer Lab 1",
   "building": "University Building",
   "isLab": true
  },
  "Tuesday-5": {
   "subject": "Probability & Statistics",
   "teacher": "Dr. Manish Kumar"
  },
  "Wednesday-1": {
   "subject": "Feature Engineering",
   "teacher": "Ms. Kumari Sneha"
  },
  "Wednesday-2": {
   "subject": "Python Programming LAB(BCA 2B)",
   "teacher": "Mr. Sumit Kumar",
   "room": "Computer Lab 1",
   "building": "University Building",
   "isLab": true
  },
  "Wednesday-3": {
   "subject": "Understanding Human Rights",
   "teacher": "Dr. Somprity"
  },
  "Wednesday-4": {
   "subject": "Probability & Statistics",
   "teacher": "Dr. Manish Kumar"
  },
  "Wednesday-5": {
   "subject": "Python Programming",
   "teacher": "Mr. Sumit Kumar"
  },
  "Thursday-1": {
   "subject": "Organisational Behaviour",
   "teacher": "Dr. Upasana"
  },
  "Thursday-2": {
   "subject": "Functional Hindi",
   "teacher": "Fr. Edward Mendonca, SJ"
  },
  "Thursday-3": {
   "subject": "Python Programming LAB(BCA 2B)",
   "teacher": "Mr. Sumit Kumar",
   "room": "Computer Lab 1",
   "building": "University Building",
   "isLab": true
  },
  "Thursday-4": {
   "subject": "Design and Analysis of Algorithm",
   "teacher": "Mr. Sumit Kumar"
  },
  "Thursday-5": {
   "subject": "Relational Database Management System",
   "teacher": "Ms. Kumari Sneha"
  },
  "Thursday-6": {
   "subject": "Probability & Statistics",
   "teacher": "Dr. Manish Kumar"
  },
  "Friday-1": {
   "subject": "Organisational Behaviour",
   "teacher": "Dr. Upasana"
  },
  "Friday-2": {
   "subject": "RDBMS LAB (BCA 2 B)",
   "teacher": "Ms. Kumari Sneha",
   "room": "Computer Lab 1",
   "building": "University Building",
   "isLab": true
  },
  "Friday-3": {
   "subject": "Understanding Human Rights",
   "teacher": "Dr. Somprity"
  },
  "Friday-4": {
   "subject": "Relational Database Management System",
   "teacher": "Ms. Kumari Sneha"
  },
  "Friday-5": {
   "subject": "Probability & Statistics",
   "teacher": "Dr. Manish Kumar"
  },
  "Friday-6": {
   "subject": "Design and Analysis of Algorithm",
   "teacher": "Mr. Sumit Kumar"
  },
  "Saturday-1": {
   "subject": "Feature Engineering",
   "teacher": "Ms. Kumari Sneha"
  },
  "Saturday-2": {
   "subject": "RDBMS LAB (BCA 2 B)",
   "teacher": "Ms. Kumari Sneha",
   "room": "Computer Lab 1",
   "building": "University Building",
   "isLab": true
  },
  "Saturday-3": {
   "subject": "Activity",
   "teacher": "Ms. Kumari Sneha"
  },
  "Saturday-4": {
   "subject": "Foundation & Mentoring",
   "teacher": "Mr. Abhijit Vibhas"
  },
  "Saturday-5": {
   "subject": "RDBMS LAB (BCA 2 B)",
   "teacher": "Ms. Kumari Sneha",
   "room": "Computer Lab 1",
   "building": "University Building",
   "isLab": true
  }
 },
 "BCA-2 C": {
  "Monday-1": {
   "subject": "Feature Engineering",
   "teacher": "Dr. Prakash Kumar Upadhyay"
  },
  "Monday-2": {
   "subject": "Organisational Behaviour",
   "teacher": "Dr. Upasana"
  },
  "Monday-3": {
   "subject": "Probability & Statistics",
   "teacher": "Mr. Abhijit Vibhas"
  },
  "Monday-4": {
   "subject": "Relational Database Management System",
   "teacher": "Ms. Sonam Kumari"
  },
  "Monday-5": {
   "subject": "Design and Analysis of Algorithm",
   "teacher": "Mr. Sumit Kumar"
  },
  "Monday-6": {
   "subject": "Python Programming LAB (BCA 2C)",
   "teacher": "Dr. Supriya Shree",
   "room": "Computer Lab 1",
   "building": "University Building",
   "isLab": true
  },
  "Tuesday-1": {
   "subject": "Python Programming LAB (BCA 2C)",
   "teacher": "Dr. Supriya Shree",
   "room": "Computer Lab 1",
   "building": "University Building",
   "isLab": true
  },
  "Tuesday-2": {
   "subject": "RDBMS LAB (BCA 2 C)",
   "teacher": "Ms. Sonam Kumari",
   "room": "Computer Lab 1",
   "building": "University Building",
   "isLab": true
  },
  "Tuesday-3": {
   "subject": "Understanding Human Rights",
   "teacher": "Dr. Somprity"
  },
  "Tuesday-4": {
   "subject": "Organisational Behaviour",
   "teacher": "Dr. Upasana"
  },
  "Tuesday-5": {
   "subject": "Probability & Statistics",
   "teacher": "Mr. Abhijit Vibhas"
  },
  "Tuesday-6": {
   "subject": "Design and Analysis of Algorithm",
   "teacher": "Mr. Sumit Kumar"
  },
  "Wednesday-1": {
   "subject": "Functional Hindi",
   "teacher": "Fr. Edward Mendonca, SJ"
  },
  "Wednesday-2": {
   "subject": "Understanding Human Rights",
   "teacher": "Dr. Somprity"
  },
  "Wednesday-3": {
   "subject": "Probability & Statistics",
   "teacher": "Mr. Abhijit Vibhas"
  },
  "Wednesday-4": {
   "subject": "RDBMS LAB (BCA 2 C)",
   "teacher": "Ms. Sonam Kumari",
   "room": "Computer Lab 1",
   "building": "University Building",
   "isLab": true
  },
  "Wednesday-5": {
   "subject": "Python Programming",
   "teacher": "Dr. Supriya Shree"
  },
  "Thursday-1": {
   "subject": "RDBMS LAB (BCA 2 C)",
   "teacher": "Ms. Sonam Kumari",
   "room": "Computer Lab 1",
   "building": "University Building",
   "isLab": true
  },
  "Thursday-2": {
   "subject": "Python Programming LAB (BCA 2C)",
   "teacher": "Dr. Supriya Shree",
   "room": "Computer Lab 1",
   "building": "University Building",
   "isLab": true
  },
  "Thursday-3": {
   "subject": "Probability & Statistics",
   "teacher": "Mr. Abhijit Vibhas"
  },
  "Thursday-4": {
   "subject": "Relational Database Management System",
   "teacher": "Ms. Sonam Kumari"
  },
  "Thursday-5": {
   "subject": "Functional Hindi",
   "teacher": "Ms. Fabiola Barla"
  },
  "Friday-1": {
   "subject": "Relational Database Management System",
   "teacher": "Ms. Sonam Kumari"
  },
  "Friday-2": {
   "subject": "Design and Analysis of Algorithm",
   "teacher": "Mr. Sumit Kumar"
  },
  "Friday-3": {
   "subject": "Python Programming LAB (BCA 2C)",
   "teacher": "Dr. Supriya Shree",
   "room": "Computer Lab 1",
   "building": "University Building",
   "isLab": true
  },
  "Friday-4": {
   "subject": "Probability & Statistics",
   "teacher": "Mr. Abhijit Vibhas"
  },
  "Friday-5": {
   "subject": "Feature Engineering",
   "teacher": "Dr. Prakash Kumar Upadhyay"
  },
  "Friday-6": {
   "subject": "RDBMS LAB (BCA 2 C)",
   "teacher": "Ms. Sonam Kumari",
   "room": "Computer Lab 1",
   "building": "University Building",
   "isLab": true
  },
  "Saturday-1": {
   "subject": "Organisational Behaviour",
   "teacher": "Dr. Upasana"
  },
  "Saturday-2": {
   "subject": "Python Programming",
   "teacher": "Dr. Supriya Shree"
  },
  "Saturday-3": {
   "subject": "Activity",
   "teacher": "Mr. Abhijit Vibhas"
  },
  "Saturday-4": {
   "subject": "Foundation & Mentoring",
   "teacher": "Dr. Rakesh Pathak"
  }
 },
 "BCA-2 D": {
  "Monday-1": {
   "subject": "Probability & Statistics",
   "teacher": "Mr. Abhijit Vibhas"
  },
  "Monday-2": {
   "subject": "Python Programming",
   "teacher": "Dr. Rakesh Pathak"
  },
  "Monday-3": {
   "subject": "Design and Analysis of Algorithm",
   "teacher": "Dr. Prakash Kumar Upadhyay"
  },
  "Monday-4": {
   "subject": "RDBMS LAB (BCA 2 D)",
   "teacher": "Ms. Akanksha Giri",
   "room": "Computer Lab 1",
   "building": "University Building",
   "isLab": true
  },
  "Monday-5": {
   "subject": "Python Programming LAB (BCA 2D)",
   "teacher": "Dr. Rakesh Pathak",
   "room": "Computer Lab 1",
   "building": "University Building",
   "isLab": true
  },
  "Monday-6": {
   "subject": "Understanding Human Rights",
   "teacher": "Dr. Somprity"
  },
  "Tuesday-1": {
   "subject": "Design and Analysis of Algorithm",
   "teacher": "Dr. Prakash Kumar Upadhyay"
  },
  "Tuesday-2": {
   "subject": "Organisational Behaviour",
   "teacher": "Fr. Dr. Martin Poras, SJ"
  },
  "Tuesday-3": {
   "subject": "Feature Engineering",
   "teacher": "Dr. Prakash Kumar Upadhyay"
  },
  "Tuesday-4": {
   "subject": "Probability & Statistics",
   "teacher": "Mr. Abhijit Vibhas"
  },
  "Tuesday-5": {
   "subject": "RDBMS LAB (BCA 2 D)",
   "teacher": "Ms. Akanksha Giri",
   "room": "Computer Lab 1",
   "building": "University Building",
   "isLab": true
  },
  "Wednesday-1": {
   "subject": "RDBMS LAB (BCA 2 D)",
   "teacher": "Ms. Akanksha Giri",
   "room": "Computer Lab 1",
   "building": "University Building",
   "isLab": true
  },
  "Wednesday-2": {
   "subject": "Organisational Behaviour",
   "teacher": "Fr. Dr. Martin Poras, SJ"
  },
  "Wednesday-3": {
   "subject": "Python Programming LAB (BCA 2D)",
   "teacher": "Dr. Rakesh Pathak",
   "room": "Computer Lab 1",
   "building": "University Building",
   "isLab": true
  },
  "Wednesday-4": {
   "subject": "Relational Database Management System",
   "teacher": "Ms. Akanksha Giri"
  },
  "Wednesday-5": {
   "subject": "Design and Analysis of Algorithm",
   "teacher": "Dr. Prakash Kumar Upadhyay"
  },
  "Thursday-1": {
   "subject": "Relational Database Management System",
   "teacher": "Ms. Akanksha Giri"
  },
  "Thursday-2": {
   "subject": "Organisational Behaviour",
   "teacher": "Fr. Dr. Martin Poras, SJ"
  },
  "Thursday-3": {
   "subject": "Functional Hindi",
   "teacher": "Ms. Fabiola Barla"
  },
  "Thursday-4": {
   "subject": "RDBMS LAB (BCA 2 D)",
   "teacher": "Ms. Akanksha Giri",
   "room": "Computer Lab 1",
   "building": "University Building",
   "isLab": true
  },
  "Thursday-5": {
   "subject": "Probability & Statistics",
   "teacher": "Mr. Abhijit Vibhas"
  },
  "Thursday-6": {
   "subject": "Python Programming LAB (BCA 2D)",
   "teacher": "Dr. Rakesh Pathak",
   "room": "Computer Lab 1",
   "building": "University Building",
   "isLab": true
  },
  "Friday-1": {
   "subject": "Feature Engineering",
   "teacher": "Dr. Prakash Kumar Upadhyay"
  },
  "Friday-2": {
   "subject": "Functional Hindi",
   "teacher": "Fr. Edward Mendonca, SJ"
  },
  "Friday-3": {
   "subject": "Relational Database Management System",
   "teacher": "Ms. Akanksha Giri"
  },
  "Friday-4": {
   "subject": "Understanding Human Rights",
   "teacher": "Dr. Somprity"
  },
  "Friday-5": {
   "subject": "Python Programming LAB (BCA 2D)",
   "teacher": "Dr. Rakesh Pathak",
   "room": "Computer Lab 1",
   "building": "University Building",
   "isLab": true
  },
  "Friday-6": {
   "subject": "Probability & Statistics",
   "teacher": "Mr. Abhijit Vibhas"
  },
  "Saturday-1": {
   "subject": "Python Programming",
   "teacher": "Dr. Rakesh Pathak"
  },
  "Saturday-2": {
   "subject": "Probability & Statistics",
   "teacher": "Mr. Abhijit Vibhas"
  },
  "Saturday-3": {
   "subject": "Activity",
   "teacher": "Dr. Prakash Kumar Upadhyay"
  },
  "Saturday-4": {
   "subject": "Foundation & Mentoring",
   "teacher": "Ms. Kumari Sneha"
  }
 },
 "BCA-3 A": {
  "Monday-1": {
   "subject": "Accounts & ERP",
   "teacher": "Dr. Ashok Kumar"
  },
  "Monday-2": {
   "subject": "Computer Network",
   "teacher": "Dr. Piyush Verma"
  },
  "Monday-3": {
   "subject": "Visual Basic .NET",
   "teacher": "Ms. Akanksha Giri"
  },
  "Monday-4": {
   "subject": "Computer Graphics & Multimedia",
   "teacher": "Ms. Vandana Verma"
  },
  "Monday-5": {
   "subject": "Graphics LAB BCA 3 A",
   "teacher": "Ms. Vandana Verma",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Tuesday-1": {
   "subject": "Computer Graphics & Multimedia",
   "teacher": "Ms. Vandana Verma"
  },
  "Tuesday-2": {
   "subject": "Accounts & ERP",
   "teacher": "Dr. Ashok Kumar"
  },
  "Tuesday-3": {
   "subject": "Computer Network",
   "teacher": "Dr. Piyush Verma"
  },
  "Tuesday-4": {
   "subject": "VB.net LAB (BCA 3 A)",
   "teacher": "Ms. Akanksha Giri",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Tuesday-5": {
   "subject": "Graphics LAB BCA 3 A",
   "teacher": "Ms. Vandana Verma",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Wednesday-1": {
   "subject": "Accounts & ERP",
   "teacher": "Dr. Ashok Kumar"
  },
  "Wednesday-2": {
   "subject": "Placement Seminar",
   "teacher": ""
  },
  "Wednesday-3": {
   "subject": "VB.net LAB (BCA 3 A)",
   "teacher": "Ms. Akanksha Giri",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Wednesday-4": {
   "subject": "Graphics LAB BCA 3 A",
   "teacher": "Ms. Vandana Verma",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Thursday-1": {
   "subject": "Computer Graphics & Multimedia",
   "teacher": "Ms. Vandana Verma"
  },
  "Thursday-2": {
   "subject": "Accounts & ERP",
   "teacher": "Dr. Ashok Kumar"
  },
  "Thursday-4": {
   "subject": "Computer Network",
   "teacher": "Dr. Piyush Verma"
  },
  "Thursday-5": {
   "subject": "Visual Basic .NET",
   "teacher": "Ms. Akanksha Giri"
  },
  "Friday-1": {
   "subject": "VB.net LAB (BCA 3 A)",
   "teacher": "Ms. Akanksha Giri",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Friday-2": {
   "subject": "Visual Basic .NET",
   "teacher": "Ms. Akanksha Giri"
  },
  "Friday-3": {
   "subject": "Computer Network",
   "teacher": "Dr. Piyush Verma"
  },
  "Friday-5": {
   "subject": "Computer Graphics & Multimedia",
   "teacher": "Ms. Vandana Verma"
  },
  "Saturday-1": {
   "subject": "VB.net LAB (BCA 3 A)",
   "teacher": "Ms. Akanksha Giri",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Saturday-2": {
   "subject": "Visual Basic .NET",
   "teacher": "Ms. Akanksha Giri"
  },
  "Saturday-3": {
   "subject": "Activity",
   "teacher": "Dr. Piyush Verma"
  },
  "Saturday-4": {
   "subject": "Foundation & Mentoring",
   "teacher": "Dr. Prakash Kumar Upadhyay"
  }
 },
 "BCA-3 B": {
  "Monday-1": {
   "subject": "Visual Basic .NET",
   "teacher": "Dr. Rakesh Pathak"
  },
  "Monday-2": {
   "subject": "Computer Network",
   "teacher": "Fr. Dr. Alphonse Sebastian, SJ"
  },
  "Monday-3": {
   "subject": "Accounts & ERP",
   "teacher": "Ms. Rina Kumari"
  },
  "Monday-4": {
   "subject": "Graphics LAB BCA 3 B",
   "teacher": "Mr. Sumit Kumar",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Tuesday-1": {
   "subject": "Accounts & ERP",
   "teacher": "Ms. Rina Kumari"
  },
  "Tuesday-2": {
   "subject": "Computer Network",
   "teacher": "Fr. Dr. Alphonse Sebastian, SJ"
  },
  "Tuesday-3": {
   "subject": "VB.net LAB (BCA 3 B)",
   "teacher": "Dr. Rakesh Pathak",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Tuesday-4": {
   "subject": "Visual Basic .NET",
   "teacher": "Dr. Rakesh Pathak"
  },
  "Tuesday-5": {
   "subject": "Computer Graphics & Multimedia",
   "teacher": "Mr. Sumit Kumar"
  },
  "Wednesday-1": {
   "subject": "VB.net LAB (BCA 3 B)",
   "teacher": "Dr. Rakesh Pathak",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Wednesday-2": {
   "subject": "Placement Seminar",
   "teacher": ""
  },
  "Wednesday-3": {
   "subject": "Computer Graphics & Multimedia",
   "teacher": "Mr. Sumit Kumar"
  },
  "Wednesday-4": {
   "subject": "Accounts & ERP",
   "teacher": "Ms. Rina Kumari"
  },
  "Thursday-1": {
   "subject": "Visual Basic .NET",
   "teacher": "Dr. Rakesh Pathak"
  },
  "Thursday-2": {
   "subject": "Computer Network",
   "teacher": "Fr. Dr. Alphonse Sebastian, SJ"
  },
  "Thursday-3": {
   "subject": "Accounts & ERP",
   "teacher": "Ms. Rina Kumari"
  },
  "Thursday-4": {
   "subject": "VB.net LAB (BCA 3 B)",
   "teacher": "Dr. Rakesh Pathak",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Friday-1": {
   "subject": "Computer Graphics & Multimedia",
   "teacher": "Mr. Sumit Kumar"
  },
  "Friday-2": {
   "subject": "Computer Network",
   "teacher": "Fr. Dr. Alphonse Sebastian, SJ"
  },
  "Friday-3": {
   "subject": "Visual Basic .NET",
   "teacher": "Dr. Rakesh Pathak"
  },
  "Friday-4": {
   "subject": "VB.net LAB (BCA 3 B)",
   "teacher": "Dr. Rakesh Pathak",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Friday-5": {
   "subject": "Graphics LAB BCA 3 B",
   "teacher": "Mr. Sumit Kumar",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Saturday-1": {
   "subject": "Computer Graphics & Multimedia",
   "teacher": "Mr. Sumit Kumar"
  },
  "Saturday-2": {
   "subject": "Graphics LAB BCA 3 B",
   "teacher": "Mr. Sumit Kumar",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Saturday-3": {
   "subject": "Activity",
   "teacher": "Dr. Rakesh Pathak"
  },
  "Saturday-4": {
   "subject": "Foundation & Mentoring",
   "teacher": "Dr. Mukesh Kumar"
  }
 },
 "BCA-3 C": {
  "Monday-1": {
   "subject": "VB.net LAB (BCA 3C)",
   "teacher": "Ms. Vandana Verma",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Monday-2": {
   "subject": "Graphics LAB BCA 3 C",
   "teacher": "Ms. Kumari Sneha",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Monday-3": {
   "subject": "Computer Network",
   "teacher": "Dr. Supriya Shree"
  },
  "Monday-4": {
   "subject": "Computer Graphics & Multimedia",
   "teacher": "Ms. Kumari Sneha"
  },
  "Tuesday-1": {
   "subject": "Computer Graphics & Multimedia",
   "teacher": "Ms. Kumari Sneha"
  },
  "Tuesday-2": {
   "subject": "Graphics LAB BCA 3 C",
   "teacher": "Ms. Kumari Sneha",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Tuesday-3": {
   "subject": "Accounts & ERP",
   "teacher": "Ms. Priya Gupta"
  },
  "Tuesday-4": {
   "subject": "Visual Basic .NET",
   "teacher": "Ms. Vandana Verma"
  },
  "Wednesday-1": {
   "subject": "Visual Basic .NET",
   "teacher": "Ms. Vandana Verma"
  },
  "Wednesday-2": {
   "subject": "Placement Seminar",
   "teacher": ""
  },
  "Wednesday-3": {
   "subject": "Computer Graphics & Multimedia",
   "teacher": "Ms. Kumari Sneha"
  },
  "Wednesday-4": {
   "subject": "Accounts & ERP",
   "teacher": "Ms. Priya Gupta"
  },
  "Wednesday-5": {
   "subject": "VB.net LAB (BCA 3C)",
   "teacher": "Ms. Vandana Verma",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Thursday-1": {
   "subject": "Computer Network",
   "teacher": "Dr. Supriya Shree"
  },
  "Thursday-2": {
   "subject": "Graphics LAB BCA 3 C",
   "teacher": "Ms. Kumari Sneha",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Thursday-3": {
   "subject": "Accounts & ERP",
   "teacher": "Ms. Priya Gupta"
  },
  "Thursday-4": {
   "subject": "Computer Graphics & Multimedia",
   "teacher": "Ms. Kumari Sneha"
  },
  "Thursday-5": {
   "subject": "VB.net LAB (BCA 3C)",
   "teacher": "Ms. Vandana Verma",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Friday-1": {
   "subject": "Computer Network",
   "teacher": "Dr. Supriya Shree"
  },
  "Friday-2": {
   "subject": "VB.net LAB (BCA 3C)",
   "teacher": "Ms. Vandana Verma",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Friday-3": {
   "subject": "Visual Basic .NET",
   "teacher": "Ms. Vandana Verma"
  },
  "Friday-4": {
   "subject": "Accounts & ERP",
   "teacher": "Ms. Priya Gupta"
  },
  "Saturday-1": {
   "subject": "Computer Network",
   "teacher": "Dr. Supriya Shree"
  },
  "Saturday-2": {
   "subject": "Visual Basic .NET",
   "teacher": "Ms. Vandana Verma"
  },
  "Saturday-3": {
   "subject": "Activity",
   "teacher": "Ms. Vandana Verma"
  },
  "Saturday-4": {
   "subject": "Foundation & Mentoring",
   "teacher": "Dr. Piyush Verma"
  }
 },
 "BA (MC)-1": {
  "Monday-1": {
   "subject": "Indian Knowledge System (Iks): Culture, Civilization & Vision",
   "teacher": "Mr. Abhishek Anand"
  },
  "Monday-2": {
   "subject": "Principles and Practices of Management",
   "teacher": "Ms. Neha Pradhan"
  },
  "Monday-4": {
   "subject": "Print Journalism",
   "teacher": "Ms. Priyanka Singh"
  },
  "Monday-6": {
   "subject": "IT For Media LAB",
   "teacher": "Mr. Vikas Kumar",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Tuesday-1": {
   "subject": "IT For Media LAB",
   "teacher": "Mr. Vikas Kumar",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Tuesday-2": {
   "subject": "Print Journalism",
   "teacher": "Ms. Priyanka Singh"
  },
  "Tuesday-3": {
   "subject": "Introduction To Mass Communication",
   "teacher": "Fr. Dr. Prem Lal Lucas, SJ"
  },
  "Tuesday-4": {
   "subject": "Indian Knowledge System (Iks): Culture, Civilization & Vision",
   "teacher": "Mr. Abhishek Anand"
  },
  "Tuesday-5": {
   "subject": "Principles and Practices of Management",
   "teacher": "Ms. Neha Pradhan"
  },
  "Tuesday-6": {
   "subject": "Integrated Marketing Communication",
   "teacher": "Ms. Shilpa Sharma"
  },
  "Wednesday-1": {
   "subject": "Functional English",
   "teacher": "Sr. Dr. Grace, SCSC"
  },
  "Wednesday-3": {
   "subject": "Integrated Marketing Communication",
   "teacher": "Ms. Shilpa Sharma"
  },
  "Wednesday-4": {
   "subject": "Principles and Practices of Management",
   "teacher": "Ms. Neha Pradhan"
  },
  "Wednesday-5": {
   "subject": "Introduction To Mass Communication",
   "teacher": "Fr. Dr. Prem Lal Lucas, SJ"
  },
  "Thursday-1": {
   "subject": "IT For Media LAB",
   "teacher": "Mr. Vikas Kumar",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Thursday-2": {
   "subject": "Principles and Practices of Management",
   "teacher": "Ms. Neha Pradhan"
  },
  "Thursday-3": {
   "subject": "Introduction To Mass Communication",
   "teacher": "Fr. Dr. Prem Lal Lucas, SJ"
  },
  "Thursday-4": {
   "subject": "Integrated Marketing Communication",
   "teacher": "Ms. Shilpa Sharma"
  },
  "Friday-2": {
   "subject": "Introduction To Mass Communication",
   "teacher": "Fr. Dr. Prem Lal Lucas, SJ"
  },
  "Friday-3": {
   "subject": "Functional English",
   "teacher": "Sr. Dr. Grace, SCSC"
  },
  "Friday-4": {
   "subject": "Print Journalism",
   "teacher": "Ms. Priyanka Singh"
  },
  "Friday-6": {
   "subject": "IT For Media LAB",
   "teacher": "Mr. Vikas Kumar",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Saturday-1": {
   "subject": "Print Journalism",
   "teacher": "Ms. Priyanka Singh"
  },
  "Saturday-3": {
   "subject": "Foundation & Mentoring",
   "teacher": "Mr. Abhishek Anand"
  },
  "Saturday-4": {
   "subject": "Activity",
   "teacher": "Mr. Abhishek Anand / Ms. Shilpa Sharma"
  },
  "Saturday-5": {
   "subject": "IT For Media LAB",
   "teacher": "Mr. Vikas Kumar",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  }
 },
 "BA (MC)-2": {
  "Monday-1": {
   "subject": "Print Journalism",
   "teacher": "Mr. Vikas Kumar"
  },
  "Monday-2": {
   "subject": "Visual Media Production LAB",
   "teacher": "Mr. Manoj Kumar Das"
  },
  "Monday-3": {
   "subject": "Human Resource Management",
   "teacher": "Ms. Neha Pradhan"
  },
  "Monday-4": {
   "subject": "Financial Literacy",
   "teacher": "Dr. Rachna Thakkar"
  },
  "Monday-5": {
   "subject": "Television Production",
   "teacher": "Ms. Priyanka Singh"
  },
  "Tuesday-1": {
   "subject": "Functional Hindi",
   "teacher": "Fr. Edward Mendonca, SJ"
  },
  "Tuesday-2": {
   "subject": "Contemporary Issues in Indian Economy",
   "teacher": "Dr. Shilpi Kavita"
  },
  "Tuesday-3": {
   "subject": "Human Resource Management",
   "teacher": "Ms. Neha Pradhan"
  },
  "Tuesday-5": {
   "subject": "Television Production",
   "teacher": "Ms. Priyanka Singh"
  },
  "Wednesday-1": {
   "subject": "Print Journalism",
   "teacher": "Mr. Vikas Kumar"
  },
  "Wednesday-2": {
   "subject": "Visual Media Production LAB",
   "teacher": "Mr. Manoj Kumar Das"
  },
  "Wednesday-3": {
   "subject": "Financial Literacy",
   "teacher": "Dr. Rachna Thakkar"
  },
  "Wednesday-4": {
   "subject": "Contemporary Issues in Indian Economy",
   "teacher": "Dr. Shilpi Kavita"
  },
  "Thursday-1": {
   "subject": "Television Production",
   "teacher": "Ms. Priyanka Singh"
  },
  "Thursday-2": {
   "subject": "Print Journalism",
   "teacher": "Mr. Vikas Kumar"
  },
  "Thursday-3": {
   "subject": "Visual Media Production LAB",
   "teacher": "Mr. Manoj Kumar Das"
  },
  "Thursday-5": {
   "subject": "Human Resource Management",
   "teacher": "Ms. Neha Pradhan"
  },
  "Friday-1": {
   "subject": "Human Resource Management",
   "teacher": "Ms. Neha Pradhan"
  },
  "Friday-2": {
   "subject": "Visual Media Production LAB",
   "teacher": "Mr. Manoj Kumar Das"
  },
  "Friday-3": {
   "subject": "Print Journalism",
   "teacher": "Mr. Vikas Kumar"
  },
  "Friday-4": {
   "subject": "Functional Hindi",
   "teacher": "Ms. Fabiola Barla"
  },
  "Friday-5": {
   "subject": "Contemporary Issues in Indian Economy",
   "teacher": "Dr. Shilpi Kavita"
  },
  "Saturday-1": {
   "subject": "Visual Media Production LAB",
   "teacher": "Mr. Manoj Kumar Das"
  },
  "Saturday-2": {
   "subject": "Television Production",
   "teacher": "Ms. Priyanka Singh"
  },
  "Saturday-3": {
   "subject": "Activity",
   "teacher": "Mr. Vikas Kumar"
  },
  "Saturday-4": {
   "subject": "Foundation & Mentoring",
   "teacher": "Mr. Vikas Kumar"
  }
 },
 "BA (JMC)-3": {
  "Monday-1": {
   "subject": "Human Rights & Media",
   "teacher": "Ms. Priyanka Singh"
  },
  "Monday-2": {
   "subject": "Research Methodlogy",
   "teacher": "Mr. Vikas Kumar"
  },
  "Monday-4": {
   "subject": "Media Criticism",
   "teacher": "Fr. Dr. Prem Lal Lucas, SJ"
  },
  "Tuesday-1": {
   "subject": "Media Criticism",
   "teacher": "Fr. Dr. Prem Lal Lucas, SJ"
  },
  "Tuesday-4": {
   "subject": "Human Rights & Media",
   "teacher": "Ms. Priyanka Singh"
  },
  "Wednesday-2": {
   "subject": "Placement Seminar",
   "teacher": ""
  },
  "Wednesday-3": {
   "subject": "Ojt/Internship And Viva",
   "teacher": "Mr. Vikas Kumar / Fr. Dr. Prem Lal Lucas, SJ / Ms. Priyanka Singh"
  },
  "Wednesday-4": {
   "subject": "Human Rights & Media",
   "teacher": "Ms. Priyanka Singh"
  },
  "Thursday-1": {
   "subject": "Media Criticism",
   "teacher": "Fr. Dr. Prem Lal Lucas, SJ"
  },
  "Thursday-3": {
   "subject": "Research Methodlogy",
   "teacher": "Mr. Vikas Kumar"
  },
  "Friday-1": {
   "subject": "Human Rights & Media",
   "teacher": "Ms. Priyanka Singh"
  },
  "Friday-2": {
   "subject": "Research Methodlogy",
   "teacher": "Mr. Vikas Kumar"
  },
  "Friday-4": {
   "subject": "Media Criticism",
   "teacher": "Fr. Dr. Prem Lal Lucas, SJ"
  },
  "Saturday-1": {
   "subject": "Research Methodlogy",
   "teacher": "Mr. Vikas Kumar"
  },
  "Saturday-3": {
   "subject": "Activity",
   "teacher": "Ms. Priyanka Singh"
  },
  "Saturday-4": {
   "subject": "Foundation & Mentoring",
   "teacher": "Ms. Priyanka Singh"
  }
 },
 "BA (Eng.)-1": {
  "Monday-1": {
   "subject": "Early English Poetry-I",
   "teacher": "Dr. Archana Sinha"
  },
  "Monday-2": {
   "subject": "English Literature Across Ages",
   "teacher": "Sr. Dr. Grace, SCSC"
  },
  "Monday-3": {
   "subject": "Introduction To Print Journalism",
   "teacher": "Mr. Abhishek Anand"
  },
  "Tuesday-1": {
   "subject": "Academic Writing",
   "teacher": "Dr. Sana Asif"
  },
  "Tuesday-2": {
   "subject": "Functional English",
   "teacher": "Dr. Sameer Hasan"
  },
  "Tuesday-3": {
   "subject": "Media Literacy",
   "teacher": "Dr. Anurag Ambasta"
  },
  "Tuesday-4": {
   "subject": "English Literature Across Ages",
   "teacher": "Sr. Dr. Grace, SCSC"
  },
  "Tuesday-5": {
   "subject": "Introduction To Print Journalism",
   "teacher": "Mr. Abhishek Anand"
  },
  "Wednesday-1": {
   "subject": "Early English Poetry-I",
   "teacher": "Dr. Archana Sinha"
  },
  "Wednesday-2": {
   "subject": "Academic Writing",
   "teacher": "Dr. Sana Asif"
  },
  "Wednesday-3": {
   "subject": "Functional English",
   "teacher": "Dr. Sameer Hasan"
  },
  "Wednesday-4": {
   "subject": "Introduction To Print Journalism",
   "teacher": "Mr. Abhishek Anand"
  },
  "Thursday-1": {
   "subject": "Media Literacy",
   "teacher": "Dr. Anurag Ambasta"
  },
  "Thursday-2": {
   "subject": "Introduction To Print Journalism",
   "teacher": "Mr. Abhishek Anand"
  },
  "Thursday-3": {
   "subject": "Indian Knowledge System (Iks): Culture, Civilization & Vision",
   "teacher": "Mr. Sumit Ram"
  },
  "Friday-1": {
   "subject": "Media Literacy",
   "teacher": "Dr. Anurag Ambasta"
  },
  "Friday-2": {
   "subject": "Indian Knowledge System (Iks): Culture, Civilization & Vision",
   "teacher": "Mr. Sumit Ram"
  },
  "Friday-3": {
   "subject": "Academic Writing",
   "teacher": "Dr. Sana Asif"
  },
  "Friday-5": {
   "subject": "English Literature Across Ages",
   "teacher": "Sr. Dr. Grace, SCSC"
  },
  "Friday-6": {
   "subject": "Early English Poetry-I",
   "teacher": "Dr. Archana Sinha"
  },
  "Saturday-1": {
   "subject": "Early English Poetry-I",
   "teacher": "Dr. Archana Sinha"
  },
  "Saturday-2": {
   "subject": "English Literature Across Ages",
   "teacher": "Sr. Dr. Grace, SCSC"
  },
  "Saturday-3": {
   "subject": "Foundation & Mentoring",
   "teacher": "Dr. Archana Sinha"
  },
  "Saturday-4": {
   "subject": "Activity",
   "teacher": "Dr. Archana Sinha"
  }
 },
 "BA (Eng.)-2": {
  "Monday-1": {
   "subject": "Basics Of Advertising",
   "teacher": "Fr. Dr. Prem Lal Lucas, SJ"
  },
  "Monday-3": {
   "subject": "Rhetoric, Poetics, And Practical Criticism",
   "teacher": "Dr. Archana Sinha"
  },
  "Monday-4": {
   "subject": "Financial Literacy",
   "teacher": "Dr. Rachna Thakkar"
  },
  "Monday-5": {
   "subject": "Editing And Proof Reading",
   "teacher": "Dr. Sana Asif"
  },
  "Tuesday-1": {
   "subject": "Functional Hindi",
   "teacher": "Fr. Edward Mendonca, SJ"
  },
  "Tuesday-2": {
   "subject": "Rhetoric, Poetics, And Practical Criticism",
   "teacher": "Dr. Archana Sinha"
  },
  "Tuesday-3": {
   "subject": "Introduction to Visual Production",
   "teacher": "Ms. Priyanka Singh"
  },
  "Tuesday-4": {
   "subject": "Literary Criticism",
   "teacher": "Dr. Anurag Ambasta"
  },
  "Tuesday-5": {
   "subject": "Basics Of Advertising",
   "teacher": "Fr. Dr. Prem Lal Lucas, SJ"
  },
  "Wednesday-1": {
   "subject": "Basics Of Advertising",
   "teacher": "Fr. Dr. Prem Lal Lucas, SJ"
  },
  "Wednesday-2": {
   "subject": "Literary Criticism",
   "teacher": "Dr. Anurag Ambasta"
  },
  "Wednesday-3": {
   "subject": "Financial Literacy",
   "teacher": "Dr. Rachna Thakkar"
  },
  "Thursday-1": {
   "subject": "Editing And Proof Reading",
   "teacher": "Dr. Sana Asif"
  },
  "Thursday-3": {
   "subject": "Literary Criticism",
   "teacher": "Dr. Anurag Ambasta"
  },
  "Thursday-5": {
   "subject": "Introduction to Visual Production",
   "teacher": "Ms. Priyanka Singh"
  },
  "Friday-1": {
   "subject": "Rhetoric, Poetics, And Practical Criticism",
   "teacher": "Dr. Archana Sinha"
  },
  "Friday-2": {
   "subject": "Editing And Proof Reading",
   "teacher": "Dr. Sana Asif"
  },
  "Friday-3": {
   "subject": "Literary Criticism",
   "teacher": "Dr. Anurag Ambasta"
  },
  "Friday-4": {
   "subject": "Functional Hindi",
   "teacher": "Ms. Fabiola Barla"
  },
  "Friday-5": {
   "subject": "Introduction to Visual Production",
   "teacher": "Ms. Priyanka Singh"
  },
  "Saturday-1": {
   "subject": "Basics Of Advertising",
   "teacher": "Fr. Dr. Prem Lal Lucas, SJ"
  },
  "Saturday-2": {
   "subject": "Rhetoric, Poetics, And Practical Criticism",
   "teacher": "Dr. Archana Sinha"
  },
  "Saturday-3": {
   "subject": "Activity",
   "teacher": "Dr. Anurag Ambasta"
  },
  "Saturday-4": {
   "subject": "Foundation & Mentoring",
   "teacher": "Sr. Dr. Grace, SCSC / Dr. Sana Asif"
  }
 },
 "BA (Eco.)-1": {
  "Monday-1": {
   "subject": "Introductory Microeconomics",
   "teacher": "Dr. Shilpi Kavita"
  },
  "Monday-2": {
   "subject": "Fundamentals of Financial Accounting",
   "teacher": "Ms. Tanya"
  },
  "Monday-3": {
   "subject": "Data Analysis Using Excel",
   "teacher": "Dr. Mukesh Kumar",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Tuesday-1": {
   "subject": "Introductory Microeconomics",
   "teacher": "Dr. Shilpi Kavita"
  },
  "Tuesday-2": {
   "subject": "Functional English",
   "teacher": "Dr. Sameer Hasan"
  },
  "Tuesday-3": {
   "subject": "Fundamentals of Financial Accounting",
   "teacher": "Ms. Tanya"
  },
  "Tuesday-4": {
   "subject": "Mathematical Methods In Economics",
   "teacher": "Ms. Riya Mishra"
  },
  "Tuesday-6": {
   "subject": "Data Analysis Using Excel",
   "teacher": "Dr. Mukesh Kumar",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Wednesday-1": {
   "subject": "Introductory Microeconomics",
   "teacher": "Dr. Shilpi Kavita"
  },
  "Wednesday-2": {
   "subject": "Data Analysis Using Excel",
   "teacher": "Dr. Mukesh Kumar",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Wednesday-3": {
   "subject": "Functional English",
   "teacher": "Dr. Sameer Hasan"
  },
  "Wednesday-4": {
   "subject": "Mathematical Methods In Economics",
   "teacher": "Ms. Riya Mishra"
  },
  "Wednesday-5": {
   "subject": "Fundamentals of Financial Accounting",
   "teacher": "Ms. Tanya"
  },
  "Thursday-2": {
   "subject": "Mathematical Methods In Economics",
   "teacher": "Ms. Riya Mishra"
  },
  "Thursday-3": {
   "subject": "Indian Knowledge System (Iks): Culture, Civilization & Vision",
   "teacher": "Mr. Sumit Ram"
  },
  "Thursday-4": {
   "subject": "Gender, Sexuality And Culture",
   "teacher": "Mr. Abhishek Anand"
  },
  "Thursday-5": {
   "subject": "Fundamentals of Financial Accounting",
   "teacher": "Ms. Tanya"
  },
  "Thursday-6": {
   "subject": "Data Analysis Using Excel",
   "teacher": "Dr. Mukesh Kumar",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Friday-1": {
   "subject": "Gender, Sexuality And Culture",
   "teacher": "Mr. Abhishek Anand"
  },
  "Friday-2": {
   "subject": "Indian Knowledge System (Iks): Culture, Civilization & Vision",
   "teacher": "Mr. Sumit Ram"
  },
  "Friday-3": {
   "subject": "Introductory Microeconomics",
   "teacher": "Dr. Shilpi Kavita"
  },
  "Saturday-1": {
   "subject": "Gender, Sexuality And Culture",
   "teacher": "Mr. Abhishek Anand"
  },
  "Saturday-2": {
   "subject": "Mathematical Methods In Economics",
   "teacher": "Ms. Riya Mishra"
  },
  "Saturday-3": {
   "subject": "Foundation & Mentoring",
   "teacher": "Mr. Bidyanand Choudhary / Ms. Riya Mishra"
  },
  "Saturday-4": {
   "subject": "Activity",
   "teacher": "Ms. Riya Mishra"
  }
 },
 "BA (Eco.)-2": {
  "Monday-1": {
   "subject": "Intermediate Microeconomics",
   "teacher": "Mr. Bidyanand Choudhary"
  },
  "Monday-2": {
   "subject": "Intermediate Macroeconomics",
   "teacher": "Dr. Shilpi Kavita"
  },
  "Monday-4": {
   "subject": "Financial Literacy",
   "teacher": "Dr. Rachna Thakkar"
  },
  "Monday-6": {
   "subject": "SPSS For Data Analytics LAB (BA Eco 2)",
   "teacher": "Dr. Kalpana Kumari",
   "room": "Computer Lab 5",
   "building": "University Building",
   "isLab": true
  },
  "Tuesday-1": {
   "subject": "Functional Hindi",
   "teacher": "Fr. Edward Mendonca, SJ"
  },
  "Tuesday-2": {
   "subject": "Basics Of Taxation & Gst",
   "teacher": "Ms. Rina Kumari"
  },
  "Tuesday-3": {
   "subject": "Intermediate Macroeconomics",
   "teacher": "Dr. Shilpi Kavita"
  },
  "Tuesday-4": {
   "subject": "Organisational Behaviour",
   "teacher": "Dr. Shalu Kumari"
  },
  "Tuesday-6": {
   "subject": "SPSS For Data Analytics LAB (BA Eco 2)",
   "teacher": "Dr. Kalpana Kumari",
   "room": "Computer Lab 5",
   "building": "University Building",
   "isLab": true
  },
  "Wednesday-1": {
   "subject": "Organisational Behaviour",
   "teacher": "Dr. Shalu Kumari"
  },
  "Wednesday-2": {
   "subject": "Basics Of Taxation & Gst",
   "teacher": "Ms. Rina Kumari"
  },
  "Wednesday-3": {
   "subject": "Financial Literacy",
   "teacher": "Dr. Rachna Thakkar"
  },
  "Thursday-2": {
   "subject": "Intermediate Microeconomics",
   "teacher": "Mr. Bidyanand Choudhary"
  },
  "Thursday-3": {
   "subject": "SPSS For Data Analytics LAB (BA Eco 2)",
   "teacher": "Dr. Kalpana Kumari",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Thursday-4": {
   "subject": "Intermediate Macroeconomics",
   "teacher": "Dr. Shilpi Kavita"
  },
  "Thursday-5": {
   "subject": "Basics Of Taxation & Gst",
   "teacher": "Ms. Rina Kumari"
  },
  "Friday-1": {
   "subject": "Intermediate Macroeconomics",
   "teacher": "Dr. Shilpi Kavita"
  },
  "Friday-2": {
   "subject": "Basics Of Taxation & Gst",
   "teacher": "Ms. Rina Kumari"
  },
  "Friday-3": {
   "subject": "SPSS For Data Analytics LAB (BA Eco 2)",
   "teacher": "Dr. Kalpana Kumari",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Friday-4": {
   "subject": "Functional Hindi",
   "teacher": "Ms. Fabiola Barla"
  },
  "Friday-5": {
   "subject": "Intermediate Microeconomics",
   "teacher": "Mr. Bidyanand Choudhary"
  },
  "Saturday-1": {
   "subject": "Intermediate Microeconomics",
   "teacher": "Mr. Bidyanand Choudhary"
  },
  "Saturday-2": {
   "subject": "Organisational Behaviour",
   "teacher": "Dr. Shalu Kumari"
  },
  "Saturday-3": {
   "subject": "Activity",
   "teacher": "Dr. Shilpi Kavita"
  },
  "Saturday-4": {
   "subject": "Foundation & Mentoring",
   "teacher": "Dr. Shilpi Kavita"
  }
 },
 "BBA (IB)-3": {
  "Monday-1": {
   "subject": "Entrepreneurship Development Programme",
   "teacher": "Dr. Kalpana Kumari"
  },
  "Monday-2": {
   "subject": "Ojt/Internship And Viva",
   "teacher": "Dr. Kalpana Kumari"
  },
  "Monday-3": {
   "subject": "Security Analysis & Portfolio Management",
   "teacher": "Dr. Rachna Thakkar"
  },
  "Monday-4": {
   "subject": "Strategic Management",
   "teacher": "Ms. Shilpa Sharma"
  },
  "Monday-5": {
   "subject": "Retail Management",
   "teacher": "Dr. Shilpi Kavita"
  },
  "Tuesday-1": {
   "subject": "International Financial System",
   "teacher": "Ms. Riya Mishra"
  },
  "Tuesday-3": {
   "subject": "Strategic Management",
   "teacher": "Ms. Shilpa Sharma"
  },
  "Tuesday-4": {
   "subject": "Retail Management",
   "teacher": "Dr. Shilpi Kavita"
  },
  "Wednesday-1": {
   "subject": "Security Analysis & Portfolio Management",
   "teacher": "Dr. Rachna Thakkar"
  },
  "Wednesday-2": {
   "subject": "Placement Seminar",
   "teacher": ""
  },
  "Wednesday-3": {
   "subject": "Entrepreneurship Development Programme",
   "teacher": "Dr. Kalpana Kumari"
  },
  "Thursday-1": {
   "subject": "International Financial System",
   "teacher": "Ms. Riya Mishra"
  },
  "Thursday-2": {
   "subject": "Entrepreneurship Development Programme",
   "teacher": "Dr. Kalpana Kumari"
  },
  "Thursday-3": {
   "subject": "Retail Management",
   "teacher": "Dr. Shilpi Kavita"
  },
  "Thursday-4": {
   "subject": "Security Analysis & Portfolio Management",
   "teacher": "Dr. Rachna Thakkar"
  },
  "Friday-1": {
   "subject": "International Financial System",
   "teacher": "Ms. Riya Mishra"
  },
  "Friday-2": {
   "subject": "Security Analysis & Portfolio Management",
   "teacher": "Dr. Rachna Thakkar"
  },
  "Friday-3": {
   "subject": "International Financial System",
   "teacher": "Ms. Riya Mishra"
  },
  "Friday-4": {
   "subject": "Strategic Management",
   "teacher": "Ms. Shilpa Sharma"
  },
  "Friday-5": {
   "subject": "Entrepreneurship Development Programme",
   "teacher": "Dr. Kalpana Kumari"
  },
  "Saturday-1": {
   "subject": "Strategic Management",
   "teacher": "Ms. Shilpa Sharma"
  },
  "Saturday-2": {
   "subject": "Retail Management",
   "teacher": "Dr. Shilpi Kavita"
  },
  "Saturday-3": {
   "subject": "Activity",
   "teacher": "Dr. Rachna Thakkar"
  },
  "Saturday-4": {
   "subject": "Foundation & Mentoring",
   "teacher": "Dr. Kalpana Kumari"
  }
 },
 "BA (Pol.Sc.)-1": {
  "Monday-1": {
   "subject": "Indian Knowledge System (Iks): Culture, Civilization & Vision",
   "teacher": "Mr. Abhishek Anand"
  },
  "Monday-2": {
   "subject": "Fundamentals of Political Science",
   "teacher": "Mr. Sumit Ram"
  },
  "Monday-3": {
   "subject": "Data Analysis Using Excel",
   "teacher": "Dr. Mukesh Kumar",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Monday-4": {
   "subject": "Critical Thinking and Creative Expression",
   "teacher": "Dr. Archana Sinha"
  },
  "Monday-5": {
   "subject": "Constitution, Development and Democracy in India",
   "teacher": "Dr. Somprity"
  },
  "Tuesday-1": {
   "subject": "Fundamentals of Political Science",
   "teacher": "Mr. Sumit Ram"
  },
  "Tuesday-2": {
   "subject": "Constitution, Development and Democracy in India",
   "teacher": "Dr. Somprity"
  },
  "Tuesday-3": {
   "subject": "Critical Thinking and Creative Expression",
   "teacher": "Dr. Archana Sinha"
  },
  "Tuesday-4": {
   "subject": "Indian Knowledge System (Iks): Culture, Civilization & Vision",
   "teacher": "Mr. Abhishek Anand"
  },
  "Tuesday-6": {
   "subject": "Data Analysis Using Excel",
   "teacher": "Dr. Mukesh Kumar",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Wednesday-1": {
   "subject": "Functional English",
   "teacher": "Sr. Dr. Grace, SCSC"
  },
  "Wednesday-2": {
   "subject": "Data Analysis Using Excel",
   "teacher": "Dr. Mukesh Kumar",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Wednesday-3": {
   "subject": "Fundamentals of Political Science",
   "teacher": "Mr. Sumit Ram"
  },
  "Thursday-2": {
   "subject": "Critical Thinking and Creative Expression",
   "teacher": "Dr. Archana Sinha"
  },
  "Thursday-3": {
   "subject": "Constitution, Development and Democracy in India",
   "teacher": "Dr. Somprity"
  },
  "Thursday-4": {
   "subject": "Gender, Sexuality And Culture",
   "teacher": "Mr. Abhishek Anand"
  },
  "Thursday-5": {
   "subject": "Fundamentals of Political Science",
   "teacher": "Mr. Sumit Ram"
  },
  "Thursday-6": {
   "subject": "Data Analysis Using Excel",
   "teacher": "Dr. Mukesh Kumar",
   "room": "Computer Lab 3",
   "building": "University Building",
   "isLab": true
  },
  "Friday-1": {
   "subject": "Gender, Sexuality And Culture",
   "teacher": "Mr. Abhishek Anand"
  },
  "Friday-2": {
   "subject": "Critical Thinking and Creative Expression",
   "teacher": "Dr. Archana Sinha"
  },
  "Friday-3": {
   "subject": "Functional English",
   "teacher": "Sr. Dr. Grace, SCSC"
  },
  "Saturday-1": {
   "subject": "Gender, Sexuality And Culture",
   "teacher": "Mr. Abhishek Anand"
  },
  "Saturday-2": {
   "subject": "Constitution, Development and Democracy in India",
   "teacher": "Dr. Somprity"
  },
  "Saturday-3": {
   "subject": "Foundation & Mentoring",
   "teacher": "Mr. Sumit Ram"
  },
  "Saturday-4": {
   "subject": "Activity",
   "teacher": "Mr. Sumit Ram / Dr. Somprity"
  }
 }
};

const seedClassMeta = [
  { code: "B.Com-1 A", program: "B.Com", section: "A", semester: "1st", part: "I" },
  { code: "B.Com-1 B", program: "B.Com", section: "B", semester: "1st", part: "I" },
  { code: "B.Com-2 A", program: "B.Com", section: "A", semester: "3rd", part: "II" },
  { code: "B.Com-2 B", program: "B.Com", section: "B", semester: "3rd", part: "II" },
  { code: "M.Com-1", program: "M.Com", section: "-", semester: "1st", part: "PG" },
  { code: "BCP-3", program: "BCP", section: "-", semester: "5th", part: "III" },
  { code: "BBA-1 A", program: "BBA", section: "A", semester: "1st", part: "I" },
  { code: "BBA-1 B", program: "BBA", section: "B", semester: "1st", part: "I" },
  { code: "BBA-1 C", program: "BBA", section: "C", semester: "1st", part: "I" },
  { code: "BBA-1 D", program: "BBA", section: "D", semester: "1st", part: "I" },
  { code: "BBA-1 E", program: "BBA", section: "E", semester: "1st", part: "I" },
  { code: "BBA-1 F", program: "BBA", section: "F", semester: "1st", part: "I" },
  { code: "BBA-2 A", program: "BBA", section: "A", semester: "3rd", part: "II" },
  { code: "BBA-2 B", program: "BBA", section: "B", semester: "3rd", part: "II" },
  { code: "BBA-2 C", program: "BBA", section: "C", semester: "3rd", part: "II" },
  { code: "BBA-2 D", program: "BBA", section: "D", semester: "3rd", part: "II" },
  { code: "BBA-3 A", program: "BBA", section: "A", semester: "5th", part: "III" },
  { code: "BBA-3 B", program: "BBA", section: "B", semester: "5th", part: "III" },
  { code: "BBA (IB)-3", program: "BBA (IB)", section: "-", semester: "5th", part: "III" },
  { code: "BCA-1 A", program: "BCA", section: "A", semester: "1st", part: "I" },
  { code: "BCA-1 B", program: "BCA", section: "B", semester: "1st", part: "I" },
  { code: "BCA-1 C", program: "BCA", section: "C", semester: "1st", part: "I" },
  { code: "BCA-1 D", program: "BCA", section: "D", semester: "1st", part: "I" },
  { code: "BCA-2 A", program: "BCA", section: "A", semester: "3rd", part: "II" },
  { code: "BCA-2 B", program: "BCA", section: "B", semester: "3rd", part: "II" },
  { code: "BCA-2 C", program: "BCA", section: "C", semester: "3rd", part: "II" },
  { code: "BCA-2 D", program: "BCA", section: "D", semester: "3rd", part: "II" },
  { code: "BCA-3 A", program: "BCA", section: "A", semester: "5th", part: "III" },
  { code: "BCA-3 B", program: "BCA", section: "B", semester: "5th", part: "III" },
  { code: "BCA-3 C", program: "BCA", section: "C", semester: "5th", part: "III" },
  { code: "BA (MC)-1", program: "BA MC", section: "-", semester: "1st", part: "I" },
  { code: "BA (MC)-2", program: "BA MC", section: "-", semester: "3rd", part: "II" },
  { code: "BA (JMC)-3", program: "BA JMC", section: "-", semester: "5th", part: "III" },
  { code: "BA (Eng.)-1", program: "BA English", section: "-", semester: "1st", part: "I" },
  { code: "BA (Eng.)-2", program: "BA English", section: "-", semester: "3rd", part: "II" },
  { code: "BA (Eco.)-1", program: "BA Economics", section: "-", semester: "1st", part: "I" },
  { code: "BA (Eco.)-2", program: "BA Economics", section: "-", semester: "3rd", part: "II" },
  { code: "BA (Pol.Sc.)-1", program: "BA Political Science", section: "-", semester: "1st", part: "I" },
];

const seedClasses = seedClassMeta.map((m) => ({
  id: uid("cls"),
  ...m,
  schedule: seedSchedule[m.code] || {},
}));

const seedStaffNames = [
  "Dr. Piyush R Sahay", "Ms. Shilpa Sharma", "Mr. Arindam Roy", "Dr. Upasana", "Dr. Jyotsna Rai",
  "Ms. Neha Pradhan", "Dr. Anas Rayees", "Dr. Prakash Kumar Upadhyay", "Dr. Mukesh Kumar", "Dr. Rakesh Pathak",
  "Dr. Piyush Verma", "Dr. Supriya Shree", "Ms. Vandana Verma", "Mr. Sumit Kumar", "Ms. Kumari Sneha",
  "Mr. Abhijit Vibhas", "Mr. Raju Kumar", "Ms. Akanksha Giri", "Ms. Sonam Kumari", "Dr. Ashok Kumar",
  "Dr. Rachna Thakkar", "Dr. Farhan Khalid", "Dr. Manish Kumar", "Ms. Priya Gupta", "Ms. Tracy J Reid",
  "Ms. Shweta Ranjan", "Ms. Rina Kumari", "Ms. Tanya", "Mr. Ajit Kumar", "Dr. Shilpi Kavita",
  "Dr. Kalpana Kumari", "Mr. Bidyanand Choudhary", "Ms. Riya Mishra", "Mr. Vikas Kumar", "Ms. Priyanka Singh",
  "Mr. Manoj Kumar Das", "Fr. Dr. Prem Lal Lucas, SJ", "Dr. Anurag Ambasta", "Dr. Archana Sinha",
  "Sr. Dr. Grace, SCSC", "Mr. Abhishek Anand", "Dr. Sana Asif", "Dr. Sameer Hasan", "Dr. Somprity",
  "Mr. Sumit Ram", "Dr. Shalu Kumari", "Fr. Dr. Martin Poras, SJ", "Fr. Dr. Sherry George, SJ",
  "Fr. Dr. Alphonse Sebastian, SJ", "Fr. Edward Mendonca, SJ", "Ms. Fabiola Barla",
];
const seedStaff = seedStaffNames.map((name) => ({ id: uid("stf"), name, department: "" }));

/* Foundation & Mentoring / Activity duty roster.
   Source of truth: Faculty_Duty_Roster.docx (supersedes the earlier PDF-based list).
   Part I classes: 3rd hour = F&M, 4th hour = Activity.
   Part II/III classes: 4th hour = F&M, 3rd hour = Activity.
   Where a cell listed more than one name, the FIRST name is the professor of
   record for that duty; anyone listed after "/" is kept as a backup/optional
   name for that same slot — not a co-equal assignment. */
const PO = (primary, ...options) => ({ primary, options: options.filter(Boolean) });

const seedCoordinators = [
  { code: "BBA-1 A", part: "I", fm: PO("Ms. Shilpa Sharma"), activity: PO("Ms. Neha Pradhan", "Dr. Manish Kumar") },
  { code: "BBA-1 B", part: "I", fm: PO("Ms. Tanya"), activity: PO("Dr. Sameer Hasan") },
  { code: "BBA-1 C", part: "I", fm: PO("Dr. Somprity", "Dr. Shalu Kumari"), activity: PO("Dr. Anas Rayees", "Mr. Ajit Kumar") },
  { code: "BBA-1 D", part: "I", fm: PO("Ms. Shweta Ranjan", "Mr. Ajit Kumar"), activity: PO("Ms. Shweta Ranjan") },
  { code: "BBA-1 E", part: "I", fm: PO("Dr. Manish Kumar", "Dr. Anas Rayees"), activity: PO("Ms. Tanya") },
  { code: "BBA-1 F", part: "I", fm: PO("Dr. Sameer Hasan"), activity: PO("Mr. Raju Kumar") },
  { code: "BCA-1 A", part: "I", fm: PO("Dr. Supriya Shree", "Ms. Neha Pradhan"), activity: PO("Dr. Shalu Kumari") },
  { code: "BCA-1 B", part: "I", fm: PO("Ms. Akanksha Giri"), activity: PO("Dr. Supriya Shree") },
  { code: "BCA-1 C", part: "I", fm: PO("Ms. Sonam Kumari"), activity: PO("Ms. Akanksha Giri") },
  { code: "BCA-1 D", part: "I", fm: PO("Mr. Sumit Kumar"), activity: PO("Ms. Akanksha Giri") },
  { code: "B.Com-1 A", part: "I", fm: PO("Dr. Farhan Khalid", "Ms. Riya Mishra"), activity: PO("Dr. Farhan Khalid") },
  { code: "B.Com-1 B", part: "I", fm: PO("Ms. Rina Kumari"), activity: PO("Ms. Rina Kumari") },
  { code: "BA (Eng.)-1", part: "I", fm: PO("Dr. Archana Sinha"), activity: PO("Dr. Archana Sinha") },
  { code: "BA (Eco.)-1", part: "I", fm: PO("Mr. Bidyanand Choudhary", "Ms. Riya Mishra"), activity: PO("Ms. Riya Mishra") },
  { code: "BA (MC)-1", part: "I", fm: PO("Mr. Abhishek Anand", "Mr. Raju Kumar"), activity: PO("Mr. Abhishek Anand", "Ms. Shilpa Sharma") },
  { code: "BA (Pol.Sc.)-1", part: "I", fm: PO("Dr. Shilpi Ghosh"), activity: PO("Dr. Shilpi Ghosh", "Dr. Somprity"), flag: true },
  { code: "BBA-2 A", part: "II", fm: PO("Ms. Tracy J Reid"), activity: PO("Sr. Dr. Grace, SCSC", "Ms. Sonam Kumari") },
  { code: "BBA-2 B", part: "II", fm: PO("Dr. Upasana"), activity: PO("Dr. Jyotsna Rai") },
  { code: "BBA-2 C", part: "II", fm: PO("Mr. Arindam Roy"), activity: PO("Dr. Mukesh Kumar") },
  { code: "BBA-2 D", part: "II", fm: PO("Dr. Jyotsna Rai"), activity: PO("Mr. Arindam Roy") },
  { code: "BCA-2 A", part: "II", fm: PO("Ms. Vandana Verma"), activity: PO("Dr. Upasana") },
  { code: "BCA-2 B", part: "II", fm: PO("Mr. Abhijit Vibhas"), activity: PO("Ms. Kumari Sneha") },
  { code: "BCA-2 C", part: "II", fm: PO("Dr. Rakesh Pathak"), activity: PO("Mr. Abhijit Vibhas") },
  { code: "BCA-2 D", part: "II", fm: PO("Ms. Kumari Sneha"), activity: PO("Dr. Prakash Kumar Upadhyay") },
  { code: "B.Com-2 A", part: "II", fm: PO("Dr. Ashok Kumar"), activity: PO("Dr. Ashok Kumar") },
  { code: "B.Com-2 B", part: "II", fm: PO("Dr. Rachna Thakkar"), activity: PO("Dr. Kalpana Kumari") },
  { code: "BA (Eng.)-2", part: "II", fm: PO("Sr. Dr. Grace, SCSC"), activity: PO("Dr. Anurag Ambasta") },
  { code: "BA (Eco.)-2", part: "II", fm: PO("Dr. Shilpi Kavita"), activity: PO("Dr. Shilpi Kavita") },
  { code: "BA (MC)-2", part: "II", fm: PO("Mr. Vikas Kumar"), activity: PO("Mr. Vikas Kumar") },
  { code: "BBA-3 A", part: "III", fm: PO("Dr. Piyush R Sahay"), activity: PO("Dr. Piyush R Sahay") },
  { code: "BBA-3 B", part: "III", fm: PO("Dr. Anurag Ambasta"), activity: PO("Ms. Priya Gupta") },
  { code: "BCA-3 A", part: "III", fm: PO("Dr. Prakash Kumar Upadhyay"), activity: PO("Dr. Piyush Verma") },
  { code: "BCA-3 B", part: "III", fm: PO("Dr. Mukesh Kumar"), activity: PO("Dr. Rakesh Pathak") },
  { code: "BCA-3 C", part: "III", fm: PO("Dr. Piyush Verma"), activity: PO("Ms. Vandana Verma") },
  { code: "BCP-3", part: "III", fm: PO("Ms. Priya Gupta", "Mr. Bidyanand Choudhary", "Mr. Sumit Kumar"), activity: PO("Ms. Tracy J Reid") },
  { code: "BA (JMC)-3", part: "III", fm: PO("Ms. Priyanka Singh"), activity: PO("Ms. Priyanka Singh") },
  { code: "BBA (IB)-3", part: "III", fm: PO("Dr. Kalpana Kumari"), activity: PO("Dr. Rachna Thakkar") },
];

const SEED_TERM = { id: "term_odd2026", name: "Odd Semester 2026", current: true };

// Built-in copy of the odd-semester data. It is only ever used when an admin
// presses "Load the built-in odd-semester data" on an empty database — the
// Google Sheet is always the source of truth.
const seedState = {
  terms: [SEED_TERM],
  classes: seedClasses.map((c) => ({ ...c, term: SEED_TERM.id })),
  staff: seedStaff.map((s) => ({ ...s, status: "Active" })),
  coordinators: seedCoordinators.map((r) => ({ ...r, term: SEED_TERM.id })),
  absences: [],
  substitutions: [],
  log: [{ id: uid("log"), ts: Date.now(), text: "Desk initialised: all 38 class timetables (incl. M.Com I), full staff list, and the F&M/Activity coordinator list loaded from source PDFs." }],
};

/* Adds (or refreshes) the Even Semester 2026 timetable in a dataset and makes
   it the current semester. Absences, substitutions and other semesters are
   left untouched. Faculty who joined are added; faculty with no classes this
   semester are marked "Left" so they aren't offered as substitutes (switch
   any of them back to Active on the Faculty page). */
function applyEven2026(draft) {
  const T = EVEN_2026.term;
  let term = draft.terms.find((t) => t.id === T.id) || draft.terms.find((t) => t.name === T.name);
  if (term) {
    draft.classes = draft.classes.filter((c) => c.term !== term.id);
    draft.coordinators = draft.coordinators.filter((r) => r.term !== term.id);
  } else {
    term = { id: T.id, name: T.name, current: false };
    draft.terms.push(term);
  }
  draft.terms.forEach((t) => { t.current = t.id === term.id; });
  for (const c of EVEN_2026.classes) draft.classes.push({ ...structuredClone(c), term: term.id });
  for (const r of EVEN_2026.coordinators) draft.coordinators.push({ ...structuredClone(r), term: term.id });
  const teaching = new Set(EVEN_2026.faculty);
  for (const name of EVEN_2026.faculty) {
    const rec = draft.staff.find((x) => x.name === name);
    if (!rec) draft.staff.push({ id: uid("stf"), name, department: "", status: "Active" });
    else if (rec.status === "Left") rec.status = "Active";
  }
  // Not continuing (Dr. Farhan Khalid — Dr. Alok Baran takes his classes): removed from the faculty list.
  draft.staff = draft.staff.filter((x) => !(EVEN_2026.removedFaculty || []).includes(x.name));
  for (const name of EVEN_2026.notTeaching) {
    const rec = draft.staff.find((x) => x.name === name);
    if (rec && !teaching.has(name)) rec.status = "Left";
  }
  draft.log = [{ id: uid("log"), ts: Date.now(), text: `Loaded ${T.name}: ${EVEN_2026.classes.length} class timetables (UG + M.Com), F&M / Activity roster, ${EVEN_2026.newFaculty.length} new faculty.` }, ...(draft.log || [])].slice(0, 300);
  return draft;
}

// What "Load the built-in timetable" puts into an empty Sheet: the Even
// Semester 2026 timetable and roster, with the faculty list. (The odd-semester
// timetable above is not loaded, so the Sheet holds only the current semester.)
const fullSeedState = applyEven2026(structuredClone({ ...seedState, terms: [], classes: [], coordinators: [], log: [] }));

const emptyState = normalizeState({ terms: [], classes: [], staff: [], coordinators: [], absences: [], substitutions: [], log: [] });

// Data an older, browser-only version of this app saved on this device.
function readOldBrowserData() {
  try {
    const raw = localStorage.getItem("xu-storage:xu-registrar-state-v1");
    if (!raw) return null;
    const parsed = JSON.parse(JSON.parse(raw));
    return parsed && parsed.classes ? parsed : null;
  } catch { return null; }
}

/* ============================= STORAGE HOOK ============================= */
/* All data lives in the Google Sheet (see apps-script/Code.gs). Each change is
   sent as the tabs it touched, tagged with the version it was based on. If
   someone else saved in between, the change is re-applied on top of their
   data and sent again, so no one's work is overwritten. */

function useSheetState(getCreds) {
  const [state, setState] = useState(emptyState);
  const [status, setStatus] = useState("loading"); // loading | ready | saving | saved | error | offline | unconfigured
  const [dbEmpty, setDbEmpty] = useState(false);
  const [schema, setSchema] = useState(2);
  const [lastError, setLastError] = useState("");
  const remote = useRef({ state: emptyState, version: null });
  const queue = useRef(Promise.resolve());
  const pending = useRef(0);

  const pull = useCallback(async () => {
    const r = await loadRemote();
    const next = normalizeState(r.state);
    remote.current = { state: next, version: r.version };
    setState(next);
    setDbEmpty(r.empty);
    setSchema(r.schema);
    return r;
  }, []);

  useEffect(() => {
    if (!isConfigured()) { setStatus("unconfigured"); return; }
    pull().then(() => setStatus("ready")).catch(() => setStatus("offline"));
  }, [pull]);

  // Pick up other people's changes.
  useEffect(() => {
    if (!isConfigured()) return;
    const check = async () => {
      if (pending.current > 0 || document.visibilityState !== "visible") return;
      try {
        const v = await fetchVersion();
        if (v !== remote.current.version && pending.current === 0) await pull();
        setStatus((s) => (s === "offline" ? "ready" : s));
      } catch { setStatus("offline"); }
    };
    const t = setInterval(check, REFRESH_EVERY_MS);
    window.addEventListener("focus", check);
    return () => { clearInterval(t); window.removeEventListener("focus", check); };
  }, [pull]);

  const commit = useCallback((mutator) => {
    pending.current += 1;
    setState((cur) => mutator(structuredClone(cur))); // show the change straight away
    setStatus("saving");
    queue.current = queue.current.then(async () => {
      try {
        for (let attempt = 0; attempt < 4; attempt++) {
          const base = remote.current;
          const next = normalizeState(mutator(structuredClone(base.state)));
          const tables = changedTables(base.state, next);
          if (Object.keys(tables).length === 0) { setStatus("ready"); return; }
          const res = await saveRemote(tables, base.version, getCreds());
          if (res.ok) {
            remote.current = { state: next, version: res.version };
            setDbEmpty(false);
            if (pending.current === 1) setState(next);
            setStatus("saved");
            setTimeout(() => setStatus((s) => (s === "saved" ? "ready" : s)), 1500);
            return;
          }
          if (res.auth === false) throw new Error(res.error || "Not signed in as an admin.");
          if (res.conflict || res.busy) { await pull(); continue; }
          throw new Error(res.error || "Save failed");
        }
        throw new Error("The Sheet kept changing underneath this save — please try again.");
      } catch (e) {
        setLastError(String(e.message || e));
        setStatus("error");
        setState(remote.current.state); // undo the change on screen; it was not saved
      } finally {
        pending.current -= 1;
      }
    });
    return queue.current;
  }, [getCreds, pull]);

  const refresh = useCallback(async () => {
    try { await pull(); setStatus("ready"); } catch { setStatus("offline"); }
  }, [pull]);

  return { state, commit, status, dbEmpty, lastError, refresh, schema };
}

/* ============================= APP ============================= */

export default function App() {
  const [creds, setCreds] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem("xu-admin") || "null"); } catch { return null; }
  });
  const credsRef = useRef(creds);
  useEffect(() => { credsRef.current = creds; }, [creds]);
  const getCreds = useCallback(() => credsRef.current, []);

  const { state, commit, status, dbEmpty, lastError, refresh, schema } = useSheetState(getCreds);
  const [tab, setTab] = useState("dashboard");
  const [role, setRole] = useState(() => (creds ? "coordinator" : "viewer")); // coordinator | viewer
  const [showLogin, setShowLogin] = useState(false);
  const [termId, setTermId] = useState(null);

  const canEdit = role === "coordinator" && !!creds;

  const goCoordinator = () => { if (creds) setRole("coordinator"); else setShowLogin(true); };
  const signedIn = (c) => {
    sessionStorage.setItem("xu-admin", JSON.stringify(c));
    credsRef.current = c;
    setCreds(c); setRole("coordinator"); setShowLogin(false);
  };
  const signOut = () => { sessionStorage.removeItem("xu-admin"); credsRef.current = null; setCreds(null); setRole("viewer"); };

  /* ---- semester (term) ---- */
  const currentTerm = state.terms.find((t) => t.current) || state.terms[0];
  const activeTerm = state.terms.find((t) => t.id === termId) || currentTerm;
  const termState = useMemo(() => ({
    ...state,
    classes: state.classes.filter((c) => c.term === activeTerm?.id),
    coordinators: state.coordinators.filter((r) => r.term === activeTerm?.id),
  }), [state, activeTerm]);

  const update = useCallback((mutator) => commit(mutator), [commit]);
  const persist = useCallback((next) => commit(() => next), [commit]);

  const addLog = (draft, text) => {
    draft.log = [{ id: uid("log"), ts: Date.now(), by: creds?.user || "", text }, ...draft.log].slice(0, 300);
    return draft;
  };

  /* ---- derived maps ---- */
  const teacherIndex = useMemo(() => {
    // name -> array of {classCode, day, period, subject, room, building}
    const idx = {};
    for (const cls of termState.classes) {
      for (const [key, slot] of Object.entries(cls.schedule || {})) {
        if (!slot?.teacher) continue;
        const [day, period] = key.split("-");
        const names = slot.teacher.split("/").map((s) => s.trim()).filter(Boolean);
        for (const name of names) {
          idx[name] = idx[name] || [];
          idx[name].push({ classCode: cls.code, day, period: Number(period), clock: clockOf(cls.code, period), time: timeOf(cls.code, period), subject: slot.subject, room: slot.room, building: slot.building, isLab: !!slot.isLab });
        }
      }
    }
    return idx;
  }, [termState.classes]);

  // Faculty marked "Left" drop out of every picker and suggestion list.
  const allStaffNames = useMemo(() => {
    const left = new Set(state.staff.filter((s) => s.status === "Left").map((s) => s.name));
    const set = new Set(state.staff.filter((s) => s.status !== "Left").map((s) => s.name));
    Object.keys(teacherIndex).forEach((n) => { if (!left.has(n)) set.add(n); });
    return Array.from(set).sort();
  }, [state.staff, teacherIndex]);

  const stats = useMemo(() => {
    const loaded = termState.classes.filter((c) => Object.keys(c.schedule || {}).length > 0).length;
    const today = new Date().toISOString().slice(0, 10);
    const absentToday = state.absences.filter((a) => a.date === today).length;
    const openSubs = state.substitutions.filter((s) => !s.substituteTeacher).length;
    return { loaded, total: termState.classes.length, staff: allStaffNames.length, absentToday, openSubs };
  }, [state, termState, allStaffNames]);

  const shared = { state: termState, fullState: state, canEdit, update, addLog, allStaffNames, teacherIndex, term: activeTerm };
  const ready = status !== "loading" && status !== "unconfigured" && !(status === "offline" && state.terms.length === 0 && !dbEmpty);

  return (
    <div className="xu-root">
      <style>{CSS}</style>

      <header className="xu-header">
        <div className="xu-brand">
          <div className="xu-crest">XUP</div>
          <div>
            <div className="xu-title">XUP Faculty Substitution App</div>
            <div className="xu-subtitle">Xavier University, Patna — Timetable, Leave &amp; Substitution</div>
          </div>
        </div>
        <div className="xu-headright">
          {state.terms.length > 0 && (
            <label className="xu-termpick" title="Semester">
              <CalendarRange size={14} />
              <select value={activeTerm?.id || ""} onChange={(e) => setTermId(e.target.value)}>
                {state.terms.map((t) => <option key={t.id} value={t.id}>{t.name}{t.current ? " (current)" : ""}</option>)}
              </select>
            </label>
          )}
          <button className={`xu-save xu-save-${status}`} onClick={refresh} title={status === "error" ? lastError : "Reload the latest data from the Sheet"}>
            {status === "loading" ? "Loading…" : status === "saving" ? "Saving…" : status === "saved" ? "Saved" : status === "error" ? "Save failed" : status === "offline" ? "Offline" : status === "unconfigured" ? "Not connected" : "Synced"}
          </button>
          <div className="xu-roleswitch">
            <button className={role === "coordinator" ? "active" : ""} onClick={goCoordinator}>
              <ShieldCheck size={14} /> Coordinator
            </button>
            <button className={role === "viewer" ? "active" : ""} onClick={() => setRole("viewer")}>
              <Eye size={14} /> Viewer
            </button>
          </div>
          {creds && (
            <button className="xu-signout" onClick={signOut} title={`Signed in as ${creds.user} — sign out`}><LogOut size={14} /></button>
          )}
        </div>
      </header>

      <nav className="xu-nav">
        <NavBtn tab={tab} setTab={setTab} id="dashboard" icon={<LayoutGrid size={16} />} label="Dashboard" />
        <NavBtn tab={tab} setTab={setTab} id="finder" icon={<Search size={16} />} label="Free-Faculty Finder" />
        <NavBtn tab={tab} setTab={setTab} id="absences" icon={<UserX size={16} />} label="Absences" />
        <NavBtn tab={tab} setTab={setTab} id="subs" icon={<Repeat size={16} />} label="Substitutions" />
        <NavBtn tab={tab} setTab={setTab} id="leave" icon={<CalendarCheck size={16} />} label="Leave" />
        <NavBtn tab={tab} setTab={setTab} id="report" icon={<BarChart3 size={16} />} label="Substitution Report" />
        <NavBtn tab={tab} setTab={setTab} id="classes" icon={<CalendarDays size={16} />} label="Class Timetables" />
        <NavBtn tab={tab} setTab={setTab} id="staff" icon={<Users size={16} />} label="Faculty" />
        <NavBtn tab={tab} setTab={setTab} id="coordinators" icon={<ClipboardList size={16} />} label="F&M / Activity" />
        <NavBtn tab={tab} setTab={setTab} id="data" icon={<Building2 size={16} />} label="Data &amp; Backup" />
      </nav>

      <main className="xu-main">
        {ready && schema < 2 && (
          <div className="xu-errorbar"><AlertTriangle size={14} /> The Google Sheet's Apps Script is an older version, so leave entries, leave allowances and substitution reasons won't be saved. Paste the new apps-script/Code.gs into Apps Script and deploy a new version (README → "Updating the Apps Script").</div>
        )}
        {status === "error" && <div className="xu-errorbar"><AlertTriangle size={14} /> Your last change was not saved: {lastError}</div>}
        {!ready ? <ConnectionState status={status} /> : (
          <>
            {dbEmpty && tab !== "data" && (
              <div className="xu-errorbar xu-infobar"><AlertTriangle size={14} /> The database is empty. {canEdit ? "Open Data & Backup to load the timetable." : "Sign in as Coordinator, then open Data & Backup to load the timetable."}</div>
            )}
            {tab === "dashboard" && <Dashboard stats={stats} state={state} setTab={setTab} />}
            {tab === "finder" && <Finder {...shared} />}
            {tab === "absences" && <Absences {...shared} />}
            {tab === "subs" && <Substitutions {...shared} />}
            {tab === "report" && <MonthlyReport {...shared} />}
            {tab === "leave" && <LeaveRegister {...shared} />}
            {tab === "classes" && <ClassesView {...shared} />}
            {tab === "staff" && <StaffView {...shared} />}
            {tab === "coordinators" && <CoordinatorsView {...shared} />}
            {tab === "data" && <DataView {...shared} persist={persist} dbEmpty={dbEmpty} setTermId={setTermId} />}
          </>
        )}
      </main>

      {showLogin && <LoginModal onCancel={() => setShowLogin(false)} onSuccess={signedIn} />}
    </div>
  );
}

function ConnectionState({ status }) {
  if (status === "loading") return <div className="xu-empty"><RefreshCw size={16} className="xu-spin" /> Loading the latest data from the Google Sheet…</div>;
  if (status === "unconfigured") return (
    <div className="xu-panel">
      <h2>Not connected to the Google Sheet yet</h2>
      <p>Paste the Apps Script web app URL into <code>src/config.js</code>, then build and deploy again. The README explains each step.</p>
    </div>
  );
  return (
    <div className="xu-panel">
      <h2>Can't reach the Google Sheet</h2>
      <p>Check your internet connection, then press <b>Offline</b> at the top right to try again.</p>
    </div>
  );
}

function LoginModal({ onCancel, onSuccess }) {
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setMsg("");
    try {
      const r = await apiLogin(user.trim(), password);
      if (r.ok) onSuccess({ user: r.name, password });
      else setMsg(r.error || "Wrong admin name or password.");
    } catch {
      setMsg("Couldn't reach the Google Sheet — check your connection.");
    }
    setBusy(false);
  };

  return (
    <div className="xu-modal-backdrop" onClick={onCancel}>
      <form className="xu-modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="xu-modal-head">
          <h3>Coordinator sign-in</h3>
          <button type="button" className="xu-iconbtn" onClick={onCancel}><X size={16} /></button>
        </div>
        <label>Admin name<input autoFocus value={user} onChange={(e) => setUser(e.target.value)} placeholder="As written on the Admins tab" /></label>
        <label>Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        {msg && <span className="xu-msg">{msg}</span>}
        <div className="xu-modal-actions">
          <button type="button" className="xu-btn-ghost" onClick={onCancel}>Cancel</button>
          <button className="xu-btn" type="submit" disabled={busy || !user.trim() || !password}><ShieldCheck size={14} /> {busy ? "Checking…" : "Sign in"}</button>
        </div>
      </form>
    </div>
  );
}

function NavBtn({ tab, setTab, id, icon, label }) {
  return (
    <button className={`xu-navbtn ${tab === id ? "active" : ""}`} onClick={() => setTab(id)}>
      {icon}<span>{label}</span>
    </button>
  );
}

/* ============================= DASHBOARD ============================= */

function Dashboard({ stats, state, setTab }) {
  return (
    <div className="xu-page">
      <h1>Today at the desk</h1>
      <p className="xu-lede">A quick read of what's loaded, who's out, and what still needs covering.</p>

      <div className="xu-cards">
        <div className="xu-card">
          <div className="xu-card-num">{stats.loaded}/{stats.total}</div>
          <div className="xu-card-label">Class sections with a schedule loaded</div>
          <button className="xu-link" onClick={() => setTab("classes")}>Go load the rest <ChevronRight size={14} /></button>
        </div>
        <div className="xu-card">
          <div className="xu-card-num">{stats.staff}</div>
          <div className="xu-card-label">Faculty on file</div>
          <button className="xu-link" onClick={() => setTab("staff")}>View faculty <ChevronRight size={14} /></button>
        </div>
        <div className="xu-card xu-card-amber">
          <div className="xu-card-num">{stats.absentToday}</div>
          <div className="xu-card-label">Marked absent today</div>
          <button className="xu-link" onClick={() => setTab("absences")}>Manage absences <ChevronRight size={14} /></button>
        </div>
        <div className="xu-card xu-card-red">
          <div className="xu-card-num">{stats.openSubs}</div>
          <div className="xu-card-label">Substitutions still open</div>
          <button className="xu-link" onClick={() => setTab("subs")}>Assign cover <ChevronRight size={14} /></button>
        </div>
      </div>

      <div className="xu-panel">
        <h2>Recent activity</h2>
        <ul className="xu-loglist">
          {state.log.slice(0, 12).map((l) => (
            <li key={l.id}><span className="xu-logtime">{new Date(l.ts).toLocaleString()}{l.by ? ` · ${l.by}` : ""}</span>{l.text}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/* ============================= FREE-FACULTY FINDER ============================= */

function Finder({ state, teacherIndex, allStaffNames, canEdit, update, addLog }) {
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [clock, setClock] = useState(3);
  const day = dayFromDate(date);
  const [query, setQuery] = useState("");

  const busyThisSlot = useMemo(() => {
    const busy = new Map(); // name -> reason
    if (!day) return busy;
    for (const [name, entries] of Object.entries(teacherIndex)) {
      const hit = entries.find((e) => e.day === day && e.clock === clock);
      if (hit) busy.set(name, `${hit.classCode} · ${hit.subject}`);
    }
    // substitutions on this exact date/period also occupy someone
    for (const s of state.substitutions) {
      if (s.date === date && clockOf(s.classCode, s.period) === clock && s.substituteTeacher) {
        busy.set(s.substituteTeacher, `Covering ${s.classCode} (substitution)`);
      }
    }
    return busy;
  }, [teacherIndex, day, clock, state.substitutions, date]);

  const absentNames = useMemo(() => new Set(state.absences.filter((a) => a.date === date).map((a) => a.teacherName)), [state.absences, date]);

  const free = allStaffNames.filter((n) => !busyThisSlot.has(n) && !absentNames.has(n) && n.toLowerCase().includes(query.toLowerCase()));
  const busy = allStaffNames.filter((n) => busyThisSlot.has(n) && !absentNames.has(n) && n.toLowerCase().includes(query.toLowerCase()));
  const absent = allStaffNames.filter((n) => absentNames.has(n) && n.toLowerCase().includes(query.toLowerCase()));

  return (
    <div className="xu-page">
      <h1>Free-faculty finder</h1>
      <p className="xu-lede">Pick a date and a time to see exactly who's free, who's teaching, and who's marked absent. M.Com classes start at 7:00, so the early times cover M.Com and the later ones UG — a teacher busy in either is shown as teaching.</p>

      <div className="xu-filterbar">
        <label>Date<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label>Time
          <select value={clock} onChange={(e) => setClock(Number(e.target.value))}>
            {CLOCK.map((t) => <option key={t.c} value={t.c}>{t.time} · {clockLabel(t.c)}</option>)}
          </select>
        </label>
        <div className="xu-daychip">{day ? day : "Sunday — no classes"}</div>
        <input className="xu-search" placeholder="Search a name…" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>

      {!day && <div className="xu-empty">This date falls on a Sunday — the desk has no timetable entries for Sundays.</div>}

      {day && (
        <div className="xu-finder-grid">
          <div className="xu-finder-col">
            <div className="xu-finder-head free"><CheckCircle2 size={16} /> Free ({free.length})</div>
            <ul>{free.map((n) => <li key={n}>{n}</li>)}</ul>
            {free.length === 0 && <div className="xu-empty-mini">No one free at this slot.</div>}
          </div>
          <div className="xu-finder-col">
            <div className="xu-finder-head busy"><Users size={16} /> Teaching ({busy.length})</div>
            <ul>{busy.map((n) => <li key={n}><b>{n}</b><span>{busyThisSlot.get(n)}</span></li>)}</ul>
          </div>
          <div className="xu-finder-col">
            <div className="xu-finder-head absent"><UserX size={16} /> Absent ({absent.length})</div>
            <ul>{absent.map((n) => <li key={n}>{n}</li>)}</ul>
            {absent.length === 0 && <div className="xu-empty-mini">No absences logged for this date.</div>}
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================= ABSENCES ============================= */

// Working days (Mon–Sat) from one date to another, inclusive.
function workingDays(from, to) {
  const out = [];
  const [y1, m1, d1] = from.split("-").map(Number);
  const [y2, m2, d2] = (to || from).split("-").map(Number);
  const d = new Date(y1, m1 - 1, d1), end = new Date(y2, m2 - 1, d2);
  for (let i = 0; d <= end && i < 120; i++) {
    if (d.getDay() !== 0) out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
    d.setDate(d.getDate() + 1);
  }
  return out;
}

function Absences({ state, fullState, allStaffNames, teacherIndex, canEdit, update, addLog }) {
  const today = new Date().toISOString().slice(0, 10);
  const [date, setDate] = useState(today);
  const [toDate, setToDate] = useState("");
  const [teacherName, setTeacherName] = useState("");
  const [leaveType, setLeaveType] = useState("CL");
  const [halfDay, setHalfDay] = useState(false);
  const [reason, setReason] = useState("");
  const [filter, setFilter] = useState("");
  const [msg, setMsg] = useState("");

  const types = fullState.leaveTypes;
  const dates = useMemo(() => workingDays(date, toDate && toDate >= date ? toDate : date), [date, toDate]);
  const multi = dates.length > 1;
  const day = dayFromDate(date);
  const affectedSlots = useMemo(() => {
    if (!teacherName || !day) return [];
    return (teacherIndex[teacherName] || []).filter((e) => e.day === day);
  }, [teacherIndex, teacherName, day]);

  const already = new Set(fullState.absences.filter((a) => a.teacherName === teacherName).map((a) => a.date));
  const newDates = dates.filter((d) => !already.has(d));

  // balance before this entry
  const balance = useMemo(() => {
    if (!teacherName || !leaveType) return null;
    const t = leaveTypeOf(fullState, leaveType);
    if (!t || t.counted === false) return null;
    const yr = leaveYearOf(fullState, date);
    const taken = fullState.absences.filter((a) => a.teacherName === teacherName && a.leaveType === leaveType && leaveYearOf(fullState, a.date) === yr)
      .reduce((n, a) => n + (a.days ?? 1), 0);
    return { taken, allow: allowanceFor(fullState, teacherName, leaveType), yr };
  }, [fullState, teacherName, leaveType, date]);
  const thisEntry = multi ? newDates.length : (halfDay ? 0.5 : 1);

  const submit = () => {
    if (!canEdit || !teacherName || !date || newDates.length === 0) return;
    const days = !multi && halfDay ? 0.5 : 1;
    update((draft) => {
      for (const d of newDates) draft.absences.push({ id: uid("abs"), date: d, teacherName, leaveType, days, reason: reason.trim() });
      const span = newDates.length === 1 ? newDates[0] : `${newDates[0]} to ${newDates[newDates.length - 1]} (${newDates.length} days)`;
      return addLog(draft, `${teacherName}: ${leaveLabel(draft, leaveType)}${days === 0.5 ? " half day" : ""} on ${span}${reason.trim() ? ` — ${reason.trim()}` : ""}.`);
    });
    setMsg(`Saved — ${teacherName}, ${leaveType}, ${newDates.length === 1 ? newDates[0] : `${newDates.length} days`}.`);
    setTeacherName(""); setReason(""); setToDate(""); setHalfDay(false);
  };

  const remove = (a) => {
    if (!canEdit || !window.confirm(`Remove ${a.teacherName}'s leave on ${a.date}? Any substitution already arranged for that day stays in the register.`)) return;
    update((draft) => { draft.absences = draft.absences.filter((x) => x.id !== a.id); return addLog(draft, `Removed ${a.teacherName}'s leave on ${a.date}.`); });
  };
  const setType = (a, code) => update((draft) => {
    const r = draft.absences.find((x) => x.id === a.id); if (r) r.leaveType = code;
    return addLog(draft, `${a.teacherName}'s leave on ${a.date} changed to ${code || "no leave type"}.`);
  });

  const list = [...fullState.absences]
    .filter((a) => !filter || a.teacherName.toLowerCase().includes(filter.toLowerCase()) || (a.leaveType || "").toLowerCase() === filter.toLowerCase())
    .sort((a, b) => b.date.localeCompare(a.date) || a.teacherName.localeCompare(b.teacherName));

  return (
    <div className="xu-page">
      <h1>Absences &amp; leave</h1>
      <p className="xu-lede">Record a faculty member's leave for a day or a range of days. Their classes on those days appear under Substitutions automatically, and the days count against their leave balance on the Leave tab.</p>

      {canEdit ? (
        <div className="xu-panel">
          <h2>Record leave</h2>
          <div className="xu-formrow">
            <label>Faculty
              <select value={teacherName} onChange={(e) => { setTeacherName(e.target.value); setMsg(""); }}>
                <option value="">Select…</option>
                {allStaffNames.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <label>Leave type
              <select value={leaveType} onChange={(e) => setLeaveType(e.target.value)}>
                {types.map((t) => <option key={t.code} value={t.code}>{leaveLabel(fullState, t.code)}</option>)}
              </select>
            </label>
            <label>From<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
            <label>To (optional)<input type="date" value={toDate} min={date} onChange={(e) => { setToDate(e.target.value); if (e.target.value && e.target.value !== date) setHalfDay(false); }} /></label>
            <label className="xu-checklabel xu-halfday"><input type="checkbox" checked={halfDay} disabled={multi} onChange={(e) => setHalfDay(e.target.checked)} /> Half day</label>
          </div>
          <div className="xu-formrow">
            <label style={{ flex: 1 }}>Reason (optional)<input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Family function, conference, medical…" /></label>
            <button className="xu-btn" onClick={submit} disabled={!teacherName || newDates.length === 0}><Plus size={14} /> Save leave</button>
          </div>
          {teacherName && (
            <div className="xu-affected">
              {multi
                ? <span>{newDates.length} working day{newDates.length === 1 ? "" : "s"} (Sundays skipped){newDates.length < dates.length ? `; ${dates.length - newDates.length} already recorded` : ""}. Each day's classes will be listed under Substitutions.</span>
                : !day ? <span>{date} is a Sunday — no classes.</span>
                : already.has(date) ? <span>{teacherName} already has leave recorded on {date}.</span>
                : affectedSlots.length === 0 ? <span>No classes for {teacherName} on {day} — nothing to cover.</span>
                : <span>{teacherName} teaches <b>{affectedSlots.length}</b> period(s) on {day}: {affectedSlots.slice().sort((a, b) => a.clock - b.clock).map((s) => `P${s.period} ${s.time} (${s.classCode})`).join(", ")}.</span>}
              {balance && (
                <div className="xu-balanceline">
                  {leaveType} in {leaveYearLabel(fullState, balance.yr)}: {fmtDays(balance.taken)} taken before this
                  {balance.allow != null ? <> · <b>{fmtDays(balance.allow - balance.taken - thisEntry)}</b> left after it (of {fmtDays(balance.allow)})</> : <> · no yearly allowance set for {leaveType} yet (Leave tab)</>}
                  {balance.allow != null && balance.allow - balance.taken - thisEntry < 0 && <span className="xu-overdrawn"> — exceeds the allowance</span>}
                </div>
              )}
            </div>
          )}
          {msg && <span className="xu-msg">{msg}</span>}
        </div>
      ) : <ViewerNotice />}

      <div className="xu-panel">
        <h2>All leave recorded</h2>
        <div className="xu-filterbar">
          <input className="xu-search" placeholder="Filter by name or leave type (CL, TL, EL)…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        </div>
        <table className="xu-table">
          <thead><tr><th>Date</th><th>Faculty</th><th>Leave type</th><th>Days</th><th>Reason</th>{canEdit && <th></th>}</tr></thead>
          <tbody>
            {list.map((a) => (
              <tr key={a.id}>
                <td className="xu-nowrap">{a.date} · {(dayFromDate(a.date) || "Sun").slice(0, 3)}</td>
                <td>{a.teacherName}</td>
                <td>{canEdit ? (
                  <select className="xu-statussel" value={a.leaveType || ""} onChange={(e) => setType(a, e.target.value)}>
                    <option value="">—</option>
                    {types.map((t) => <option key={t.code} value={t.code}>{t.code}</option>)}
                  </select>
                ) : (a.leaveType || "—")}</td>
                <td>{a.days === 0.5 ? "½" : fmtDays(a.days ?? 1)}</td>
                <td>{a.reason || "—"}</td>
                {canEdit && <td><button className="xu-iconbtn" onClick={() => remove(a)}><Trash2 size={14} /></button></td>}
              </tr>
            ))}
            {list.length === 0 && <tr><td colSpan={6} className="xu-empty-mini">No leave recorded yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ============================= LEAVE REGISTER ============================= */

function LeaveRegister({ fullState, allStaffNames, canEdit, update, addLog }) {
  const state = fullState;
  const types = state.leaveTypes;
  const counted = types.filter((t) => t.counted !== false);
  const thisYear = leaveYearOf(state, new Date().toISOString().slice(0, 10));
  const years = useMemo(() => {
    const set = new Set([thisYear, ...state.absences.map((a) => leaveYearOf(state, a.date))]);
    return [...set].sort((a, b) => b - a);
  }, [state, thisYear]);
  const [year, setYear] = useState(thisYear);
  const [open, setOpen] = useState(null);
  const [filter, setFilter] = useState("");

  const people = useMemo(() => {
    const names = new Set(allStaffNames);
    state.absences.forEach((a) => { if (leaveYearOf(state, a.date) === year) names.add(a.teacherName); });
    return [...names].sort();
  }, [allStaffNames, state, year]);

  const takenBy = useMemo(() => {
    const m = {};
    for (const a of state.absences) {
      if (leaveYearOf(state, a.date) !== year) continue;
      const code = a.leaveType || "—";
      m[a.teacherName] = m[a.teacherName] || {};
      m[a.teacherName][code] = (m[a.teacherName][code] || 0) + (a.days ?? 1);
    }
    return m;
  }, [state, year]);

  const rows = people.filter((n) => n.toLowerCase().includes(filter.toLowerCase()));

  const exportCsv = () => {
    const head = ["Faculty"];
    counted.forEach((t) => head.push(`${t.code} taken`, `${t.code} allowed`, `${t.code} left`));
    types.filter((t) => t.counted === false).forEach((t) => head.push(`${t.code} taken`));
    head.push("Untyped days");
    const out = [[`Leave register — ${leaveYearLabel(state, year)}`], [], head];
    for (const n of people) {
      const r = [n];
      counted.forEach((t) => {
        const tk = takenBy[n]?.[t.code] || 0, al = allowanceFor(state, n, t.code);
        r.push(fmtDays(tk), al == null ? "" : fmtDays(al), al == null ? "" : fmtDays(al - tk));
      });
      types.filter((t) => t.counted === false).forEach((t) => r.push(fmtDays(takenBy[n]?.[t.code] || 0)));
      r.push(fmtDays(takenBy[n]?.["—"] || 0));
      out.push(r);
    }
    out.push([], ["Date", "Faculty", "Leave type", "Days", "Reason"]);
    state.absences.filter((a) => leaveYearOf(state, a.date) === year).sort((a, b) => a.date.localeCompare(b.date))
      .forEach((a) => out.push([a.date, a.teacherName, a.leaveType || "", fmtDays(a.days ?? 1), a.reason || ""]));
    downloadCsv(`leave-register-${year}.csv`, out);
  };

  return (
    <div className="xu-page">
      <h1>Leave register</h1>
      <p className="xu-lede">How much of each kind of leave every faculty member has taken this leave year, and how much is left. Leave is recorded on the Absences tab; click a name to see the dates.</p>

      <div className="xu-filterbar">
        <label>Leave year
          <select value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {years.map((y) => <option key={y} value={y}>{leaveYearLabel(state, y)}</option>)}
          </select>
        </label>
        <input className="xu-search" placeholder="Search faculty…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <button className="xu-btn" onClick={exportCsv}><Download size={14} /> Download for Excel</button>
      </div>

      <table className="xu-table xu-leavetable">
        <thead>
          <tr><th></th><th>Faculty</th>
            {counted.map((t) => <th key={t.code} title={t.name}>{t.code}<span className="xu-th-sub">taken / allowed · left</span></th>)}
            {types.filter((t) => t.counted === false).map((t) => <th key={t.code} title={t.name}>{t.code}<span className="xu-th-sub">days</span></th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((n) => {
            const isOpen = open === n;
            const entries = state.absences.filter((a) => a.teacherName === n && leaveYearOf(state, a.date) === year).sort((a, b) => a.date.localeCompare(b.date));
            return (
              <React.Fragment key={n}>
                <tr className="xu-staffrow" onClick={() => setOpen(isOpen ? null : n)}>
                  <td><ChevronRight size={14} className={`xu-chevron ${isOpen ? "open" : ""}`} /></td>
                  <td><b>{n}</b></td>
                  {counted.map((t) => {
                    const tk = takenBy[n]?.[t.code] || 0, al = allowanceFor(state, n, t.code);
                    const left = al == null ? null : al - tk;
                    return (
                      <td key={t.code} className="xu-nowrap">
                        {fmtDays(tk)}{al != null ? ` / ${fmtDays(al)}` : ""}
                        {left != null && <span className={`xu-leftchip ${left < 0 ? "neg" : left <= 1 ? "low" : ""}`}>{fmtDays(left)} left</span>}
                      </td>
                    );
                  })}
                  {types.filter((t) => t.counted === false).map((t) => <td key={t.code}>{fmtDays(takenBy[n]?.[t.code] || 0)}</td>)}
                </tr>
                {isOpen && (
                  <tr className="xu-staffdetail-row"><td colSpan={2 + types.length}>
                    {canEdit && <AllowanceEditor state={state} name={n} update={update} addLog={addLog} />}
                    {entries.length === 0 ? <div className="xu-empty-mini">No leave recorded for {n} in {leaveYearLabel(state, year)}.</div> : (
                      <table className="xu-table xu-table-inner">
                        <thead><tr><th>Date</th><th>Leave type</th><th>Days</th><th>Reason</th></tr></thead>
                        <tbody>{entries.map((a) => <tr key={a.id}><td>{a.date} · {(dayFromDate(a.date) || "Sun").slice(0, 3)}</td><td>{a.leaveType ? leaveLabel(state, a.leaveType) : "—"}</td><td>{a.days === 0.5 ? "½" : fmtDays(a.days ?? 1)}</td><td>{a.reason || "—"}</td></tr>)}</tbody>
                      </table>
                    )}
                  </td></tr>
                )}
              </React.Fragment>
            );
          })}
        </tbody>
      </table>

      {canEdit ? <LeaveSettings state={state} update={update} addLog={addLog} /> : <ViewerNotice />}
    </div>
  );
}

/* Per-person allowance, for someone whose entitlement differs from the default. */
function AllowanceEditor({ state, name, update, addLog }) {
  const counted = state.leaveTypes.filter((t) => t.counted !== false);
  const [vals, setVals] = useState(() => Object.fromEntries(counted.map((t) => {
    const own = state.leaveAllowances.find((a) => a.faculty === name && a.code === t.code);
    return [t.code, own ? String(own.days) : ""];
  })));
  const save = () => update((draft) => {
    draft.leaveAllowances = draft.leaveAllowances.filter((a) => a.faculty !== name);
    for (const [code, v] of Object.entries(vals)) if (v !== "" && !Number.isNaN(Number(v))) draft.leaveAllowances.push({ faculty: name, code, days: Number(v) });
    return addLog(draft, `Updated ${name}'s leave allowance.`);
  });
  return (
    <div className="xu-formrow xu-allowrow">
      <span className="xu-panel-note" style={{ margin: 0 }}>{name}'s own allowance (leave blank to use the default):</span>
      {counted.map((t) => (
        <label key={t.code}>{t.code}<input type="number" min="0" step="0.5" value={vals[t.code]} placeholder={t.days == null ? "—" : String(t.days)} onChange={(e) => setVals({ ...vals, [t.code]: e.target.value })} style={{ width: 80 }} /></label>
      ))}
      <button className="xu-btn xu-btn-sm" onClick={save}><Save size={13} /> Save</button>
    </div>
  );
}

function LeaveSettings({ state, update, addLog }) {
  const [rows, setRows] = useState(() => state.leaveTypes.map((t) => ({ ...t, days: t.days == null ? "" : String(t.days) })));
  const [start, setStart] = useState(String(leaveStartMonth(state)));
  const [msg, setMsg] = useState("");
  const set = (i, k, v) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const save = () => {
    const clean = rows.filter((r) => r.code.trim()).map((r) => ({ code: r.code.trim(), name: r.name.trim() || r.code.trim(), days: r.days === "" ? null : Number(r.days), counted: r.counted !== false }));
    update((draft) => {
      draft.leaveTypes = clean;
      draft.settings = { ...draft.settings, "Leave year starts": start };
      return addLog(draft, `Updated leave types and allowances (${clean.filter((t) => t.counted).map((t) => `${t.code} ${t.days ?? "—"}`).join(", ")}).`);
    });
    setMsg("Saved.");
  };
  return (
    <div className="xu-panel">
      <h2>Leave types and yearly allowance</h2>
      <p className="xu-panel-note">The default number of days each faculty member gets per leave year. Someone with a different entitlement can be given their own figure — open their row above. Leave marked "not counted" (for example on-duty) is recorded but never taken from a balance.</p>
      <table className="xu-table" style={{ marginBottom: 12 }}>
        <thead><tr><th>Code</th><th>Name</th><th>Days per year</th><th>Counted against a balance</th><th></th></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td><input className="xu-cellinput" value={r.code} onChange={(e) => set(i, "code", e.target.value)} style={{ width: 80 }} /></td>
              <td><input className="xu-cellinput" value={r.name} onChange={(e) => set(i, "name", e.target.value)} /></td>
              <td><input className="xu-cellinput" type="number" min="0" step="0.5" value={r.days} placeholder="not set" onChange={(e) => set(i, "days", e.target.value)} style={{ width: 90 }} /></td>
              <td><input type="checkbox" checked={r.counted !== false} onChange={(e) => set(i, "counted", e.target.checked)} /></td>
              <td><button className="xu-iconbtn" title="Remove this leave type" onClick={() => setRows(rows.filter((_, j) => j !== i))}><Trash2 size={14} /></button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="xu-formrow">
        <button className="xu-btn-ghost" onClick={() => setRows([...rows, { code: "", name: "", days: "", counted: true }])}><Plus size={14} /> Add a leave type</button>
        <label>Leave year starts in
          <select value={start} onChange={(e) => setStart(e.target.value)}>
            {Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={String(i + 1)}>{new Date(2000, i, 1).toLocaleString("en-IN", { month: "long" })}</option>)}
          </select>
        </label>
        <button className="xu-btn" onClick={save}><Save size={14} /> Save</button>
        {msg && <span className="xu-msg">{msg}</span>}
      </div>
    </div>
  );
}

/* ============================= SUBSTITUTIONS ============================= */

function Substitutions({ state, allStaffNames, teacherIndex, canEdit, update, addLog }) {
  const needCover = useMemo(() => {
    const rows = [];
    for (const a of state.absences) {
      const day = dayFromDate(a.date);
      if (!day) continue;
      const slots = (teacherIndex[a.teacherName] || []).filter((e) => e.day === day);
      for (const s of slots) {
        const already = state.substitutions.find((x) => x.date === a.date && x.period === s.period && x.classCode === s.classCode);
        rows.push({
          key: `${a.date}-${s.classCode}-${s.period}`,
          date: a.date, day, period: s.period, clock: s.clock, time: s.time, classCode: s.classCode, subject: s.subject,
          originalTeacher: a.teacherName, existing: already,
          reason: [a.leaveType ? leaveLabel(state, a.leaveType) : "", a.reason || ""].filter(Boolean).join(" — ") + (a.days === 0.5 ? " (half day)" : ""),
        });
      }
    }
    return rows.sort((r1, r2) => r1.date.localeCompare(r2.date) || r1.clock - r2.clock || r1.classCode.localeCompare(r2.classCode));
  }, [state.absences, state.substitutions, teacherIndex]);

  // Who is free at this row's clock time. Covering the other section of the
  // same joint class (same absent teacher, same subject) doesn't count as busy.
  const freeAt = (row) => {
    const { date, clock } = row;
    const day = dayFromDate(date);
    if (!day) return [];
    const busy = new Set();
    for (const [name, entries] of Object.entries(teacherIndex)) {
      if (entries.some((e) => e.day === day && e.clock === clock)) busy.add(name);
    }
    for (const s of state.substitutions) {
      if (s.date !== date || !s.substituteTeacher || clockOf(s.classCode, s.period) !== clock) continue;
      if (s.originalTeacher === row.originalTeacher && s.subject === row.subject) continue;
      busy.add(s.substituteTeacher);
    }
    const absentSet = new Set(state.absences.filter((a) => a.date === date).map((a) => a.teacherName));
    return allStaffNames.filter((n) => !busy.has(n) && !absentSet.has(n));
  };

  /* Who already engages this exact class (other periods), and who teaches this
     exact subject elsewhere — these are the people worth recommending first,
     because the students already know them. */
  const classTeacherMap = useMemo(() => {
    const map = {};
    for (const [name, entries] of Object.entries(teacherIndex)) {
      for (const e of entries) {
        map[e.classCode] = map[e.classCode] || {};
        map[e.classCode][name] = map[e.classCode][name] || new Set();
        map[e.classCode][name].add(e.subject);
      }
    }
    return map;
  }, [teacherIndex]);

  const subjectTeacherMap = useMemo(() => {
    const map = {};
    for (const [name, entries] of Object.entries(teacherIndex)) {
      for (const e of entries) {
        map[e.subject] = map[e.subject] || new Set();
        map[e.subject].add(name);
      }
    }
    return map;
  }, [teacherIndex]);

  const recommendationsFor = (row) => {
    const free = freeAt(row).filter((n) => n !== row.originalTeacher);
    const classMates = classTeacherMap[row.classCode] || {};
    const subjectPeers = subjectTeacherMap[row.subject] || new Set();
    const scored = free.map((name) => {
      let score = 0, reason = "Free this period";
      if (classMates[name]) { score = 2; reason = `Already engages ${row.classCode} — teaches ${[...classMates[name]].join(", ")} there`; }
      else if (subjectPeers.has(name)) { score = 1; reason = `Teaches ${row.subject} in another section`; }
      return { name, score, reason };
    });
    scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
    return scored;
  };

  const assign = (row, substituteTeacher) => {
    if (!canEdit) return;
    update((draft) => {
      const existingIdx = draft.substitutions.findIndex((x) => x.date === row.date && x.period === row.period && x.classCode === row.classCode);
      const record = {
        id: existingIdx >= 0 ? draft.substitutions[existingIdx].id : uid("sub"),
        date: row.date, day: row.day, period: row.period, classCode: row.classCode, subject: row.subject,
        originalTeacher: row.originalTeacher, substituteTeacher, reason: row.reason || "",
      };
      if (existingIdx >= 0) draft.substitutions[existingIdx] = record; else draft.substitutions.push(record);
      return addLog(draft, `${substituteTeacher} assigned to cover ${row.classCode} P${row.period} on ${row.date} (for ${row.originalTeacher}).`);
    });
  };

  const clearSub = (row) => {
    if (!canEdit) return;
    update((draft) => {
      draft.substitutions = draft.substitutions.filter((x) => !(x.date === row.date && x.period === row.period && x.classCode === row.classCode));
      return addLog(draft, `Cleared substitution for ${row.classCode} P${row.period} on ${row.date}.`);
    });
  };

  return (
    <div className="xu-page">
      <h1>Substitutions</h1>
      <p className="xu-lede">Every period left uncovered by a logged absence shows up here. Faculty who already engage that class in another period — or teach the same subject elsewhere — are recommended first, since they'll walk in already known to the students.</p>

      {!canEdit && <ViewerNotice />}

      <div className="xu-panel">
        {needCover.length === 0 && <div className="xu-empty">Nothing needs covering right now — log an absence to see affected periods here.</div>}
        {needCover.map((row) => {
          const reco = row.existing ? [] : recommendationsFor(row);
          const top = reco.filter((r) => r.score > 0).slice(0, 3);
          const rest = reco.filter((r) => !top.includes(r));
          return (
            <div key={row.key} className={`xu-subrow ${row.existing ? "covered" : "open"}`}>
              <div className="xu-subrow-top">
                <div className="xu-subrow-meta">
                  <div className="xu-subrow-date">{row.date} · {row.day}</div>
                  <div className="xu-subrow-slot">P{row.period} · {row.time}</div>
                  <div className="xu-subrow-class">{row.classCode} — {row.subject}</div>
                  <div className="xu-subrow-orig">Absent: <b>{row.originalTeacher}</b>{row.reason ? <span className="xu-subrow-reason"> · {row.reason}</span> : null}</div>
                </div>
                <div className="xu-subrow-action">
                  {row.existing ? (
                    <>
                      <span className="xu-covered-badge"><CheckCircle2 size={14} /> Covered by {row.existing.substituteTeacher}</span>
                      {canEdit && <button className="xu-iconbtn" onClick={() => clearSub(row)}><X size={14} /></button>}
                    </>
                  ) : !canEdit ? (
                    <span className="xu-open-badge"><AlertTriangle size={14} /> Open</span>
                  ) : null}
                </div>
              </div>

              {!row.existing && canEdit && (
                <div className="xu-reco-wrap">
                  <div className="xu-reco-label">Recommended — already known to this class</div>
                  {top.length === 0 ? (
                    <div className="xu-reco-none">No one free right now already teaches {row.classCode} or {row.subject} elsewhere — pick from the full list.</div>
                  ) : (
                    <div className="xu-reco-chips">
                      {top.map((r) => (
                        <button key={r.name} className={`xu-reco-chip ${r.score === 2 ? "best" : ""}`} onClick={() => assign(row, r.name)} title={r.reason}>
                          {r.score === 2 && <Star size={12} />}
                          <span className="xu-reco-name">{r.name}</span>
                          <span className="xu-reco-reason">{r.reason}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  <select className="xu-reco-fallback" defaultValue="" onChange={(e) => e.target.value && assign(row, e.target.value)}>
                    <option value="">Or choose from everyone free…</option>
                    {top.length > 0 && (
                      <optgroup label="Recommended">
                        {top.map((r) => <option key={r.name} value={r.name}>{r.name} — {r.reason}</option>)}
                      </optgroup>
                    )}
                    <optgroup label="Other free faculty">
                      {rest.map((r) => <option key={r.name} value={r.name}>{r.name}</option>)}
                    </optgroup>
                  </select>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="xu-panel">
        <h2>Substitution log</h2>
        <table className="xu-table">
          <thead><tr><th>Date</th><th>Class</th><th>Period</th><th>Absent</th><th>Covered by</th></tr></thead>
          <tbody>
            {[...state.substitutions].sort((a, b) => b.date.localeCompare(a.date)).map((s) => (
              <tr key={s.id}><td>{s.date}</td><td>{s.classCode}</td><td>P{s.period}</td><td>{s.originalTeacher}</td><td>{s.substituteTeacher}</td></tr>
            ))}
            {state.substitutions.length === 0 && <tr><td colSpan={5} className="xu-empty-mini">No substitutions recorded yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ============================= MONTHLY REPORT ============================= */

function monthLabel(ym) {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleString("en-IN", { month: "long", year: "numeric" });
}

function downloadCsv(filename, rows) {
  const esc = (v) => { const t = String(v ?? ""); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const csv = "\uFEFF" + rows.map((r) => r.map(esc).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = filename; a.click(); URL.revokeObjectURL(url);
}

function MonthlyReport({ state, canEdit, update, addLog, allStaffNames, teacherIndex }) {
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [open, setOpen] = useState(null);
  const [who, setWho] = useState("");

  const reasonOf = useCallback((x) => x.reason || absenceReason(state, x.date, x.originalTeacher) || x.note || "", [state]);
  const subs = useMemo(() => state.substitutions
    .filter((x) => x.substituteTeacher && (x.date || "").startsWith(month))
    .map((x) => ({ ...x, time: timeOf(x.classCode, x.period), why: reasonOf(x) }))
    .sort((a, b) => a.date.localeCompare(b.date) || clockOf(a.classCode, a.period) - clockOf(b.classCode, b.period)), [state.substitutions, month, reasonOf]);
  const shown = subs.filter((x) => !who || x.substituteTeacher === who || x.originalTeacher === who);

  const byTaker = useMemo(() => {
    const m = {};
    for (const x of subs) (m[x.substituteTeacher] = m[x.substituteTeacher] || []).push(x);
    return Object.entries(m).map(([name, list]) => ({ name, list })).sort((a, b) => b.list.length - a.list.length || a.name.localeCompare(b.name));
  }, [subs]);

  const byAbsent = useMemo(() => {
    const m = {};
    for (const x of subs) if (x.originalTeacher) m[x.originalTeacher] = (m[x.originalTeacher] || 0) + 1;
    return Object.entries(m).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [subs]);

  const absenceDays = state.absences.filter((a) => (a.date || "").startsWith(month)).length;

  const exportCsv = () => {
    const rows = [[`Substitution report — ${monthLabel(month)}`], [], ["Faculty", "Extra classes taken"]];
    byTaker.forEach((t) => rows.push([t.name, t.list.length]));
    rows.push([], ["Date", "Day", "Period", "Time", "Class", "Subject", "Taken by", "On behalf of", "Reason", "Note"]);
    subs.forEach((x) => rows.push([x.date, x.day || dayFromDate(x.date) || "", `P${x.period}`, x.time, x.classCode, x.subject, x.substituteTeacher, x.originalTeacher, x.why, x.note || ""]));
    downloadCsv(`substitution-report-${month}.csv`, rows);
  };

  return (
    <div className="xu-page">
      <h1>Substitution report</h1>
      <p className="xu-lede">Every substitution is registered here the moment it is assigned: who took the extra class, in which class and period, on whose behalf, and why that colleague was away. Pick a month to see it.</p>

      <div className="xu-filterbar">
        <label>Month<input type="month" value={month} onChange={(e) => setMonth(e.target.value || month)} /></label>
        <button className="xu-btn" onClick={exportCsv} disabled={subs.length === 0}><Download size={14} /> Download for Excel</button>
      </div>

      <div className="xu-cards">
        <div className="xu-card"><div className="xu-card-num">{subs.length}</div><div className="xu-card-label">Extra classes taken in {monthLabel(month)}</div></div>
        <div className="xu-card"><div className="xu-card-num">{byTaker.length}</div><div className="xu-card-label">Faculty who covered for a colleague</div></div>
        <div className="xu-card xu-card-amber"><div className="xu-card-num">{absenceDays}</div><div className="xu-card-label">Absences logged this month</div></div>
      </div>

      <div className="xu-panel">
        <h2>Extra classes taken, by faculty</h2>
        <table className="xu-table">
          <thead><tr><th></th><th>Faculty</th><th>Extra classes</th><th>Covered for</th></tr></thead>
          <tbody>
            {byTaker.map((t) => {
              const isOpen = open === t.name;
              const forWhom = [...new Set(t.list.map((x) => x.originalTeacher).filter(Boolean))];
              return (
                <React.Fragment key={t.name}>
                  <tr className="xu-staffrow" onClick={() => setOpen(isOpen ? null : t.name)}>
                    <td><ChevronRight size={14} className={`xu-chevron ${isOpen ? "open" : ""}`} /></td>
                    <td><b>{t.name}</b></td>
                    <td><span className="xu-dutycount">{t.list.length}</span></td>
                    <td>{forWhom.join(", ") || "—"}</td>
                  </tr>
                  {isOpen && (
                    <tr className="xu-staffdetail-row"><td colSpan={4}>
                      <table className="xu-table xu-table-inner">
                        <thead><tr><th>Date</th><th>Period</th><th>Class</th><th>Subject</th><th>On behalf of</th><th>Reason</th></tr></thead>
                        <tbody>{t.list.map((x) => (
                          <tr key={x.id}><td>{x.date} · {(x.day || dayFromDate(x.date) || "").slice(0, 3)}</td><td className="xu-nowrap">P{x.period} · {x.time}</td><td>{x.classCode}</td><td>{x.subject || "—"}</td><td>{x.originalTeacher || "—"}</td><td>{x.why || "—"}</td></tr>
                        ))}</tbody>
                      </table>
                    </td></tr>
                  )}
                </React.Fragment>
              );
            })}
            {byTaker.length === 0 && <tr><td colSpan={4} className="xu-empty-mini">No substitutions recorded in {monthLabel(month)}.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="xu-panel">
        <h2>Register of extra classes — {monthLabel(month)}</h2>
        <div className="xu-filterbar">
          <label>Faculty
            <select value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="">Everyone</option>
              {[...new Set(subs.flatMap((x) => [x.substituteTeacher, x.originalTeacher]).filter(Boolean))].sort().map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        </div>
        <table className="xu-table">
          <thead><tr><th>Date</th><th>Period</th><th>Class</th><th>Subject</th><th>Taken by</th><th>On behalf of</th><th>Reason</th></tr></thead>
          <tbody>
            {shown.map((x) => (
              <tr key={x.id}>
                <td className="xu-nowrap">{x.date} · {(x.day || dayFromDate(x.date) || "").slice(0, 3)}</td>
                <td className="xu-nowrap">P{x.period} · {x.time}</td>
                <td>{x.classCode}</td><td>{x.subject || "—"}</td>
                <td><b>{x.substituteTeacher}</b></td><td>{x.originalTeacher || "—"}</td>
                <td>{x.why || "—"}{x.note && x.note !== x.why ? <div className="xu-panel-note" style={{ margin: 0 }}>{x.note}</div> : null}</td>
              </tr>
            ))}
            {shown.length === 0 && <tr><td colSpan={7} className="xu-empty-mini">No extra classes in {monthLabel(month)}.</td></tr>}
          </tbody>
        </table>
      </div>

      {byAbsent.length > 0 && (
        <div className="xu-panel">
          <h2>Classes covered by colleagues, by absent faculty</h2>
          <table className="xu-table">
            <thead><tr><th>Faculty</th><th>Periods covered by others</th></tr></thead>
            <tbody>{byAbsent.map(([n, c]) => <tr key={n}><td>{n}</td><td>{c}</td></tr>)}</tbody>
          </table>
        </div>
      )}

      {canEdit ? (
        <ManualSubstitution state={state} update={update} addLog={addLog} allStaffNames={allStaffNames} teacherIndex={teacherIndex} />
      ) : <ViewerNotice />}
    </div>
  );
}

/* For an extra class that wasn't arranged through a logged absence. */
function ManualSubstitution({ state, update, addLog, allStaffNames }) {
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [period, setPeriod] = useState(1);
  const [classId, setClassId] = useState("");
  const [absent, setAbsent] = useState("");
  const [taker, setTaker] = useState("");
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState("");
  const day = dayFromDate(date);
  const cls = state.classes.find((c) => c.id === classId);
  const slot = cls && day ? cls.schedule?.[slotKey(day, period)] : null;

  useEffect(() => {
    if (slot?.teacher) setAbsent(slot.teacher.split("/")[0].trim());
  }, [slot?.teacher]);

  const save = () => {
    const record = {
      date, day: day || "", period: Number(period), classCode: cls.code, subject: slot?.subject || "",
      originalTeacher: absent, substituteTeacher: taker, note: note.trim(),
      reason: (absent && absenceReason(state, date, absent)) || note.trim(),
    };
    update((draft) => {
      const i = draft.substitutions.findIndex((x) => x.date === date && Number(x.period) === Number(period) && x.classCode === cls.code);
      if (i >= 0) draft.substitutions[i] = { ...record, id: draft.substitutions[i].id };
      else draft.substitutions.push({ ...record, id: uid("sub") });
      return addLog(draft, `${taker} recorded as covering ${cls.code} P${period} on ${date}${absent ? ` (for ${absent})` : ""}.`);
    });
    setTaker(""); setNote(""); setMsg(`Saved — ${taker} covered ${cls.code} P${period} on ${date}.`);
  };

  return (
    <div className="xu-panel">
      <h2>Record an extra class directly</h2>
      <p className="xu-panel-note">For a substitution that wasn't arranged through a logged absence — it is counted in the report straight away.</p>
      <div className="xu-formrow">
        <label>Date<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label>Period
          <select value={period} onChange={(e) => setPeriod(Number(e.target.value))}>
            {bellsFor(cls?.code).map((p) => <option key={p.n} value={p.n}>P{p.n} · {p.time}</option>)}
          </select>
        </label>
        <label>Class
          <select value={classId} onChange={(e) => setClassId(e.target.value)}>
            <option value="">Select…</option>
            {state.classes.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}
          </select>
        </label>
      </div>
      {cls && day && <div className="xu-affected" style={{ marginBottom: 10 }}>{slot ? <>{day} P{period} in {cls.code}: <b>{slot.subject}</b> — {slot.teacher}</> : <>No class is timetabled for {cls.code} on {day} P{period}.</>}</div>}
      <div className="xu-formrow">
        <label>On behalf of
          <select value={absent} onChange={(e) => setAbsent(e.target.value)}>
            <option value="">—</option>
            {allStaffNames.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <label>Taken by
          <select value={taker} onChange={(e) => setTaker(e.target.value)}>
            <option value="">Select…</option>
            {allStaffNames.filter((n) => n !== absent).map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <label>Note (optional)<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. exam duty swap" /></label>
        <button className="xu-btn" disabled={!cls || !taker || !day} onClick={save}><Plus size={14} /> Record</button>
      </div>
      {msg && <span className="xu-msg">{msg}</span>}
    </div>
  );
}

/* ============================= CLASSES ============================= */

function ClassesView({ state, canEdit, update, allStaffNames, addLog, term, teacherIndex }) {
  const [selected, setSelected] = useState(null);
  const [filter, setFilter] = useState("");
  const [adding, setAdding] = useState(false);
  const cls = state.classes.find((c) => c.id === selected) || state.classes[0];

  const list = state.classes.filter((c) => c.code.toLowerCase().includes(filter.toLowerCase()) || c.program.toLowerCase().includes(filter.toLowerCase()));

  const addClass = (meta) => {
    const id = uid("cls");
    update((draft) => {
      draft.classes.push({ id, term: term.id, ...meta, schedule: {} });
      draft.coordinators.push({ term: term.id, code: meta.code, part: meta.part, fm: { primary: "", options: [] }, activity: { primary: "", options: [] } });
      return addLog(draft, `Added class ${meta.code} to ${term.name}.`);
    });
    setSelected(id); setAdding(false);
  };

  const removeClass = (c) => {
    if (!window.confirm(`Delete ${c.code} and its whole timetable from ${term.name}?`)) return;
    update((draft) => {
      draft.classes = draft.classes.filter((x) => x.id !== c.id);
      draft.coordinators = draft.coordinators.filter((r) => !(r.term === c.term && r.code === c.code));
      return addLog(draft, `Deleted class ${c.code} from ${term.name}.`);
    });
    setSelected(null);
  };

  return (
    <div className="xu-page xu-page-split">
      <div className="xu-splitnav">
        <input className="xu-search" placeholder="Filter classes…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        {canEdit && <button className="xu-btn xu-btn-full" onClick={() => setAdding(true)} disabled={!term}><Plus size={14} /> Add class section</button>}
        <ul className="xu-classlist">
          {list.map((c) => (
            <li key={c.id} className={c.id === cls?.id ? "active" : ""} onClick={() => setSelected(c.id)}>
              <span>{c.code}</span>
              <span className="xu-classlist-sem">{c.semester}</span>
              {Object.keys(c.schedule || {}).length === 0 && <span className="xu-dot-empty" title="No schedule yet" />}
            </li>
          ))}
          {list.length === 0 && <li className="xu-empty-mini">No classes in this semester yet.</li>}
        </ul>
      </div>
      <div className="xu-splitmain">
        {cls ? <ClassSchedule cls={cls} canEdit={canEdit} update={update} allStaffNames={allStaffNames} addLog={addLog} teacherIndex={teacherIndex} onDelete={() => removeClass(cls)} /> : <div className="xu-empty">Pick a class on the left.</div>}
      </div>
      {adding && <AddClassModal existing={state.classes.map((c) => c.code)} onCancel={() => setAdding(false)} onSave={addClass} />}
    </div>
  );
}

function AddClassModal({ existing, onCancel, onSave }) {
  const [program, setProgram] = useState("");
  const [code, setCode] = useState("");
  const [section, setSection] = useState("");
  const [semester, setSemester] = useState("");
  const [part, setPart] = useState("I");
  const clash = existing.includes(code.trim());
  return (
    <div className="xu-modal-backdrop" onClick={onCancel}>
      <div className="xu-modal" onClick={(e) => e.stopPropagation()}>
        <div className="xu-modal-head">
          <h3>Add class section</h3>
          <button className="xu-iconbtn" onClick={onCancel}><X size={16} /></button>
        </div>
        <label>Class code<input value={code} onChange={(e) => setCode(e.target.value)} placeholder="e.g. BCA-1 E, MCA-1, M.Com-2" /></label>
        <label>Program<input value={program} onChange={(e) => setProgram(e.target.value)} placeholder="e.g. BCA, MCA, M.Com" /></label>
        <div className="xu-formrow">
          <label>Section<input value={section} onChange={(e) => setSection(e.target.value)} placeholder="A / B / -" /></label>
          <label>Semester<input value={semester} onChange={(e) => setSemester(e.target.value)} placeholder="2nd" /></label>
          <label>Part
            <select value={part} onChange={(e) => setPart(e.target.value)}>
              {["I", "II", "III", "IV", "PG"].map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </label>
        </div>
        {clash && <span className="xu-msg">{code.trim()} already exists in this semester.</span>}
        <div className="xu-modal-actions">
          <button className="xu-btn-ghost" onClick={onCancel}>Cancel</button>
          <button className="xu-btn" disabled={!code.trim() || !program.trim() || clash}
            onClick={() => onSave({ code: code.trim(), program: program.trim(), section: section.trim() || "-", semester: semester.trim(), part })}>
            <Save size={14} /> Add
          </button>
        </div>
      </div>
    </div>
  );
}

function ClassSchedule({ cls, canEdit, update, allStaffNames, addLog, onDelete, teacherIndex }) {
  const [editing, setEditing] = useState(null); // {day, period}
  const slotFor = (day, period) => cls.schedule?.[slotKey(day, period)];

  const openEditor = (day, period) => { if (canEdit) setEditing({ day, period }); };

  const saveSlot = (day, period, data) => {
    update((draft) => {
      const c = draft.classes.find((x) => x.id === cls.id);
      const key = slotKey(day, period);
      if (!data.subject && !data.teacher) delete c.schedule[key];
      else c.schedule[key] = data;
      return addLog(draft, `Updated ${c.code} — ${day} P${period}.`);
    });
    setEditing(null);
  };

  return (
    <div>
      <div className="xu-classhead">
        <h1>{cls.code}{canEdit && <button className="xu-iconbtn xu-headbtn" title="Delete this class section" onClick={onDelete}><Trash2 size={14} /></button>}</h1>
        <div className="xu-classmeta">{cls.program} · Semester {cls.semester} · Part {cls.part}</div>
      </div>
      <div className="xu-timetable">
        <div className="xu-tt-corner">Period</div>
        {DAYS.map((d) => <div key={d} className="xu-tt-daylabel">{d}</div>)}
        {bellsFor(cls.code).map((p) => (
          <React.Fragment key={p.n}>
            <div className="xu-tt-periodlabel">P{p.n}<span>{p.time}</span></div>
            {DAYS.map((d) => {
              const slot = slotFor(d, p.n);
              const isFM = slot?.subject?.includes("Foundation");
              const isAct = slot?.subject === "Activity";
              return (
                <div key={d + p.n} className={`xu-tt-cell ${slot ? "filled" : "blank"} ${isFM ? "fm" : ""} ${isAct ? "act" : ""} ${canEdit ? "editable" : ""}`}
                     onClick={() => openEditor(d, p.n)}>
                  {slot ? (
                    <>
                      <div className="xu-tt-subject">{slot.subject}</div>
                      <div className="xu-tt-teacher">{slot.teacher}</div>
                      {slot.room && <div className="xu-tt-room">{slot.room}{slot.building ? ` · ${slot.building === BUILDINGS[1] ? "College" : "University"}` : ""}</div>}
                    </>
                  ) : canEdit ? <span className="xu-tt-add"><Plus size={12} /></span> : <span className="xu-tt-blankmark">—</span>}
                </div>
              );
            })}
          </React.Fragment>
        ))}
      </div>

      {editing && (
        <SlotEditor
          day={editing.day} period={editing.period}
          initial={slotFor(editing.day, editing.period) || {}}
          allStaffNames={allStaffNames}
          classCode={cls.code} teacherIndex={teacherIndex}
          onCancel={() => setEditing(null)}
          onSave={(data) => saveSlot(editing.day, editing.period, data)}
        />
      )}
    </div>
  );
}

function SlotEditor({ day, period, initial, allStaffNames, onSave, onCancel, classCode, teacherIndex }) {
  const [subject, setSubject] = useState(initial.subject || "");
  const [teacher, setTeacher] = useState(initial.teacher || "");
  const [room, setRoom] = useState(initial.room || "");
  const [building, setBuilding] = useState(initial.building || BUILDINGS[0]);
  const [isLab, setIsLab] = useState(!!initial.isLab);
  const clock = clockOf(classCode, period);
  // Is anyone typed here already teaching another class at this time?
  const clashes = teacher.split("/").map((x) => x.trim()).filter(Boolean).flatMap((n) =>
    (teacherIndex?.[n] || []).filter((e) => e.day === day && e.clock === clock && e.classCode !== classCode).map((e) => ({ n, e })));
  const unknown = teacher.split("/").map((x) => x.trim()).filter((n) => n && !allStaffNames.includes(n));

  return (
    <div className="xu-modal-backdrop" onClick={onCancel}>
      <div className="xu-modal" onClick={(e) => e.stopPropagation()}>
        <div className="xu-modal-head">
          <h3>{classCode} · {day} · P{period} ({timeOf(classCode, period)})</h3>
          <button className="xu-iconbtn" onClick={onCancel}><X size={16} /></button>
        </div>
        <label>Subject / activity<input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. Financial Accounting, Foundation & Mentoring, Activity" /></label>
        <label>Teacher(s)
          <input list="xu-staff-datalist" value={teacher} onChange={(e) => setTeacher(e.target.value)} placeholder="Type a name — separate co-teachers with /" />
        </label>
        <datalist id="xu-staff-datalist">{allStaffNames.map((n) => <option key={n} value={n} />)}</datalist>
        {clashes.map(({ n, e }, i) => (
          <span key={i} className="xu-msg xu-msg-warn"><AlertTriangle size={12} /> {n} already teaches {e.classCode} ({e.subject}) at this time{e.subject === subject ? " — fine if it is the same joint class" : ""}.</span>
        ))}
        {unknown.length > 0 && <span className="xu-msg xu-msg-warn"><AlertTriangle size={12} /> Not on the faculty list: {unknown.join(", ")} — check the spelling.</span>}
        <div className="xu-formrow">
          <label>Room<input value={room} onChange={(e) => setRoom(e.target.value)} placeholder="e.g. Computer Lab 4, Room 212" /></label>
          <label>Building
            <select value={building} onChange={(e) => setBuilding(e.target.value)}>
              {BUILDINGS.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </label>
          <label className="xu-checklabel"><input type="checkbox" checked={isLab} onChange={(e) => setIsLab(e.target.checked)} /> Lab session</label>
        </div>
        <div className="xu-modal-actions">
          <button className="xu-btn-ghost" onClick={() => onSave({})}>Clear slot</button>
          <button className="xu-btn" onClick={() => onSave({ subject, teacher, room, building, isLab })}><Save size={14} /> Save</button>
        </div>
      </div>
    </div>
  );
}

/* ============================= STAFF ============================= */

// Replaces one spelling of a name with another across every semester's
// timetable, the coordinator roster, absences and substitutions.
function renameEverywhere(draft, from, to) {
  const swap = (n) => (n === from ? to : n);
  let changed = 0;
  for (const c of draft.classes) {
    for (const slot of Object.values(c.schedule || {})) {
      if (!slot.teacher) continue;
      const parts = slot.teacher.split("/").map((x) => x.trim());
      if (parts.includes(from)) { slot.teacher = parts.map(swap).join(" / "); changed++; }
    }
  }
  for (const r of draft.coordinators) {
    for (const d of [r.fm, r.activity]) {
      if (!d) continue;
      if (d.primary === from) { d.primary = to; changed++; }
      if ((d.options || []).includes(from)) { d.options = d.options.map(swap); changed++; }
    }
  }
  for (const x of draft.absences) if (x.teacherName === from) { x.teacherName = to; changed++; }
  for (const x of draft.substitutions) {
    if (x.originalTeacher === from) { x.originalTeacher = to; changed++; }
    if (x.substituteTeacher === from) { x.substituteTeacher = to; changed++; }
  }
  const fromRec = draft.staff.find((x) => x.name === from);
  if (fromRec) {
    if (draft.staff.some((x) => x.name === to)) draft.staff = draft.staff.filter((x) => x !== fromRec);
    else fromRec.name = to;
  }
  return changed;
}

function namesInUse(state) {
  const names = new Set();
  for (const c of state.classes) for (const slot of Object.values(c.schedule || {})) {
    (slot.teacher || "").split("/").map((x) => x.trim()).filter(Boolean).forEach((n) => names.add(n));
  }
  for (const r of state.coordinators) for (const d of [r.fm, r.activity]) {
    if (d?.primary) names.add(d.primary);
    (d?.options || []).forEach((n) => names.add(n));
  }
  return names;
}

function StaffView({ state, fullState, canEdit, update, teacherIndex, addLog }) {
  const [name, setName] = useState("");
  const [dept, setDept] = useState("");
  const [filter, setFilter] = useState("");
  const [expanded, setExpanded] = useState(null);
  const [showLeft, setShowLeft] = useState(false);
  const [fixFrom, setFixFrom] = useState(null);

  const dutyIndex = useMemo(() => {
    const map = {};
    const ensure = (n) => { map[n] = map[n] || { fmPrimary: [], fmOption: [], actPrimary: [], actOption: [] }; return map[n]; };
    for (const r of state.coordinators) {
      if (r.fm?.primary) ensure(r.fm.primary).fmPrimary.push(r.code);
      (r.fm?.options || []).forEach((n) => ensure(n).fmOption.push(r.code));
      if (r.activity?.primary) ensure(r.activity.primary).actPrimary.push(r.code);
      (r.activity?.options || []).forEach((n) => ensure(n).actOption.push(r.code));
    }
    return map;
  }, [state.coordinators]);

  // Names written in a timetable or roster that match no one on the faculty list.
  const unmatched = useMemo(() => {
    const known = new Set(fullState.staff.map((s) => s.name));
    return [...namesInUse(state)].filter((n) => !known.has(n)).sort();
  }, [fullState, state]);

  const add = () => {
    if (!canEdit || !name.trim()) return;
    update((draft) => { draft.staff.push({ id: uid("stf"), name: name.trim(), department: dept.trim(), status: "Active" }); return addLog(draft, `Added faculty: ${name.trim()}.`); });
    setName(""); setDept("");
  };
  const remove = (s) => {
    if (!canEdit || !window.confirm(`Remove ${s.name} from the faculty list? If they have left, marking them "Left" keeps their past substitution record tidy instead.`)) return;
    update((draft) => { draft.staff = draft.staff.filter((x) => x.id !== s.id); return addLog(draft, `Removed faculty record: ${s.name}.`); });
  };
  const setStatus = (s, status) => {
    update((draft) => { const r = draft.staff.find((x) => x.id === s.id); if (r) r.status = status; return addLog(draft, `Marked ${s.name} as ${status}.`); });
  };
  const fixName = (from, to) => {
    update((draft) => { const n = renameEverywhere(draft, from, to); return addLog(draft, `Renamed "${from}" to "${to}" everywhere (${n} place${n === 1 ? "" : "s"}).`); });
    setFixFrom(null);
  };

  const leftCount = state.staff.filter((s) => s.status === "Left").length;
  const rows = state.staff
    .filter((s) => showLeft || s.status !== "Left")
    .filter((s) => s.name.toLowerCase().includes(filter.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));
  const cols = canEdit ? 7 : 6;

  return (
    <div className="xu-page">
      <h1>Faculty</h1>
      <p className="xu-lede">Every professor's complete record — teaching load, plus every F&amp;M / Activity duty they hold, as professor of record or as a backup option. Click a name to open the full record. Faculty marked <b>Left</b> are kept for past records but no longer offered as substitutes.</p>

      {canEdit && (
        <div className="xu-panel">
          <h2>Add faculty</h2>
          <div className="xu-formrow">
            <label>Name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Dr./Mr./Ms. Full Name" /></label>
            <label>Department (optional)<input value={dept} onChange={(e) => setDept(e.target.value)} /></label>
            <button className="xu-btn" onClick={add}><Plus size={14} /> Add</button>
          </div>
        </div>
      )}

      {canEdit && unmatched.length > 0 && (
        <div className="xu-panel xu-panel-warn">
          <h2>Names to check ({unmatched.length})</h2>
          <p className="xu-panel-note">These names appear in this semester's timetable or F&amp;M / Activity roster but match no one on the faculty list — usually a misspelling. Fix one and it is corrected in every semester, roster, absence and substitution at once.</p>
          <ul className="xu-fixlist">
            {unmatched.map((n) => (
              <li key={n}>
                <b>{n}</b>
                {fixFrom === n ? (
                  <FixNamePicker from={n} names={fullState.staff.map((s) => s.name).sort()} onCancel={() => setFixFrom(null)} onSave={(to) => fixName(n, to)} />
                ) : (
                  <span className="xu-fixactions">
                    <button className="xu-btn-ghost xu-btn-sm" onClick={() => setFixFrom(n)}><Replace size={13} /> Replace with…</button>
                    <button className="xu-btn-ghost xu-btn-sm" onClick={() => update((d) => { d.staff.push({ id: uid("stf"), name: n, department: "", status: "Active" }); return addLog(d, `Added faculty: ${n}.`); })}><Plus size={13} /> It's correct — add to list</button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="xu-filterbar">
        <input className="xu-search" placeholder="Search faculty…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        {leftCount > 0 && <label className="xu-checklabel"><input type="checkbox" checked={showLeft} onChange={(e) => setShowLeft(e.target.checked)} /> Show faculty who have left ({leftCount})</label>}
      </div>
      <table className="xu-table">
        <thead><tr><th></th><th>Name</th><th>Department</th><th>Status</th><th>Periods / week</th><th>F&amp;M / Activity duties</th>{canEdit && <th></th>}</tr></thead>
        <tbody>
          {rows.map((s) => {
            const duty = dutyIndex[s.name];
            const dutyCount = duty ? duty.fmPrimary.length + duty.fmOption.length + duty.actPrimary.length + duty.actOption.length : 0;
            const isOpen = expanded === s.id;
            return (
              <React.Fragment key={s.id}>
                <tr className={`xu-staffrow ${s.status === "Left" ? "xu-left" : ""}`} onClick={() => setExpanded(isOpen ? null : s.id)}>
                  <td><ChevronRight size={14} className={`xu-chevron ${isOpen ? "open" : ""}`} /></td>
                  <td><b>{s.name}</b></td>
                  <td>{s.department || "—"}</td>
                  <td onClick={(e) => canEdit && e.stopPropagation()}>
                    {canEdit ? (
                      <select className="xu-statussel" value={s.status || "Active"} onChange={(e) => setStatus(s, e.target.value)}>
                        <option>Active</option><option>Left</option>
                      </select>
                    ) : <span className={`xu-status ${s.status === "Left" ? "left" : ""}`}>{s.status || "Active"}</span>}
                  </td>
                  <td>{(teacherIndex[s.name] || []).length}</td>
                  <td>{dutyCount > 0 ? <span className="xu-dutycount">{dutyCount} {dutyCount > 1 ? "duties" : "duty"}</span> : <span className="xu-empty-mini">none</span>}</td>
                  {canEdit && <td className="xu-nowrap">
                    <button className="xu-iconbtn" title="Correct this name everywhere" onClick={(e) => { e.stopPropagation(); setFixFrom(s.name); setExpanded(s.id); }}><Pencil size={14} /></button>{" "}
                    <button className="xu-iconbtn" title="Remove" onClick={(e) => { e.stopPropagation(); remove(s); }}><Trash2 size={14} /></button>
                  </td>}
                </tr>
                {isOpen && (
                  <tr className="xu-staffdetail-row">
                    <td colSpan={cols}>
                      {canEdit && fixFrom === s.name && (
                        <div className="xu-affected" style={{ marginTop: 0, marginBottom: 12 }}>
                          <RenameBox from={s.name} onCancel={() => setFixFrom(null)} onSave={(to) => fixName(s.name, to)} />
                        </div>
                      )}
                      <FacultyRecord name={s.name} entries={teacherIndex[s.name] || []} duty={duty} />
                    </td>
                  </tr>
                )}
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function FixNamePicker({ from, names, onCancel, onSave }) {
  const [to, setTo] = useState("");
  return (
    <span className="xu-fixactions">
      <select value={to} onChange={(e) => setTo(e.target.value)}>
        <option value="">Correct name…</option>
        {names.map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
      <button className="xu-btn xu-btn-sm" disabled={!to || to === from} onClick={() => onSave(to)}><Save size={13} /> Replace everywhere</button>
      <button className="xu-iconbtn" onClick={onCancel}><X size={14} /></button>
    </span>
  );
}

function RenameBox({ from, onCancel, onSave }) {
  const [to, setTo] = useState(from);
  return (
    <div className="xu-formrow" style={{ marginBottom: 0 }}>
      <label>Correct spelling of {from}<input value={to} onChange={(e) => setTo(e.target.value)} style={{ minWidth: 260 }} /></label>
      <button className="xu-btn" disabled={!to.trim() || to.trim() === from} onClick={() => onSave(to.trim())}><Save size={14} /> Rename everywhere</button>
      <button className="xu-btn-ghost" onClick={onCancel}>Cancel</button>
    </div>
  );
}

function FacultyRecord({ name, entries, duty }) {
  const byDay = useMemo(() => {
    const grouped = {};
    for (const e of entries) { grouped[e.day] = grouped[e.day] || []; grouped[e.day].push(e); }
    for (const d of Object.keys(grouped)) grouped[d].sort((a, b) => a.clock - b.clock);
    return grouped;
  }, [entries]);

  const hasDuty = duty && (duty.fmPrimary.length || duty.fmOption.length || duty.actPrimary.length || duty.actOption.length);

  return (
    <div className="xu-facrecord">
      <div className="xu-facrecord-col">
        <div className="xu-facrecord-head">Weekly teaching load ({entries.length} periods)</div>
        {entries.length === 0 ? <div className="xu-empty-mini">No periods loaded for {name} yet.</div> : (
          DAYS.filter((d) => byDay[d]).map((d) => (
            <div key={d} className="xu-facrecord-day">
              <b>{d}</b>
              <ul>
                {byDay[d].map((e, i) => (
                  <li key={i}>{e.time} · {e.classCode} P{e.period} — {e.subject}{e.room ? ` (${e.room})` : ""}</li>
                ))}
              </ul>
            </div>
          ))
        )}
      </div>
      <div className="xu-facrecord-col">
        <div className="xu-facrecord-head">Foundation &amp; Mentoring / Activity duties</div>
        {!hasDuty ? <div className="xu-empty-mini">No F&amp;M or Activity duty on file for {name}.</div> : (
          <ul className="xu-dutylist">
            {duty.fmPrimary.map((c) => <li key={"fp" + c}><span className="xu-dutytag primary">F&amp;M · Professor of record</span>{c}</li>)}
            {duty.fmOption.map((c) => <li key={"fo" + c}><span className="xu-dutytag option">F&amp;M · Backup option</span>{c}</li>)}
            {duty.actPrimary.map((c) => <li key={"ap" + c}><span className="xu-dutytag primary">Activity · Professor of record</span>{c}</li>)}
            {duty.actOption.map((c) => <li key={"ao" + c}><span className="xu-dutytag option">Activity · Backup option</span>{c}</li>)}
          </ul>
        )}
      </div>
    </div>
  );
}

/* ============================= COORDINATORS ============================= */

function CoordinatorsView({ state, canEdit, update, allStaffNames, addLog, term }) {
  const [edit, setEdit] = useState(null);

  const save = (code, fm, activity) => {
    update((draft) => {
      const row = draft.coordinators.find((r) => r.code === code && r.term === term.id);
      if (row) { row.fm = fm; row.activity = activity; }
      return addLog(draft, `Updated F&M/Activity coordinators for ${code}.`);
    });
    setEdit(null);
  };

  return (
    <div className="xu-page">
      <h1>Foundation &amp; Mentoring / Activity coordinators</h1>
      <p className="xu-lede">
        Who takes each class's Foundation &amp; Mentoring and Activity periods this semester, as set in the class timetable (both are on Saturday).
        Where two teachers share a duty, both are listed — the first, and the second as "with".
      </p>
      <table className="xu-table">
        <thead><tr><th>Class</th><th>Part</th><th>F&amp;M coordinator</th><th>Activity coordinator</th>{canEdit && <th></th>}</tr></thead>
        <tbody>
          {state.coordinators.map((r) => (
            <tr key={r.code}>
              <td>{r.code}{r.flag && <span className="xu-flag" title="Cross-check against the live timetable">flagged</span>}</td>
              <td>{r.part}</td>
              {edit === r.code ? (
                <CoordinatorEditRow row={r} onCancel={() => setEdit(null)} onSave={(fm, activity) => save(r.code, fm, activity)} allStaffNames={allStaffNames} />
              ) : (
                <>
                  <td><DutyCell duty={r.fm} /></td>
                  <td><DutyCell duty={r.activity} /></td>
                  {canEdit && <td><button className="xu-iconbtn" onClick={() => setEdit(r.code)}><Pencil size={14} /></button></td>}
                </>
              )}
            </tr>
          ))}
          {state.coordinators.length === 0 && <tr><td colSpan={5} className="xu-empty-mini">No coordinator rows for this semester yet — they appear here as you add class sections.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

function DutyCell({ duty }) {
  if (!duty || !duty.primary) return <span className="xu-empty-mini">—</span>;
  return (
    <div className="xu-duty-cell">
      <div className="xu-duty-primary">{duty.primary}</div>
      {duty.options && duty.options.length > 0 && (
        <div className="xu-duty-options">
          {duty.options.map((o) => <span key={o} className="xu-duty-optchip">with: {o}</span>)}
        </div>
      )}
    </div>
  );
}

function CoordinatorEditRow({ row, onCancel, onSave, allStaffNames }) {
  const [fmPrimary, setFmPrimary] = useState(row.fm?.primary || "");
  const [fmOptions, setFmOptions] = useState((row.fm?.options || []).join(", "));
  const [actPrimary, setActPrimary] = useState(row.activity?.primary || "");
  const [actOptions, setActOptions] = useState((row.activity?.options || []).join(", "));

  const commit = () => {
    onSave(
      { primary: fmPrimary.trim(), options: fmOptions.split(",").map((s) => s.trim()).filter(Boolean) },
      { primary: actPrimary.trim(), options: actOptions.split(",").map((s) => s.trim()).filter(Boolean) }
    );
  };

  return (
    <>
      <td>
        <input list="xu-staff-datalist" value={fmPrimary} onChange={(e) => setFmPrimary(e.target.value)} placeholder="Professor of record" />
        <input value={fmOptions} onChange={(e) => setFmOptions(e.target.value)} placeholder="Backup options, comma-separated" style={{ marginTop: 4 }} />
      </td>
      <td>
        <input list="xu-staff-datalist" value={actPrimary} onChange={(e) => setActPrimary(e.target.value)} placeholder="Professor of record" />
        <input value={actOptions} onChange={(e) => setActOptions(e.target.value)} placeholder="Backup options, comma-separated" style={{ marginTop: 4 }} />
      </td>
      <td>
        <button className="xu-iconbtn" onClick={commit}><Save size={14} /></button>
        <button className="xu-iconbtn" onClick={onCancel}><X size={14} /></button>
      </td>
    </>
  );
}

/* ============================= DATA / BACKUP ============================= */

function DataView({ state, fullState, persist, update, addLog, canEdit, dbEmpty, term, setTermId }) {
  const [pasted, setPasted] = useState("");
  const [msg, setMsg] = useState("");
  const oldLocal = useMemo(() => (dbEmpty ? readOldBrowserData() : null), [dbEmpty]);

  const doExport = () => {
    const blob = new Blob([JSON.stringify(fullState, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `xu-registrar-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click(); URL.revokeObjectURL(url);
  };

  const loadInto = (data, what) => {
    const next = normalizeState(structuredClone(data));
    next.log = [{ id: uid("log"), ts: Date.now(), text: what }, ...(next.log || [])].slice(0, 300);
    persist(next);
    setMsg("Loading into the Google Sheet…");
  };

  const doImport = () => {
    try {
      const parsed = JSON.parse(pasted);
      if (!parsed.classes || !parsed.staff) throw new Error("Missing classes/staff");
      if (!window.confirm("This replaces everything in the Google Sheet with the pasted backup. Continue?")) return;
      loadInto(parsed, "Restored the whole dataset from a backup file.");
      setPasted("");
    } catch (e) {
      setMsg("Could not parse that as a valid backup file — check the JSON and try again.");
    }
  };

  const counts = (d) => `${d.classes.length} classes, ${d.staff.length} faculty, ${(d.absences || []).length} absences, ${(d.substitutions || []).length} substitutions`;

  return (
    <div className="xu-page">
      <h1>Data &amp; backup</h1>
      <p className="xu-lede">Everything on this desk is stored in one Google Sheet, so anyone with this app open sees the same data — changes reach every open copy within a minute. Keep a periodic export as a safety copy.</p>

      {dbEmpty && (
        <div className="xu-panel xu-panel-warn">
          <h2>Set up the database</h2>
          {!canEdit ? <ViewerNotice /> : (
            <>
              <p className="xu-panel-note">The Google Sheet is empty. Fill it once — after that, everyone reads from it.</p>
              {oldLocal && (
                <div className="xu-setupopt">
                  <div><b>Bring over the data saved in this browser</b><br /><span className="xu-panel-note">This browser still holds data from the older version of the app: {counts(oldLocal)}. Choose this to keep the absences and substitutions already recorded.</span></div>
                  <button className="xu-btn" onClick={() => loadInto(oldLocal, "Moved the data saved in this browser into the Google Sheet.")}><Upload size={14} /> Bring it over</button>
                </div>
              )}
              <div className="xu-setupopt">
                <div><b>Load the built-in timetable</b><br /><span className="xu-panel-note">Even Semester 2026 (generated 21-12-2026): {counts(fullSeedState)}, plus the F&amp;M / Activity roster.</span></div>
                <button className={oldLocal ? "xu-btn-ghost" : "xu-btn"} onClick={() => loadInto(fullSeedState, "Loaded the Even Semester 2026 timetable into the Google Sheet.")}><Download size={14} /> Load it</button>
              </div>
              {msg && <span className="xu-msg">{msg}</span>}
            </>
          )}
        </div>
      )}

      {!dbEmpty && canEdit && <Even2026Panel fullState={fullState} update={update} setTermId={setTermId} />}
      {!dbEmpty && canEdit && <SemestersPanel fullState={fullState} update={update} addLog={addLog} setTermId={setTermId} />}

      <div className="xu-panel">
        <h2>Export</h2>
        <p>Download the full current dataset (every semester's classes, faculty, coordinators, absences, substitutions) as a JSON file.</p>
        <button className="xu-btn" onClick={doExport}><Download size={14} /> Download backup</button>
      </div>

      {canEdit && (
        <div className="xu-panel">
          <h2>Import</h2>
          <p>Paste a previously exported JSON backup to restore it (this replaces the whole dataset in the Google Sheet).</p>
          <textarea rows={6} value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder="Paste JSON here…" />
          <div className="xu-formrow">
            <button className="xu-btn" onClick={doImport} disabled={!pasted.trim()}><Upload size={14} /> Import</button>
            {msg && !dbEmpty && <span className="xu-msg">{msg}</span>}
          </div>
        </div>
      )}

      <div className="xu-panel">
        <h2>What's loaded{term ? ` — ${term.name}` : ""}</h2>
        <ul className="xu-status-list">
          <li>{state.classes.length} class sections in this semester, {state.classes.filter((c) => Object.keys(c.schedule || {}).length > 0).length} with a weekly schedule</li>
          <li>{fullState.staff.filter((s) => s.status !== "Left").length} active faculty on file{fullState.staff.some((s) => s.status === "Left") ? `, ${fullState.staff.filter((s) => s.status === "Left").length} marked as left` : ""}</li>
          <li>{state.coordinators.length} F&amp;M / Activity coordinator rows in this semester</li>
          <li>{fullState.absences.length} absences and {fullState.substitutions.length} substitutions recorded in total</li>
          <li>Room/building tags are only filled in where the source timetable named a room — open <b>Class Timetables</b> and click any cell to add one</li>
        </ul>
      </div>
    </div>
  );
}

function Even2026Panel({ fullState, update, setTermId }) {
  const T = EVEN_2026.term;
  const existing = fullState.terms.find((t) => t.id === T.id) || fullState.terms.find((t) => t.name === T.name);
  const [done, setDone] = useState(false);
  const slots = EVEN_2026.classes.reduce((n, c) => n + Object.keys(c.schedule).length, 0);
  const load = () => {
    if (existing && !window.confirm(`Replace the class timetables and F&M / Activity roster of ${existing.name} with the 21-12-2026 timetable? Absences and substitutions are kept.`)) return;
    update((draft) => applyEven2026(draft));
    setTermId(existing?.id || T.id);
    setDone(true);
  };
  return (
    <div className="xu-panel xu-panel-warn">
      <h2>{T.name} timetable (generated 21-12-2026)</h2>
      <p className="xu-panel-note">
        {EVEN_2026.classes.length} classes — 37 UG sections plus M.Com I and II on the 7:00 bell schedule — with {slots} timetabled periods, the F&amp;M / Activity roster,
        and the new faculty ({EVEN_2026.newFaculty.join(", ")}). {EVEN_2026.removedFaculty.join(", ")} is removed from the faculty list. Others with no classes this semester ({EVEN_2026.notTeaching.join(", ")}) are marked <b>Left</b> so they aren't suggested as substitutes; switch anyone back on the Faculty page.
      </p>
      {done ? <span className="xu-msg">Loaded — {T.name} is now the current semester.</span> : (
        <button className={existing ? "xu-btn-ghost" : "xu-btn"} onClick={load}><Upload size={14} /> {existing ? `Reload ${T.name} from the 21-12-2026 timetable` : `Load ${T.name}`}</button>
      )}
    </div>
  );
}

function SemestersPanel({ fullState, update, addLog, setTermId }) {
  const [name, setName] = useState("");
  const [from, setFrom] = useState(() => (fullState.terms.find((t) => t.current) || fullState.terms[0])?.id || "");
  const [copyClasses, setCopyClasses] = useState(true);
  const [copyTimetable, setCopyTimetable] = useState(false);
  const [copyRoster, setCopyRoster] = useState(true);
  const [makeCurrent, setMakeCurrent] = useState(true);

  const create = () => {
    const id = uid("term");
    update((draft) => {
      if (makeCurrent) draft.terms.forEach((t) => { t.current = false; });
      draft.terms.push({ id, name: name.trim(), current: makeCurrent || draft.terms.length === 0 });
      if (copyClasses && from) {
        for (const c of draft.classes.filter((x) => x.term === from)) {
          draft.classes.push({ ...structuredClone(c), id: uid("cls"), term: id, schedule: copyTimetable ? structuredClone(c.schedule || {}) : {} });
        }
        if (copyRoster) {
          for (const r of draft.coordinators.filter((x) => x.term === from)) draft.coordinators.push({ ...structuredClone(r), term: id });
        } else {
          for (const c of draft.classes.filter((x) => x.term === id)) {
            draft.coordinators.push({ term: id, code: c.code, part: c.part, fm: { primary: "", options: [] }, activity: { primary: "", options: [] } });
          }
        }
      }
      return addLog(draft, `Started a new semester: ${name.trim()}.`);
    });
    setTermId(id);
    setName("");
  };

  const setCurrent = (t) => update((draft) => {
    draft.terms.forEach((x) => { x.current = x.id === t.id; });
    return addLog(draft, `${t.name} is now the current semester.`);
  });

  return (
    <div className="xu-panel">
      <h2>Semesters</h2>
      <p className="xu-panel-note">Each semester keeps its own class list, timetable and F&amp;M / Activity roster. The current semester is what everyone sees first; older ones stay available from the semester picker at the top.</p>
      <table className="xu-table" style={{ marginBottom: 16 }}>
        <thead><tr><th>Semester</th><th>Classes</th><th></th></tr></thead>
        <tbody>
          {fullState.terms.map((t) => (
            <tr key={t.id}>
              <td><b>{t.name}</b>{t.current && <span className="xu-currenttag">current</span>}</td>
              <td>{fullState.classes.filter((c) => c.term === t.id).length}</td>
              <td>{!t.current && <button className="xu-btn-ghost xu-btn-sm" onClick={() => setCurrent(t)}>Make current</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>Start a new semester</h2>
      <div className="xu-formrow">
        <label>Name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Even Semester 2027" /></label>
        <label>Start from
          <select value={from} onChange={(e) => setFrom(e.target.value)}>
            {fullState.terms.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
      </div>
      <div className="xu-formrow xu-checkrow">
        <label className="xu-checklabel"><input type="checkbox" checked={copyClasses} onChange={(e) => setCopyClasses(e.target.checked)} /> Copy the class sections</label>
        <label className="xu-checklabel"><input type="checkbox" checked={copyTimetable} disabled={!copyClasses} onChange={(e) => setCopyTimetable(e.target.checked)} /> Copy the timetables too</label>
        <label className="xu-checklabel"><input type="checkbox" checked={copyRoster} disabled={!copyClasses} onChange={(e) => setCopyRoster(e.target.checked)} /> Copy the F&amp;M / Activity roster</label>
        <label className="xu-checklabel"><input type="checkbox" checked={makeCurrent} onChange={(e) => setMakeCurrent(e.target.checked)} /> Make it the current semester</label>
      </div>
      <button className="xu-btn" disabled={!name.trim() || fullState.terms.some((t) => t.name === name.trim())} onClick={create}><Plus size={14} /> Create semester</button>
    </div>
  );
}

/* ============================= SHARED BITS ============================= */

function ViewerNotice() {
  return <div className="xu-viewernotice"><Eye size={14} /> Viewer mode — sign in as Coordinator (top right) to make changes.</div>;
}

/* ============================= CSS ============================= */

const CSS = `
:root{
  --maroon:#1E3A5F; --maroon-dark:#132840; --gold:#C9A227; --gold-light:#E8CE7B;
  --ink:#21242B; --paper:#F3F0E7; --line:#DCD5C2; --green:#2F7D5C; --red:#B23A3A; --amber:#B4761E;
}
*{box-sizing:border-box;}
.xu-root{
  font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  color:var(--ink);
  background:
    repeating-linear-gradient(transparent, transparent 27px, rgba(30,58,95,0.045) 28px),
    var(--paper);
  min-height:100%;
  border-radius:10px;
  overflow:hidden;
}
.xu-header{
  display:flex; align-items:center; justify-content:space-between;
  padding:16px 22px; background:linear-gradient(120deg,var(--maroon),var(--maroon-dark));
  color:#fff; flex-wrap:wrap; gap:10px;
}
.xu-brand{display:flex; align-items:center; gap:12px;}
.xu-crest{
  width:42px;height:42px;border-radius:8px;background:var(--gold);color:var(--maroon-dark);
  display:flex;align-items:center;justify-content:center;font-family:Georgia,serif;font-weight:700;font-size:13px; letter-spacing:.5px;
  border:2px solid var(--gold-light);
}
.xu-title{font-family:Georgia,'Iowan Old Style',serif; font-size:19px; font-weight:700; letter-spacing:.3px;}
.xu-subtitle{font-size:11.5px; opacity:.85; letter-spacing:.3px; text-transform:uppercase;}
.xu-headright{display:flex; align-items:center; gap:12px;}
.xu-save{font-size:11px; padding:4px 10px; border-radius:20px; background:rgba(255,255,255,.15); letter-spacing:.4px;}
.xu-save-saving{background:rgba(201,162,39,.5);}
.xu-save-error{background:rgba(178,58,58,.7);}
.xu-roleswitch{display:flex; background:rgba(255,255,255,.12); border-radius:20px; padding:3px; gap:2px;}
.xu-roleswitch button{
  display:flex; align-items:center; gap:5px; border:none; background:transparent; color:#fff; opacity:.75;
  padding:6px 12px; border-radius:16px; font-size:12.5px; cursor:pointer;
}
.xu-roleswitch button.active{background:var(--gold); color:var(--maroon-dark); opacity:1; font-weight:600;}
.xu-nav{
  display:flex; gap:2px; padding:8px 14px; background:#fff; border-bottom:1px solid var(--line); overflow-x:auto;
}
.xu-navbtn{
  display:flex; align-items:center; gap:6px; border:none; background:transparent; padding:9px 14px;
  border-radius:8px; font-size:13px; color:#5b5648; cursor:pointer; white-space:nowrap; font-weight:500;
}
.xu-navbtn:hover{background:#F5EEDC;}
.xu-navbtn.active{background:var(--maroon); color:#fff;}
.xu-main{padding:22px; max-width:1180px; margin:0 auto;}
.xu-page h1{font-family:Georgia,'Iowan Old Style',serif; font-size:26px; margin:0 0 4px;}
.xu-lede{color:#65604f; margin:0 0 18px; font-size:14px; max-width:760px;}
.xu-cards{display:grid; grid-template-columns:repeat(auto-fit,minmax(190px,1fr)); gap:14px; margin-bottom:22px;}
.xu-card{background:#fff; border:1px solid var(--line); border-radius:12px; padding:16px; border-top:4px solid var(--maroon);}
.xu-card-amber{border-top-color:var(--amber);}
.xu-card-red{border-top-color:var(--red);}
.xu-card-num{font-family:ui-monospace,monospace; font-size:30px; font-weight:700; color:var(--maroon-dark);}
.xu-card-label{font-size:12.5px; color:#65604f; margin:4px 0 10px;}
.xu-link{display:flex; align-items:center; gap:2px; border:none; background:none; color:var(--maroon); font-size:12.5px; font-weight:600; cursor:pointer; padding:0;}
.xu-panel{background:#fff; border:1px solid var(--line); border-radius:12px; padding:18px; margin-bottom:18px;}
.xu-panel h2{font-family:Georgia,serif; font-size:16px; margin:0 0 12px;}
.xu-loglist{list-style:none; padding:0; margin:0; font-size:13px;}
.xu-loglist li{padding:7px 0; border-bottom:1px dashed var(--line);}
.xu-logtime{display:block; font-size:10.5px; color:#9a9482; font-family:ui-monospace,monospace;}
.xu-filterbar{display:flex; align-items:end; gap:14px; flex-wrap:wrap; margin-bottom:18px;}
.xu-filterbar label, .xu-formrow label{display:flex; flex-direction:column; font-size:11.5px; color:#65604f; gap:4px; font-weight:600; text-transform:uppercase; letter-spacing:.3px;}
.xu-filterbar input, .xu-filterbar select, .xu-formrow input, .xu-formrow select, textarea{
  font-family:inherit; font-size:13.5px; padding:8px 10px; border:1px solid var(--line); border-radius:7px; background:#fffdf8; color:var(--ink);
}
.xu-daychip{background:var(--maroon); color:#fff; padding:8px 14px; border-radius:7px; font-size:12.5px; font-weight:600;}
.xu-search{font-family:inherit; padding:8px 12px; border:1px solid var(--line); border-radius:20px; font-size:13px; min-width:200px; background:#fffdf8;}
.xu-empty, .xu-empty-mini{color:#8b8570; font-size:13px; padding:14px; text-align:center;}
.xu-finder-grid{display:grid; grid-template-columns:1fr 1fr 1fr; gap:14px;}
.xu-finder-col{background:#fff; border:1px solid var(--line); border-radius:12px; padding:14px; min-height:140px;}
.xu-finder-head{display:flex; align-items:center; gap:6px; font-weight:700; font-size:13px; margin-bottom:10px; padding-bottom:8px; border-bottom:2px solid var(--line);}
.xu-finder-head.free{color:var(--green);}
.xu-finder-head.busy{color:var(--maroon);}
.xu-finder-head.absent{color:var(--red);}
.xu-finder-col ul{list-style:none; margin:0; padding:0; font-size:13px;}
.xu-finder-col li{padding:5px 0; border-bottom:1px dashed var(--line); display:flex; flex-direction:column;}
.xu-finder-col li span{font-size:11px; color:#8b8570;}
.xu-formrow{display:flex; gap:14px; align-items:end; flex-wrap:wrap; margin-bottom:8px;}
.xu-btn{
  display:flex; align-items:center; gap:6px; background:var(--maroon); color:#fff; border:none; padding:9px 16px;
  border-radius:8px; font-size:13px; font-weight:600; cursor:pointer;
}
.xu-btn:disabled{opacity:.4; cursor:not-allowed;}
.xu-btn:hover:not(:disabled){background:var(--maroon-dark);}
.xu-btn-ghost{background:transparent; border:1px solid var(--line); color:#8b8570; padding:9px 16px; border-radius:8px; font-size:13px; cursor:pointer;}
.xu-iconbtn{border:none; background:#F5EEDC; padding:6px; border-radius:6px; cursor:pointer; color:var(--maroon-dark); display:inline-flex;}
.xu-affected{margin-top:10px; padding:10px 12px; background:#FBF6E8; border-radius:8px; font-size:13px; border:1px solid var(--gold-light);}
.xu-table{width:100%; border-collapse:collapse; font-size:13.5px;}
.xu-table th{text-align:left; font-size:11px; text-transform:uppercase; letter-spacing:.3px; color:#8b8570; border-bottom:2px solid var(--line); padding:8px 10px;}
.xu-table td{padding:9px 10px; border-bottom:1px solid var(--line);}
.xu-viewernotice{display:flex; align-items:center; gap:6px; background:#EFEAE0; padding:10px 14px; border-radius:8px; font-size:12.5px; color:#65604f; margin-bottom:14px;}
.xu-subrow{display:flex; flex-direction:column; gap:10px; padding:14px; border-radius:9px; margin-bottom:10px;}
.xu-subrow.open{background:#FBEDEA; border:1px solid #EFC8C0;}
.xu-subrow.covered{background:#EAF4EE; border:1px solid #C7E3D2;}
.xu-subrow-top{display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;}
.xu-subrow-meta{display:flex; gap:16px; flex-wrap:wrap; font-size:12.5px;}
.xu-subrow-date{font-weight:700; font-family:ui-monospace,monospace;}
.xu-subrow-orig{color:#65604f;}
.xu-covered-badge{display:flex; align-items:center; gap:5px; color:var(--green); font-size:12.5px; font-weight:600;}
.xu-open-badge{display:flex; align-items:center; gap:5px; color:var(--red); font-size:12.5px; font-weight:600;}
.xu-subrow-action select{padding:7px 10px; border-radius:7px; border:1px solid var(--line);}
.xu-reco-wrap{border-top:1px dashed rgba(0,0,0,.12); padding-top:10px;}
.xu-reco-label{font-size:10.5px; font-weight:700; text-transform:uppercase; letter-spacing:.4px; color:var(--maroon-dark); margin-bottom:8px;}
.xu-reco-none{font-size:12px; color:#8b8570; margin-bottom:8px;}
.xu-reco-chips{display:flex; flex-wrap:wrap; gap:8px; margin-bottom:8px;}
.xu-reco-chip{
  display:flex; flex-direction:column; align-items:flex-start; gap:1px; text-align:left;
  background:#fff; border:1px solid var(--gold-light); border-radius:9px; padding:7px 12px;
  cursor:pointer; max-width:260px;
}
.xu-reco-chip:hover{border-color:var(--gold); background:#FFFBF0;}
.xu-reco-chip.best{background:linear-gradient(180deg,#FFF9E8,#fff); border-color:var(--gold);}
.xu-reco-chip svg{color:var(--gold); margin-bottom:1px;}
.xu-reco-name{font-size:12.5px; font-weight:700; color:var(--ink); display:flex; align-items:center; gap:4px;}
.xu-reco-reason{font-size:10.5px; color:#8b8570; white-space:normal;}
.xu-reco-fallback{width:100%; padding:8px 10px; border-radius:7px; border:1px solid var(--line); font-size:12.5px; background:#fffdf8;}
.xu-page-split{display:grid; grid-template-columns:260px 1fr; gap:20px; align-items:start;}
.xu-splitnav{position:sticky; top:0;}
.xu-classlist{list-style:none; margin:10px 0 0; padding:0; max-height:70vh; overflow-y:auto; border:1px solid var(--line); border-radius:10px; background:#fff;}
.xu-classlist li{display:flex; justify-content:space-between; align-items:center; gap:6px; padding:9px 12px; font-size:13px; cursor:pointer; border-bottom:1px solid var(--line);}
.xu-classlist li:last-child{border-bottom:none;}
.xu-classlist li:hover{background:#F5EEDC;}
.xu-classlist li.active{background:var(--maroon); color:#fff;}
.xu-classlist-sem{font-size:10.5px; opacity:.7;}
.xu-dot-empty{width:7px;height:7px;border-radius:50%;background:var(--amber);}
.xu-splitmain{background:#fff; border:1px solid var(--line); border-radius:12px; padding:20px; overflow-x:auto;}
.xu-classhead h1{margin-bottom:2px;}
.xu-classmeta{font-size:12px; color:#8b8570; margin-bottom:16px; text-transform:uppercase; letter-spacing:.4px;}
.xu-timetable{display:grid; grid-template-columns:70px repeat(6,1fr); gap:4px; min-width:820px;}
.xu-tt-corner{}
.xu-tt-daylabel{text-align:center; font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:.4px; color:var(--maroon); padding:6px 0;}
.xu-tt-periodlabel{display:flex; flex-direction:column; align-items:center; justify-content:center; font-family:ui-monospace,monospace; font-weight:700; font-size:12.5px; background:var(--maroon); color:#fff; border-radius:6px;}
.xu-tt-periodlabel span{font-size:9px; font-weight:400; opacity:.8;}
.xu-tt-cell{min-height:64px; border-radius:6px; padding:6px 7px; font-size:11px; background:#FBF9F2; border:1px solid var(--line); display:flex; flex-direction:column; justify-content:center; position:relative;}
.xu-tt-cell.filled{background:#FFFDF6; border-color:#E8DFC4;}
.xu-tt-cell.fm{background:#EAF2FB; border-color:#C7DBF0;}
.xu-tt-cell.act{background:#FBEFE0; border-color:#EBCFA0;}
.xu-tt-cell.editable{cursor:pointer;}
.xu-tt-cell.editable:hover{outline:2px solid var(--gold);}
.xu-tt-subject{font-weight:700; line-height:1.25;}
.xu-tt-teacher{color:#65604f; margin-top:2px;}
.xu-tt-room{color:#9a9482; font-size:10px; margin-top:2px;}
.xu-tt-add{display:flex; align-items:center; justify-content:center; color:#c4bda4; margin:auto;}
.xu-tt-blankmark{display:flex; align-items:center; justify-content:center; color:#d8d2c0; margin:auto;}
.xu-modal-backdrop{position:fixed; inset:0; background:rgba(33,36,43,.55); display:flex; align-items:center; justify-content:center; z-index:50;}
.xu-modal{background:#fff; border-radius:14px; padding:20px; width:420px; max-width:92vw; display:flex; flex-direction:column; gap:12px;}
.xu-modal label{display:flex; flex-direction:column; font-size:11.5px; font-weight:600; text-transform:uppercase; letter-spacing:.3px; color:#65604f; gap:4px;}
.xu-modal-head{display:flex; justify-content:space-between; align-items:center;}
.xu-modal-head h3{margin:0; font-family:Georgia,serif;}
.xu-checklabel{flex-direction:row !important; align-items:center; gap:6px !important; text-transform:none !important; font-weight:500 !important;}
.xu-modal-actions{display:flex; justify-content:space-between; margin-top:4px;}
.xu-flag{background:var(--amber); color:#fff; font-size:9px; padding:2px 6px; border-radius:10px; margin-left:6px; text-transform:uppercase; vertical-align:middle;}
.xu-status-list{margin:0; padding-left:18px; font-size:13.5px; line-height:1.9;}
.xu-msg{font-size:12.5px; color:var(--maroon);}
.xu-duty-cell{display:flex; flex-direction:column; gap:4px;}
.xu-duty-primary{font-weight:700;}
.xu-duty-options{display:flex; flex-wrap:wrap; gap:4px;}
.xu-duty-optchip{font-size:10.5px; color:#8b8570; background:#F5EEDC; padding:2px 7px; border-radius:10px;}
.xu-staffrow{cursor:pointer;}
.xu-staffrow:hover{background:#FBF6E8;}
.xu-chevron{transition:transform .15s ease; color:#8b8570;}
.xu-chevron.open{transform:rotate(90deg);}
.xu-dutycount{background:var(--gold-light); color:var(--maroon-dark); font-size:11px; font-weight:700; padding:2px 9px; border-radius:10px;}
.xu-staffdetail-row td{background:#FBF9F2; padding:16px !important;}
.xu-facrecord{display:grid; grid-template-columns:1fr 1fr; gap:22px;}
.xu-facrecord-head{font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:.4px; color:var(--maroon); margin-bottom:10px;}
.xu-facrecord-day{margin-bottom:8px; font-size:12.5px;}
.xu-facrecord-day ul{list-style:none; margin:3px 0 0; padding:0;}
.xu-facrecord-day li{padding:2px 0; color:#4a4636;}
.xu-dutylist{list-style:none; margin:0; padding:0; font-size:12.5px; display:flex; flex-direction:column; gap:6px;}
.xu-dutylist li{display:flex; align-items:center; gap:8px;}
.xu-dutytag{font-size:10px; font-weight:700; padding:3px 8px; border-radius:10px; white-space:nowrap;}
.xu-dutytag.primary{background:var(--maroon); color:#fff;}
.xu-dutytag.option{background:#EFEAE0; color:#65604f;}
textarea{width:100%; font-family:ui-monospace,monospace; font-size:12px;}
.xu-termpick{display:flex; align-items:center; gap:6px; background:rgba(255,255,255,.12); border-radius:20px; padding:4px 6px 4px 10px; font-size:12px;}
.xu-termpick select{background:transparent; color:#fff; border:none; font-size:12.5px; font-family:inherit; cursor:pointer; outline:none;}
.xu-termpick option{color:var(--ink);}
button.xu-save{border:none; color:#fff; cursor:pointer; font-family:inherit;}
.xu-save-offline, .xu-save-unconfigured{background:rgba(178,58,58,.7);}
.xu-signout{border:none; background:rgba(255,255,255,.12); color:#fff; border-radius:50%; width:30px; height:30px; display:flex; align-items:center; justify-content:center; cursor:pointer;}
.xu-errorbar{display:flex; align-items:center; gap:8px; background:#FBEDEA; border:1px solid #EFC8C0; color:var(--red); padding:10px 14px; border-radius:8px; font-size:13px; margin-bottom:16px;}
.xu-infobar{background:#FBF6E8; border-color:var(--gold-light); color:var(--amber);}
.xu-spin{animation:xu-spin 1s linear infinite; vertical-align:middle; margin-right:6px;}
@keyframes xu-spin{to{transform:rotate(360deg);}}
.xu-btn-full{width:100%; justify-content:center; margin-top:10px;}
.xu-btn-sm{padding:5px 10px !important; font-size:12px !important; display:inline-flex; align-items:center; gap:4px;}
.xu-headbtn{margin-left:10px; vertical-align:middle;}
.xu-panel-warn{border-color:var(--gold-light); background:#FFFCF3;}
.xu-panel-note{font-size:12.5px; color:#65604f; margin:0 0 12px;}
.xu-fixlist{list-style:none; margin:0; padding:0; font-size:13px;}
.xu-fixlist li{display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; padding:8px 0; border-bottom:1px dashed var(--line);}
.xu-fixactions{display:inline-flex; align-items:center; gap:6px; flex-wrap:wrap;}
.xu-fixactions select{font-family:inherit; font-size:12.5px; padding:6px 8px; border:1px solid var(--line); border-radius:7px; background:#fffdf8;}
.xu-statussel{font-family:inherit; font-size:12.5px; padding:4px 6px; border:1px solid var(--line); border-radius:6px; background:#fffdf8;}
.xu-status{font-size:11px; font-weight:700; color:var(--green);}
.xu-status.left{color:var(--red);}
.xu-left td{color:#9a9482;}
.xu-nowrap{white-space:nowrap;}
.xu-table-inner{font-size:12.5px; background:#fff;}
.xu-setupopt{display:flex; justify-content:space-between; align-items:center; gap:14px; padding:12px 0; border-bottom:1px dashed var(--line); font-size:13.5px;}
.xu-currenttag{background:var(--green); color:#fff; font-size:9.5px; padding:2px 7px; border-radius:10px; margin-left:8px; text-transform:uppercase; vertical-align:middle;}
.xu-checkrow{gap:18px; margin-bottom:14px;}
.xu-msg-warn{color:var(--amber); display:flex; align-items:center; gap:6px; font-size:12px; margin:-4px 0 8px;}
.xu-balanceline{margin-top:6px; font-size:12.5px;}
.xu-overdrawn{color:var(--red); font-weight:600;}
.xu-halfday{align-self:flex-end; padding-bottom:8px;}
.xu-subrow-reason{font-weight:400; color:#65604f;}
.xu-leavetable th{vertical-align:bottom;}
.xu-th-sub{display:block; font-size:9.5px; font-weight:500; text-transform:none; letter-spacing:0; color:#8a8473;}
.xu-leftchip{display:inline-block; margin-left:8px; font-size:10.5px; font-weight:700; padding:1px 7px; border-radius:10px; background:#E7F1EA; color:var(--green);}
.xu-leftchip.low{background:#FBF1DC; color:var(--amber);}
.xu-leftchip.neg{background:#FBEDEA; color:var(--red);}
.xu-allowrow{align-items:center; margin-bottom:10px; gap:10px;}
.xu-cellinput{font-family:inherit; font-size:12.5px; padding:5px 7px; border:1px solid var(--line); border-radius:6px; background:#fffdf8;}
.xu-filterbar .xu-checklabel{font-size:12.5px; color:#65604f;}
@media (max-width:820px){
  .xu-page-split{grid-template-columns:1fr;}
  .xu-finder-grid{grid-template-columns:1fr;}
  .xu-facrecord{grid-template-columns:1fr;}
}
`;
