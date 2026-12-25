// Application state shared by all tabs (port of state.py, browser edition).
import { AppConfig } from "./config.js";
import * as bm from "./core/benchmark.js";
import * as cmie from "./core/cmie.js";
import * as ocr from "./core/ocr.js";
import * as s3 from "./core/schedule3.js";
import { todayISO } from "./core/util.js";

export const KIND_LABEL = { pl: "CMIE financials (P&L) CSV", rpt: "Related-party transactions CSV", pdf: "Scanned statement (PDF / image)" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const yearKey = (y) => { const [mo, yr] = y.split(" "); return parseInt(yr) * 100 + MONTHS.indexOf(mo.slice(0, 3)); };

export class AppState {
  constructor(cfg = null) {
    this.cfg = cfg || AppConfig.load();
    this.files = [];            // {id, name, kind, info, size_kb, file}
    this._fin = {}; this._rpt = {};
    this.companies = {}; this.rpt = {}; this.basis = "";
    this.ocr_results = {};      // id -> result
    this.items = [];
    this.tested_name = ""; this.tested_desc = ""; this.periods = []; this.unit = "INR Lakhs";
    this.settings = new bm.ScreenSettings();
    this.pli = "OP/OC"; this.method = "INDIA";
    this.reviewer = ""; this.review_date = todayISO();
    this.custom = [25.0, 75.0, false];
    this.screen = new Map(); this.stages = []; this.qual = {}; this.activity = []; this.listeners = [];
  }
  notify() { for (const cb of [...this.listeners]) { try { cb(); } catch (e) { console.error(e); } } }
  log(msg) { const d = new Date(); this.activity.push(`${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}  ${msg}`); this.activity = this.activity.slice(-200); }

  // ---- files
  async addFiles(fileList) {
    let added = 0; const errors = [];
    const have = new Set(this.files.map((f) => f.id));
    for (const file of fileList) {
      const id = `${file.name}|${file.size}|${file.lastModified}`;
      if (have.has(id)) { errors.push(`${file.name}: already added`); continue; }
      let text = "";
      const isCsv = file.name.toLowerCase().endsWith(".csv");
      if (isCsv) text = cmie.decodeBytes(await file.arrayBuffer());
      const kind = cmie.detectKind(file.name, text.slice(0, 60000));
      if (kind === "unknown") { errors.push(`${file.name}: not a recognised CMIE CSV, PDF or image`); continue; }
      const uf = { id, name: file.name, kind, info: "", size_kb: file.size / 1024, file };
      try {
        if (kind === "pl") {
          const [data, basis] = cmie.loadFinancials(text);
          this._fin[id] = data;
          uf.info = `${Object.keys(data).length.toLocaleString("en-US")} companies  |  ${basis.replace("Standardised Annual Finance", "").trim() || "standalone"}`;
        } else if (kind === "rpt") {
          const data = cmie.loadRpt(text);
          this._rpt[id] = data;
          uf.info = `${Object.keys(data).length.toLocaleString("en-US")} companies with RPT data`;
        } else uf.info = "Ready for OCR";
      } catch (e) { errors.push(`${file.name}: ${e.message}`); continue; }
      this.files.push(uf); have.add(id); added++;
      this.log(`Added ${uf.name} (${KIND_LABEL[kind]})`);
    }
    this._merge(); this.notify();
    return [added, errors];
  }
  removeFile(id) {
    const f = this.files.find((x) => x.id === id);
    this.files = this.files.filter((x) => x.id !== id);
    delete this._fin[id]; delete this._rpt[id];
    if (this.ocr_results[id]) {
      for (const p of this.ocr_results[id].pages) URL.revokeObjectURL(p.url);
      delete this.ocr_results[id];
      this.items = this.items.filter((i) => i.source !== (f && f.name));
    }
    this.log(`Removed ${f ? f.name : id}`);
    this._merge(); this.screen = new Map(); this.stages = []; this.notify();
  }
  _merge() {
    this.companies = {}; this.rpt = {};
    for (const f of this.files) {
      if (f.kind === "pl" && this._fin[f.id]) for (const [n, yrs] of Object.entries(this._fin[f.id])) Object.assign((this.companies[n] ||= {}), yrs);
      if (f.kind === "rpt" && this._rpt[f.id]) for (const [n, yrs] of Object.entries(this._rpt[f.id])) Object.assign((this.rpt[n] ||= {}), yrs);
    }
    const yrs = this.availableYears();
    let keep = this.settings.years.filter((y) => yrs.includes(y));
    if (!keep.length && yrs.length) {
      const annual = yrs.filter((y) => y.startsWith("Mar")); const a = annual.length ? annual : yrs;
      keep = a.length >= 4 ? a.slice(-4, -1) : a.slice(-3);
    }
    this.settings.years = keep;
  }
  availableYears() {
    const ys = new Set();
    for (const yrs of Object.values(this.companies)) for (const y of Object.keys(yrs)) ys.add(y);
    return [...ys].filter((y) => y.startsWith("Mar")).sort((a, b) => yearKey(a) - yearKey(b));
  }
  filesOf(kind) { return this.files.filter((f) => f.kind === kind); }

  // ---- OCR
  async runOcr(progress = null) {
    for (const f of this.filesOf("pdf")) {
      if (this.ocr_results[f.id]) continue;
      const res = await ocr.processFile(f.file, this.cfg.ocr_dpi, progress);
      this.ocr_results[f.id] = res;
      f.info = `${res.items.length} line items | ${res.unit}`;
      this.items = this.items.filter((i) => i.source !== f.name).concat(res.items);
      if (res.periods.length && !this.periods.length) this.periods = res.periods;
      if (res.unit) this.unit = res.unit;
      if (res.entity && !this.tested_name) this.tested_name = res.entity;
      for (const m of res.messages) this.log(`${f.name}: ${m}`);
    }
    this.notify();
  }
  testedValues(onlyApproved = true) {
    const pl = {}, bs = {};
    for (const it of this.items) {
      if (onlyApproved && it.status !== "approved") continue;
      const d = ((it.stmt === "PL" ? pl : bs)[it.key] ||= {});
      if (this.periods.length > 0 && it.cur !== null) d[this.periods[0]] = it.cur;
      if (this.periods.length > 1 && it.prior !== null) d[this.periods[1]] = it.prior;
    }
    return [pl, bs];
  }
  ocrCounts() { const c = { pending: 0, approved: 0, rejected: 0 }; for (const i of this.items) c[i.status]++; return c; }
  ocrChecks() {
    const out = [];
    for (const stmt of ["PL", "BS"]) this.periods.slice(0, 2).forEach((per, pi) => {
      const vals = {};
      for (const i of this.items) if (i.stmt === stmt && i.status !== "rejected") { const v = pi === 0 ? i.cur : i.prior; if (v !== null && v !== undefined) vals[i.key] = v; }
      for (const [name, e, r, ok] of s3.validate(stmt, vals)) out.push([stmt, per, name, e, r, ok]);
    });
    return out;
  }

  // ---- screening
  runScreening(progress = null) {
    [this.screen, this.stages] = bm.runFunnel(this.companies, this.rpt, this.settings, progress);
    const q = {};
    for (const [k, v] of Object.entries(this.qual)) if (this.screen.has(k) && this.screen.get(k).passed) q[k] = v;
    this.qual = q;
    let p = 0; for (const r of this.screen.values()) if (r.passed) p++;
    this.log(`Screening complete: ${p.toLocaleString("en-US")} of ${this.screen.size.toLocaleString("en-US")} companies passed quantitative filters`);
    this.notify();
  }
  shortlist() { return [...this.screen.entries()].filter(([, r]) => r.passed).map(([n]) => n).sort(bm.pyCmp); }
  qualStage() {
    const st = new bm.Stage("qual", "Qualitative review - functional comparability (business profile reviewed, then accepted / rejected)",
      "Manual review of each shortlisted company's business profile", ["Business profile"]);
    for (const n of this.shortlist()) {
      const d = this.decision(n), q = this.qual[n] || {};
      st.rows.push({ name: n, vals: [q.profile || ""], status: { accepted: "Accepted", rejected: "Rejected" }[d] || "Pending", reason: q.note || "" });
    }
    return st;
  }
  allStages() { return this.stages.length ? [...this.stages, this.qualStage()] : []; }
  decision(n) { return (this.qual[n] || {}).decision || "pending"; }
  setQual(n, { profile, decision, note } = {}) {
    const q = (this.qual[n] ||= { profile: "", decision: "pending", note: "" });
    if (profile !== undefined) q.profile = profile;
    if (decision !== undefined) q.decision = decision;
    if (note !== undefined) q.note = note;
    this.notify();
  }
  counts() {
    const sl = this.shortlist();
    const acc = sl.filter((n) => this.decision(n) === "accepted").length, rej = sl.filter((n) => this.decision(n) === "rejected").length;
    return { total: this.screen.size || Object.keys(this.companies).length, passed: sl.length, accepted: acc, rejected: rej, pending: sl.length - acc - rej };
  }

  // ---- report
  exportProblems() {
    const p = [];
    if (!this.items.length || this.ocrCounts().approved === 0) p.push("No approved tested-party figures. Upload scanned statements, run OCR and approve the figures on the Review tab.");
    if (this.counts().accepted === 0) p.push("No accepted comparables. Run the filters and accept companies on the Review tab.");
    return p;
  }
  signature() {
    return JSON.stringify([this.accepted(), this.items.map((i) => [i.stmt, i.key, i.cur, i.prior, i.status]), this.settings, this.pli, this.method, this.custom,
      this.tested_name, this.periods, this.unit, this.screen.size, this.reviewer.trim(), this.review_date,
      Object.entries(this.qual).sort(([a], [b]) => bm.pyCmp(a, b)).map(([n, q]) => [n, q.decision, (q.profile || "").slice(0, 40), q.note || ""])]);
  }
  accepted() { return this.shortlist().filter((n) => this.decision(n) === "accepted"); }
  buildReport() {
    const [pl, bs] = this.testedValues();
    const comps = [];
    for (const n of this.accepted()) {
      const yrs = {};
      for (const y of this.settings.years) { const m = bm.yearMetrics(this.companies[n][y]); if (m) yrs[y] = m; }
      if (!Object.keys(yrs).length) continue;
      const rp = {}; for (const y of this.settings.years) rp[y] = ((this.rpt[n] || {})[y]) ?? null;
      comps.push({ name: n, years: yrs, rpt: rp, profile: (this.qual[n] || {}).profile || "", note: (this.qual[n] || {}).note || "" });
    }
    const log = [];
    for (const n of Object.keys(this.companies).sort(bm.pyCmp)) {
      const r = this.screen.get(n); let status, reason;
      if (!r) { status = "Not screened"; reason = ""; }
      else if (!r.passed) { status = "Rejected - Quantitative"; reason = r.reasons.join("; "); }
      else { const d = this.decision(n), q = this.qual[n] || {}; status = { accepted: "Accepted", rejected: "Rejected - Qualitative" }[d] || "Pending review"; reason = q.note || ""; }
      log.push({ name: n, status, reason, stage: (r && !r.passed ? r.rejected_at : ""), profile: (this.qual[n] || {}).profile || "" });
    }
    return bm.buildReport(this.tested_name || "Tested party", this.periods.slice(0, 2), this.unit, ocr.UNIT_FACTORS[this.unit] ?? 0.01, pl, bs, comps, log,
      this.settings, this.pli, this.method, this.allStages(), this.custom, this.companies, this.rpt, this.reviewer, this.review_date);
  }
}
