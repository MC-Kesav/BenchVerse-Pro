// Parsers for CMIE Prowess-style CSV exports (port of cmie.py). Operate on decoded text (callers decode the bytes).
export const FIN_KEYS = [
  ["total income", "total_income"], ["income from non-financial op", "op_income"], ["manufacturing revenue", "mfg_rev"],
  ["sales of goods", "sales_goods"], ["trading revenue", "trading_rev"], ["income from financial services", "fin_income"],
  ["change in stock", "chg_stock"], ["total expenses", "total_exp"], ["raw materials", "raw_mat"],
  ["purchase of finished goods", "purch_fg"], ["power, fuel", "power"], ["compensation to employees", "emp_cost"],
  ["depreciation", "depr"], ["amortisation", "amort"], ["financial services expenses", "fin_exp"], ["provisions", "provisions"],
  ["net profit before tax", "pbt"], ["provision for direct tax", "tax"], ["profit after tax", "pat"], ["capital & reserves", "net_worth"],
  ["total liabilities excluding", "liabilities"], ["total assets", "total_assets"],
];
export const UNIT_TO_CRORE = { "rs. crore": 1.0, "rs crore": 1.0, "inr crore": 1.0, "rs. million": 0.1, "rs. lakh": 0.01, "rs. lakhs": 0.01, "rs. thousand": 0.0001, "rs.": 1e-7 };

/** Decode bytes like the Python reader: utf-8 (BOM stripped) -> cp1252 -> latin-1. */
export function decodeBytes(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(u8).replace(/^﻿/, ""); } catch { /* fall through */ }
  try { return new TextDecoder("windows-1252").decode(u8); } catch { return new TextDecoder("latin1").decode(u8); }
}
/** RFC-4180 CSV parser -> array of rows. */
export function parseCsv(text) {
  const rows = []; let row = [], f = "", q = false, i = 0; const n = text.length;
  while (i < n) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i += 2; continue; } q = false; i++; continue; }
      f += c; i++; continue;
    }
    if (c === '"') { q = true; i++; }
    else if (c === ",") { row.push(f); f = ""; i++; }
    else if (c === "\n" || c === "\r") { row.push(f); f = ""; rows.push(row); row = []; if (c === "\r" && text[i + 1] === "\n") i++; i++; }
    else { f += c; i++; }
  }
  if (f !== "" || row.length) { row.push(f); rows.push(row); }
  // csv.reader yields [] for blank lines; mimic by mapping [""] -> []
  return rows.map((r) => (r.length === 1 && r[0] === "" ? [] : r));
}
const num = (x) => {
  x = (x || "").trim().replace(/,/g, "");
  if (!x) return null;
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(x) && !/^[+-]?(inf|infinity|nan)$/i.test(x)) return null;
  const v = Number(x); return Number.isFinite(v) ? v : null;
};

/** -> 'pl' | 'rpt' | 'pdf' | 'unknown'. `rowsProvider` is lazily called for CSVs (first 10 rows are enough). */
export function detectKind(name, headText = "") {
  const dot = name.lastIndexOf("."); const ext = dot >= 0 ? name.slice(dot).toLowerCase() : "";
  if ([".pdf", ".png", ".jpg", ".jpeg", ".tif", ".tiff"].includes(ext)) return "pdf";
  if (ext !== ".csv") return "unknown";
  const rows = parseCsv(headText).slice(0, 10);
  const flat = rows.map((r) => r.join(" ")).join(" ").toLowerCase();
  if (flat.includes("transaction type") && flat.includes("party")) return "rpt";
  if (flat.includes("company name") && (flat.includes("standardised") || flat.includes("cmie") || flat.includes("total income"))) return "pl";
  return "unknown";
}
export function loadFinancials(text) {
  const rows = parseCsv(text);
  const hdr = rows.findIndex((r) => r.length && r[0].trim().toLowerCase() === "company name");
  if (hdr < 2) throw new Error("Not a recognised CMIE financials CSV (no 'Company Name' header row).");
  const header = rows[hdr], years = rows[hdr - 1], units = hdr >= 2 ? rows[hdr - 2] : [];
  const basis = hdr >= 3 && rows[hdr - 3].length > 1 ? rows[hdr - 3][1] : "";
  const colmap = [];
  for (let ci = 1; ci < header.length; ci++) {
    const h = header[ci].trim().toLowerCase();
    const hit = FIN_KEYS.find(([pre]) => h.startsWith(pre));
    if (!hit) continue;
    const yr = ci < years.length ? years[ci].trim() : "";
    const un = ci < units.length ? units[ci].trim().toLowerCase() : "rs. crore";
    colmap.push([ci, yr, hit[1], un in UNIT_TO_CRORE ? UNIT_TO_CRORE[un] : 1.0]);
  }
  const out = {};
  for (let i = hdr + 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r.length || !r[0].trim()) continue;
    const name = r[0].trim();
    for (const [ci, yr, key, scale] of colmap) {
      if (ci >= r.length) continue;
      const v = num(r[ci]);
      if (v === null) continue;
      ((out[name] ||= {})[yr] ||= {})[key] = v * scale;
    }
  }
  return [out, basis];
}
export function loadRpt(text) {
  const rows = parseCsv(text);
  const hdr = rows.findIndex((r) => r.length && r[0].trim().toLowerCase() === "company name");
  if (hdr < 0) throw new Error("Not a recognised RPT CSV (no 'Company Name' header row).");
  const h = rows[hdr].map((c) => c.trim().toLowerCase());
  const ix = {};
  for (const n of ["company name", "date", "transaction type", "transaction value", "unit"]) if (h.includes(n)) ix[n] = h.indexOf(n);
  if (Object.keys(ix).length < 5) throw new Error("RPT CSV is missing expected columns.");
  const mx = Math.max(...Object.values(ix));
  const out = {};
  for (let i = hdr + 1; i < rows.length; i++) {
    const r = rows[i];
    if (r.length <= mx) continue;
    const name = r[ix["company name"]].trim(), date = r[ix["date"]].trim();
    const tt = r[ix["transaction type"]].trim().toLowerCase(), unit = r[ix["unit"]].trim().toLowerCase();
    const val = num(r[ix["transaction value"]]);
    if (val === null || !name) continue;
    const pct = unit.includes("%") || tt.includes(" as % of ");
    let key;
    if (tt.startsWith("total revenue receipts")) key = pct ? "rec_pct" : "rec";
    else if (tt.startsWith("total revenue expenses")) key = pct ? "exp_pct" : "exp";
    else continue;
    ((out[name] ||= {})[date] ||= {})[key] = val;
  }
  return out;
}
