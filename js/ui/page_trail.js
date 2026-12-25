import * as bm from "../core/benchmark.js";
import { C } from "./theme.js";
import { h, card, pageHeader, select, table, FunnelChart, setTip } from "./widgets.js";

const STATUS_COL = { Accepted: C.green, Rejected: C.red, Pending: C.amber };
const fmt = (v) => { if (v === null || v === undefined) return ""; if (typeof v === "string") return v; return Math.abs(v) < 1e7 ? v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : v.toLocaleString("en-US", { maximumFractionDigits: 0 }); };

export class TrailPage {
  constructor(state) {
    this.s = state; this.sel = 0; this.stages = [];
    this.el = h("div.page.scrolly#page-trail");
    this.funnel = new FunnelChart((i) => this.select(i));
    const c1 = card("Search funnel"); c1.append(this.funnel.el); c1.style.minHeight = "440px";
    this.crit = table(["#", "Criteria", "Evaluated", "Accepted", "Rejected", "Pending"], { cls: "wrap" });
    const c2 = card("Criteria applied"); c2.append(this.crit.wrap); c2.style.minHeight = "440px";
    const top = h("div.g23", c1, c2);
    this.title = h("div.h2", { style: { flex: 1 } });
    this.search = h("input", { type: "text", placeholder: "Search company…", style: { width: "260px" }, oninput: () => this.fill() });
    this.flt = select(["All", "Accepted", "Rejected", "Pending"].map((x) => [x, x]), "All"); this.flt.style.width = "150px"; this.flt.addEventListener("change", () => this.fill());
    this.param = h("div.muted"); this.T = table(["#", "Company"]); this.count = h("div.muted");
    const c3 = card(""); c3.style.minHeight = "560px"; this.T.wrap.style.minHeight = "380px"; this.T.wrap.style.maxHeight = "640px";
    c3.append(h("div.row", this.title, this.search, this.flt), this.param, this.T.wrap, this.count);
    this.el.append(pageHeader("Search Trail", "Step-by-step workings: how the comparables were selected and who was accepted or rejected at every criterion"), top, c3);
    this.el.style.paddingBottom = "36px";
  }
  refresh() {
    this.stages = this.s.allStages(); const rows = bm.stageSummary(this.stages);
    this.sel = Math.min(this.sel, Math.max(rows.length - 1, 0));
    this.funnel.setRows(rows, this.sel);
    this.crit.tbody.replaceChildren(...rows.map((r, i) => {
      const tr = h("tr", { class: i === this.sel ? "sel" : "" }, h("td", String(r.no)), h("td", r.title), h("td.r", r.evaluated.toLocaleString("en-US")),
        h("td.r", { style: { color: C.green } }, r.accepted.toLocaleString("en-US")), h("td.r", { style: { color: C.red } }, r.rejected.toLocaleString("en-US")),
        h("td.r", { style: { color: C.amber } }, r.key === "qual" ? r.pending.toLocaleString("en-US") : ""));
      tr.querySelectorAll("td").forEach((td) => { td.style.maxWidth = "520px"; td.style.whiteSpace = "normal"; }); setTip(tr, `Criteria ${r.no}: ${r.title}\n${r.param}`);
      tr.addEventListener("click", () => this.select(i)); return tr;
    }));
    this.fill();
  }
  select(i) { if (i < 0 || i >= this.stages.length) return; this.sel = i; this.funnel.setRows(bm.stageSummary(this.stages), i); [...this.crit.tbody.children].forEach((r, k) => r.classList.toggle("sel", k === i)); this.fill(); }
  fill() {
    if (!this.stages.length) {
      this.title.textContent = "No search has been run yet"; this.param.textContent = "Upload the CMIE files, then press “Apply filters” on the Process tab.";
      this.T.thead.replaceChildren(); this.T.tbody.replaceChildren(); this.count.textContent = ""; return;
    }
    const st = this.stages[this.sel];
    this.title.textContent = `Criteria ${this.sel + 1}: ${st.title}`;
    this.param.textContent = `Parameter: ${st.param}   |   ${st.n_in.toLocaleString("en-US")} evaluated  ·  ${st.n_acc.toLocaleString("en-US")} accepted  ·  ${st.n_rej.toLocaleString("en-US")} rejected` + (st.n_pend ? `  ·  ${st.n_pend.toLocaleString("en-US")} pending` : "");
    const q = this.search.value.toLowerCase(), f = this.flt.value;
    const hdr = ["#", "Company", ...st.cols, "Result", st.key !== "qual" ? "Reason" : "Remarks"];
    const rows = st.rows.filter((r) => (!q || r.name.toLowerCase().includes(q)) && (f === "All" || r.status === f)), shown = rows.slice(0, 2500);
    this.T.thead.replaceChildren(h("tr", hdr.map((t, i) => h("th", { class: i >= 2 && i < hdr.length - 2 ? "r" : "" }, t))));
    const frag = document.createDocumentFragment();
    shown.forEach((r, k) => {
      const cells = [String(k + 1), r.name, ...r.vals.map(fmt), r.status, r.reason];
      frag.append(h("tr", cells.map((v, c) => {
        const td = h("td", v);
        if (c >= 2 && c < cells.length - 2) td.classList.add("r");
        if (c === cells.length - 2) { td.style.color = STATUS_COL[r.status] || C.text; td.classList.add("c"); }
        return td;
      })));
    });
    this.T.tbody.replaceChildren(frag);
    this.count.textContent = `Showing ${shown.length.toLocaleString("en-US")} of ${rows.length.toLocaleString("en-US")} companies` + (rows.length > 2500 ? "  (first 2,500 - the Excel export lists all)" : "");
  }
  onShow() { this.funnel.draw(); }
}
