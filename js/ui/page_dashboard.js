import * as bm from "../core/benchmark.js";
import { C, iconSvg } from "./theme.js";
import { h, btn, card, kpi, pageHeader, RangeChart, FunnelChart, fmtN } from "./widgets.js";

export class DashboardPage {
  constructor(state, goto) {
    this.s = state; this.goto = goto;
    this.el = h("div.page.scrolly#page-dashboard");
    const top = h("div.row", { style: { alignItems: "flex-start", marginBottom: "20px" } }, h("div.flex1", pageHeader("Dashboard", "Live overview of your benchmarking study")),
      btn("Start / continue", "accent", "arrow", "#fff", () => this.next()));
    this.k_files = kpi("FILES UPLOADED", C.blue); this.k_comp = kpi("COMPANIES LOADED", C.blue); this.k_pass = kpi("PASSED QUANT. FILTERS", C.yellow);
    this.k_acc = kpi("ACCEPTED COMPARABLES", C.green); this.k_ocr = kpi("OCR LINES APPROVED", C.yellow);
    const grid = h("div.kpis", this.k_files, this.k_comp, this.k_pass, this.k_acc, this.k_ocr);
    this.chart = new RangeChart(340); this.funnel = new FunnelChart();
    this.verdict = h("div.h2", { style: { paddingTop: "10px" } });
    const c1 = card("Arm's length range vs tested party"); c1.append(this.chart.el, this.verdict);
    const cf = card("Search funnel"); cf.append(this.funnel.el);
    this.funnel.el.style.minHeight = "340px";
    const mid = h("div.g32", c1, cf);
    const c2 = card("Workflow"); this.steps = [];
    for (const [t, d] of [["Upload", "Add CMIE CSVs and scanned statements"], ["Process", "OCR + filters"], ["Review", "Approve OCR, accept / reject"], ["Export", "Preview, then save Excel + PDF"]]) {
      const dot = h("span", { style: { width: "28px", display: "inline-flex", flex: "none" } });
      c2.append(h("div.row", dot, h("div", h("b", t), "  ", h("span.muted", d)))); this.steps.push(dot);
    }
    const c3 = card("Recent activity"); this.log = h("div.list.alt", { style: { minHeight: "150px" } }); c3.append(this.log);
    const low = h("div.g23", c2, c3);
    this.el.append(top, grid, mid, low);
  }
  next() {
    const s = this.s;
    if (!s.files.length) this.goto(1);
    else if (!s.screen.size || (s.filesOf("pdf").length && !Object.keys(s.ocr_results).length)) this.goto(2);
    else if (s.counts().accepted === 0 || s.ocrCounts().pending) this.goto(3);
    else this.goto(5);
  }
  refresh() {
    const s = this.s, c = s.counts(), oc = s.ocrCounts();
    this.k_files.set(s.files.length, `${s.filesOf("pl").length} P&L  |  ${s.filesOf("rpt").length} RPT  |  ${s.filesOf("pdf").length} scans`);
    this.k_comp.set(fmtN(Object.keys(s.companies).length), `${fmtN(Object.keys(s.rpt).length)} with RPT data`);
    this.k_pass.set(s.screen.size ? fmtN(c.passed) : "-", !s.screen.size ? "run filters on Process tab" : `of ${fmtN(c.total)} screened`);
    this.k_acc.set(c.accepted, `${c.pending} pending  |  ${c.rejected} rejected`);
    const tot = oc.pending + oc.approved + oc.rejected;
    this.k_ocr.set(tot ? `${oc.approved}/${tot}` : "-", tot ? `${oc.pending} pending review` : "no scans processed");
    const done = [!!s.files.length, !!s.screen.size && (!s.filesOf("pdf").length || !!Object.keys(s.ocr_results).length), c.accepted > 0 && oc.pending === 0, false];
    this.steps.forEach((dot, i) => { dot.innerHTML = iconSvg(done[i] ? "check" : "arrow", done[i] ? C.green : C.muted, 18); });
    this.log.replaceChildren(...(s.activity.slice(-25).reverse().length ? s.activity.slice(-25).reverse() : ["No activity yet - start on the Upload tab."]).map((t) => h("div.it", t)));
    this.funnel.setRows(bm.stageSummary(s.allStages()));
    let data = null, verdict = "";
    try {
      if (c.accepted) {
        const rd = s.buildReport();
        if (rd.stats && rd.comps.length) {
          const vals = rd.comps.map((x) => x.pli).filter((v) => v !== null);
          const r = rd.result && Object.keys(rd.result).length ? rd.result : null;
          data = { values: vals, lo: rd.stats.lo, hi: rd.stats.hi, median: rd.stats.median, ratio: rd.pli === "BERRY", tested: r ? r.pli : null, within: r ? r.within : null };
          if (r) { const f = rd.pli === "BERRY" ? (v) => v.toFixed(2) : (v) => `${(v * 100).toFixed(2)}%`;
            verdict = `Tested party ${f(r.pli)} is ${r.within ? "WITHIN" : "OUTSIDE"} the range ${f(rd.stats.lo)} - ${f(rd.stats.hi)}  (${bm.PLIS[rd.pli]})`; }
        }
      }
    } catch (e) { console.warn(e); }
    this.chart.setData(data); this.verdict.textContent = verdict;
  }
  onShow() { this.chart.draw(); this.funnel.draw(); }
}
