import * as bm from "../core/benchmark.js";
import { ocrEngineStatus } from "../core/ocr.js";
import { C } from "./theme.js";
import { h, btn, card, pageHeader, check, numField, select } from "./widgets.js";

const sel = (obj) => Object.entries(obj);

export class ProcessPage {
  constructor(state) {
    this.s = state; this.busy = false;
    this.el = h("div.page#page-process"); this.el.style.gap = "18px";
    const form = () => h("div.form");
    // 1 data scope
    const c1 = card("1 · Data scope"), f1 = form();
    this.yearsBox = h("div", { style: { display: "grid", gridTemplateColumns: "repeat(3,max-content)", gap: "6px 14px" } }); this.yearChecks = [];
    this.chkAll = check("Require financial data in every selected year", true);
    this.minT = numField(1, { max: 1e8, suffix: " cr" }); this.maxT = numField(0, { max: 1e8, suffix: " cr", special: "no limit" });
    f1.append(h("label", "Comparable years"), this.yearsBox, h("label"), this.chkAll, h("label", "Operating revenue - lower limit"), this.minT, h("label", "Operating revenue - upper limit"), this.maxT);
    c1.append(f1);
    // 2 financial strength
    const c2 = card("2 · Financial strength"), f2 = form();
    this.lossMode = select(sel(bm.LOSS_MODES), "continuous"); this.lossN = h("input", { type: "number", min: 1, max: 10, value: 2, step: 1 });
    this.nwMin = numField(0, { min: -1e8, max: 1e8, suffix: " cr" }); this.nwMax = numField(0, { max: 1e8, suffix: " cr", special: "no limit" }); this.nwBasis = select(sel(bm.NW_BASIS), "every");
    f2.append(h("label", "Operating-loss rule"), this.lossMode, h("label", "… N years (if selected)"), this.lossN, h("label", "Net worth - lower limit"), this.nwMin,
      h("label", "Net worth - upper limit"), this.nwMax, h("label", "Net worth tested on"), this.nwBasis);
    c2.append(f2);
    // 3 cost & income
    const c3 = card("3 · Cost & income structure"), f3 = form();
    this.empMin = numField(0, { max: 100, suffix: " %", special: "off" }); this.empMax = numField(0, { max: 100, suffix: " %", special: "off" }); this.fin = numField(10, { max: 100, suffix: " %", special: "off" });
    this.excl = h("input", { type: "text", value: new bm.ScreenSettings().name_exclude }); this.incl = h("input", { type: "text", placeholder: "e.g. software; technologies  (optional)" });
    f3.append(h("label", "Employee cost % of revenue - min"), this.empMin, h("label", "Employee cost % of revenue - max"), this.empMax, h("label", "Financial-services income - max share"), this.fin,
      h("label", "Exclude names containing  ( ; )"), this.excl, h("label", "Only names containing  ( ; )"), this.incl);
    c3.append(f3);
    // 4 RPT
    const c4 = card("4 · Related-party transactions"), f4 = form();
    this.rpt = numField(25, { max: 100, suffix: " %", special: "off" }); this.rptBasis = select(sel(bm.RPT_BASIS), "max"); this.rptAgg = select(sel(bm.RPT_AGG), "each");
    this.rptMissing = check("Reject companies with no RPT data", false);
    f4.append(h("label", "RPT cap"), this.rpt, h("label", "RPT measured as"), this.rptBasis, h("label", "Years"), this.rptAgg, h("label"), this.rptMissing);
    c4.append(f4);
    // 5 benchmarking
    const c5 = card("5 · Benchmarking setup"), f5 = form();
    this.pli = select(sel(bm.PLIS), "OP/OC"); this.meth = select(sel(bm.RANGE_METHODS), "INDIA");
    this.cLo = numField(25, { max: 100, suffix: " th pct" }); this.cHi = numField(75, { max: 100, suffix: " th pct" }); this.cInt = check("Interpolated percentiles (not nearest rank)", false);
    this.customRows = [h("label", "Custom range - lower"), this.cLo, h("label", "Custom range - upper"), this.cHi, h("label"), this.cInt];
    f5.append(h("label", "Primary profit level indicator"), this.pli, h("label", "Primary arm's length range"), this.meth, ...this.customRows,
      h("label"), h("div.muted", "The primary PLI and range drive the headline conclusion. The Excel workbook and PDF also show every PLI (OP/OC, OP/OR, Berry ratio, OP/TA) under the 35-65, 25-75, 20-80, 10-90 and full range side by side."));
    c5.append(f5);
    this.meth.addEventListener("change", () => this.customVis());
    const left = h("div.col.procMain", c1, c2, c3, c4, c5);
    // right panel
    const r1 = card("Step 1 · OCR of scanned statements");
    this.ocrLbl = h("div.muted", "No scanned files uploaded."); this.tessLbl = h("div");
    this.bOcr = btn("Run OCR", "primary", "scan", "#fff", () => this.runOcr()); this.bOcr.classList.add("tall");
    r1.append(this.ocrLbl, this.tessLbl, this.bOcr);
    const r2 = card("Step 2 · Apply filters");
    this.scrLbl = h("div.muted", "Load CMIE CSV files on the Upload tab first.");
    this.bScr = btn("Apply filters", "primary", "play", "#fff", () => this.runScreen()); this.bScr.classList.add("tall");
    r2.append(this.scrLbl, this.bScr);
    this.bAll = btn("Run everything", "accent", "arrow", "#fff", () => this.runAll()); this.bAll.classList.add("xl");
    this.bar = h("div.progress", h("i")); this.bar.style.display = "none";
    this.log = h("textarea", { readOnly: true, placeholder: "Processing log…", style: { flex: "1", minHeight: "160px" } });
    const right = h("div.col.procSide", r1, r2, this.bAll, this.bar, this.log);
    this.el.append(pageHeader("Process", "Read the scanned statements (OCR) and set the filters used to shortlist comparable companies"),
      h("div.row.grow", { style: { alignItems: "stretch", gap: "28px" } }, left, right));
    this.customVis(); this.refresh();
  }
  customVis() { const on = this.meth.value === "CUSTOM"; this.customRows.forEach((e) => { e.style.display = on ? "" : "none"; }); }
  collect() {
    const st = this.s.settings;
    st.years = this.yearChecks.filter((c) => c.input.checked).map((c) => c.label);
    st.require_all_years = this.chkAll.input.checked; st.min_turnover = this.minT.value; st.max_turnover = this.maxT.value;
    st.loss_mode = this.lossMode.value; st.loss_years_n = Math.max(1, parseInt(this.lossN.value) || 1);
    st.min_networth = this.nwMin.value; st.max_networth = this.nwMax.value; st.nw_basis = this.nwBasis.value;
    st.min_emp_pct = this.empMin.value; st.max_emp_pct = this.empMax.value; st.max_fin_income_pct = this.fin.value;
    st.name_exclude = this.excl.value; st.name_include = this.incl.value;
    st.max_rpt_pct = this.rpt.value; st.exclude_missing_rpt = this.rptMissing.input.checked; st.rpt_basis = this.rptBasis.value; st.rpt_agg = this.rptAgg.value;
    this.s.pli = this.pli.value; this.s.method = this.meth.value;
    this.s.custom = [this.cLo.value, Math.max(this.cHi.value, this.cLo.value), this.cInt.input.checked];
  }
  refresh() {
    const s = this.s, yrs = s.availableYears();
    if (this.yearChecks.map((c) => c.label).join() !== yrs.join()) {
      const have = new Set(this.yearChecks.filter((c) => c.input.checked).map((c) => c.label)), had = this.yearChecks.length > 0;
      this.yearChecks = yrs.map((y) => { const c = check(y, had && have.size ? have.has(y) : s.settings.years.includes(y)); c.label = y; c.style.minWidth = "104px"; return c; });
      this.yearsBox.replaceChildren(...this.yearChecks);
    }
    const nPdf = s.filesOf("pdf").length, done = s.filesOf("pdf").filter((f) => s.ocr_results[f.id]).length;
    this.ocrLbl.textContent = !nPdf ? "No scanned files uploaded." : `${done} of ${nPdf} scanned file(s) processed. ${s.items.length} line items extracted - verify them on the Review tab.`;
    this.tessLbl.innerHTML = ocrEngineStatus() ? `<span style="color:${C.green}">● OCR engine ready</span>  <span style="color:${C.muted}">Tesseract (built in - runs in your browser, nothing to install)</span>`
      : `<span style="color:${C.red}">● OCR engine could not be loaded - reload the page</span>`;
    this.bOcr.disabled = this.busy || !nPdf;
    const sc = s.screen.size, nco = Object.keys(s.companies).length;
    this.scrLbl.textContent = !nco ? "Load CMIE CSV files on the Upload tab first." : `${nco.toLocaleString("en-US")} companies loaded. ` + (sc ? `${s.shortlist().length.toLocaleString("en-US")} passed all quantitative filters.` : "Filters not applied yet.");
    this.bScr.disabled = this.busy || !nco; this.bAll.disabled = this.busy;
    if (document.activeElement !== this.pli) this.pli.value = s.pli;
    if (document.activeElement !== this.meth) this.meth.value = s.method;
    this.cLo.value = s.custom[0]; this.cHi.value = s.custom[1]; this.cInt.input.checked = s.custom[2]; this.customVis();
  }
  say(m) { this.log.value += (this.log.value ? "\n" : "") + m; this.log.scrollTop = this.log.scrollHeight; }
  setBusy(on) { this.busy = on; this.bar.style.display = on ? "" : "none"; this.refresh(); }
  async run(fn) {
    this.collect(); this.setBusy(true);
    try { await fn(); } catch (e) { console.error(e); this.say(`ERROR: ${e.message || e}`); } finally { this.setBusy(false); this.s.notify(); }
  }
  runOcr() { return this.run(async () => { await this.s.runOcr((m) => { if (!m.includes("recognising")) this.say(m); }); this.say("OCR complete"); }); }
  runScreen() {
    return this.run(async () => {
      await new Promise((r) => setTimeout(r, 30));
      this.s.runScreening((i, n) => this.say(`Criteria ${i} of ${n} applied…`));
      for (const x of this.s.stages) this.say(`${x.title}: ${x.n_acc.toLocaleString("en-US")} accepted / ${x.n_rej.toLocaleString("en-US")} rejected`);
    });
  }
  async runAll() {
    if (this.s.filesOf("pdf").length) await this.runOcr();
    if (Object.keys(this.s.companies).length) await this.runScreen();
  }
}
