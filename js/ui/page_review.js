import * as bm from "../core/benchmark.js";
import * as ocr from "../core/ocr.js";
import * as s3 from "../core/schedule3.js";
import { C } from "./theme.js";
import { h, btn, card, pageHeader, select, table } from "./widgets.js";

const COLS = ["✓", "Stmt", "Schedule III line", "OCR text read", "Current yr", "Prior yr", "Conf.", "Flags", "Status"];
const f2 = (v) => (v === null || v === undefined ? "" : v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

class OcrReview {
  constructor(state) {
    this.s = state; this.zoom = 0.55; this.sel = new Set(); this.rows = []; this.last = null;
    this.p1 = h("input", { type: "text", style: { width: "100px" }, onchange: () => this.periods() }); this.p2 = h("input", { type: "text", style: { width: "100px" }, onchange: () => this.periods() });
    this.unit = select(Object.keys(ocr.UNIT_FACTORS).map((k) => [k, k]), "INR Lakhs"); this.unit.style.width = "auto"; this.unit.addEventListener("change", () => { this.s.unit = this.unit.value; this.s.notify(); });
    const top = h("div.row", { style: { marginTop: "10px" } }, h("span", "Period 1 (current)"), this.p1, h("span", "Period 2 (prior)"), this.p2, h("span", "Unit"), this.unit);
    const bars = h("div.row", { style: { justifyContent: "flex-end", marginTop: "10px" } },
      btn("Approve all", "good", null, "#fff", () => { for (const i of this.s.items) if (i.status !== "rejected") i.status = "approved"; this.s.notify(); }),
      btn("Approve clean lines", "", null, "#fff", () => { for (const i of this.s.items) if (i.status === "pending" && !i.flags.length && i.conf >= 80) i.status = "approved"; this.s.notify(); }),
      btn("Approve selected", "", null, "#fff", () => this.mark("approved")), btn("Reject selected", "bad", null, "#fff", () => this.mark("rejected")),
      btn("Reset", "", null, "#fff", () => { for (const i of this.s.items) i.status = "pending"; this.s.notify(); }));
    this.T = table(COLS); this.T.wrap.style.flex = "1";
    this.src = select([]); this.src.addEventListener("change", () => this.renderPreview());
    this.img = h("img.srcimg", { alt: "Scanned page preview" }); this.imgBox = h("div.scroll", { style: { flex: "3", display: "flex", alignItems: "flex-start", justifyContent: "center", color: "#000", minHeight: "200px" } }, h("div.muted", { style: { margin: "auto" } }, "Scanned page preview"));
    this.checks = h("div.list.alt.wrapit", { style: { flex: "2", minHeight: "120px" } });
    const side = h("div.col.ocrSide",
      h("div.row", h("div.flex1", this.src), btn("", "", "zoomout", "#fff", () => this.zoomBy(0.8)), btn("", "", "zoomin", "#fff", () => this.zoomBy(1.25))), this.imgBox, h("div.h2", "Arithmetic checks"), this.checks);
    const split = h("div.ocrSplit", h("div", { style: { flex: "5", minWidth: 0, display: "flex" } }, this.T.wrap), side);
    this.foot = h("div.muted", { style: { marginTop: "6px" } });
    this.el = h("div.tabpane", top, bars, split, this.foot);
    this.T.wrap.style.minHeight = "480px";
  }
  periods() { this.s.periods = [this.p1.value.trim(), this.p2.value.trim()].filter(Boolean); this.s.notify(); }
  mark(st) { for (const i of this.sel) if (this.rows[i]) this.rows[i].status = st; this.s.notify(); }
  zoomBy(f) { this.zoom = Math.max(0.2, Math.min(2, this.zoom * f)); this.renderPreview(); }
  renderPreview() {
    const v = this.src.value; if (!v) return;
    const [id, i] = JSON.parse(v), r = this.s.ocr_results[id]; if (!r) return;
    const pg = r.pages[+i]; this.img.src = pg.url; this.img.style.width = Math.max(200, Math.round(pg.width * this.zoom * 1.24)) + "px";
    this.imgBox.replaceChildren(this.img);
  }
  refresh() {
    const s = this.s, order = { PL: 0, BS: 1 };
    this.rows = [...s.items].sort((a, b) => (a.source < b.source ? -1 : a.source > b.source ? 1 : 0) || a.page - b.page || order[a.stmt] - order[b.stmt] ||
      ((s3.ORDER[a.stmt].indexOf(a.key) + 1 || 99) - (s3.ORDER[b.stmt].indexOf(b.key) + 1 || 99)));
    this.sel = new Set([...this.sel].filter((i) => i < this.rows.length));
    const sc = this.T.wrap.scrollTop, scx = this.T.wrap.scrollLeft;
    this.T.tbody.replaceChildren(...this.rows.map((it, i) => {
      const cb = h("input", { type: "checkbox", checked: it.status === "approved", style: { appearance: "auto", width: "16px", height: "16px" } });
      cb.addEventListener("click", (e) => e.stopPropagation()); cb.addEventListener("change", () => { it.status = cb.checked ? "approved" : "pending"; setTimeout(() => this.s.notify(), 0); });
      const col = { approved: C.green, rejected: C.red, pending: C.amber }[it.status];
      const num = (key) => {
        const td = h("td.r.edit", f2(it[key]));
        td.addEventListener(matchMedia("(pointer: coarse)").matches ? "click" : "dblclick", () => {
          if (td.querySelector("input")) return;
          const inp = h("input.cell", { type: "text", value: it[key] === null ? "" : String(it[key]) }); td.replaceChildren(inp); inp.focus(); inp.select();
          const commit = (ok) => {
            if (!ok) return this.refresh();
            const txt = inp.value.replace(/,/g, "").trim(); let v;
            if (txt === "") v = null; else { v = parseFloat(txt.replace(/[()]/g, "")) * (txt.startsWith("(") ? -1 : 1); if (Number.isNaN(v)) return this.refresh(); }
            it[key] = v; if (!it.flags.includes("edited manually")) it.flags.push("edited manually"); it.conf = 100; this.s.notify();
          };
          inp.addEventListener("keydown", (e) => { if (e.key === "Enter") commit(true); if (e.key === "Escape") commit(false); }); inp.addEventListener("blur", () => commit(true), { once: true });
        });
        return td;
      };
      const tr = h("tr", { class: this.sel.has(i) ? "sel" : "" }, h("td.c", cb), h("td", it.stmt === "PL" ? "P&L" : "B/S"), h("td", it.label), h("td", it.raw_label), num("cur"), num("prior"),
        h("td", { style: { color: it.conf < 60 ? C.red : "" } }, it.conf.toFixed(0)), h("td", { style: { color: it.flags.length ? C.amber : "" } }, it.flags.join("; ")),
        h("td", { style: { color: col } }, it.status[0].toUpperCase() + it.status.slice(1)));
      tr.addEventListener("click", (e) => {
        if (e.shiftKey && this.last !== null) { this.sel = new Set(); for (let k = Math.min(this.last, i); k <= Math.max(this.last, i); k++) this.sel.add(k); }
        else if (e.ctrlKey || e.metaKey) { this.sel.has(i) ? this.sel.delete(i) : this.sel.add(i); this.last = i; } else { this.sel = new Set([i]); this.last = i; }
        [...this.T.tbody.children].forEach((r, k) => r.classList.toggle("sel", this.sel.has(k))); this.showSource(it);
      });
      return tr;
    }));
    this.T.wrap.scrollTop = sc; this.T.wrap.scrollLeft = scx;
    if (document.activeElement !== this.p1) this.p1.value = s.periods[0] || "";
    if (document.activeElement !== this.p2) this.p2.value = s.periods[1] || "";
    this.unit.value = s.unit;
    const cur = this.src.value;
    const opts = [];
    for (const f of s.files) { const r = s.ocr_results[f.id]; if (r) r.pages.forEach((_, i) => opts.push([JSON.stringify([f.id, i]), `${f.name} - page ${i + 1} (${{ PL: "P&L", BS: "Balance Sheet", null: "unrecognised" }[r.stmts[i]]})`])); }
    this.src.replaceChildren(...opts.map(([v, l]) => h("option", { value: v }, l)));
    if (opts.some((o) => o[0] === cur)) this.src.value = cur;
    if (opts.length) this.renderPreview(); else this.imgBox.replaceChildren(h("div.muted", { style: { margin: "auto" } }, "Scanned page preview"));
    const chk = s.ocrChecks();
    this.checks.replaceChildren(...(chk.length ? chk.map(([stmt, per, name, e, r, ok]) => h("div.it.wrapit", { style: { color: ok ? C.green : C.red } },
      `${ok ? "✔" : "✖"}  [${stmt === "PL" ? "P&L" : "B/S"} ${per}] ${name}` + (ok ? "" : `   expected ${f2(e)} / read ${f2(r)}`))) : [h("div.it", "Checks appear once statements are read.")]));
    const c = s.ocrCounts(), bad = chk.filter((x) => !x[5]).length;
    this.foot.textContent = `${c.approved} approved  |  ${c.pending} pending  |  ${c.rejected} rejected   -   ${bad} failed check(s). Double-click a figure to correct it; only approved lines flow into the benchmarking.`;
  }
  showSource(it) {
    for (const f of this.s.files) { const r = this.s.ocr_results[f.id]; if (r && f.name === it.source) { const v = JSON.stringify([f.id, it.page - 1]); if ([...this.src.options].some((o) => o.value === v) && this.src.value !== v) { this.src.value = v; this.renderPreview(); } return; } }
  }
}

class QualReview {
  constructor(state) {
    this.s = state; this.cur = null; this.loading = false;
    this.search = h("input", { type: "text", placeholder: "Search companies…", oninput: () => this.fill() });
    this.filt = select(["All", "Pending", "Accepted", "Rejected"].map((x) => [x, x]), "All"); this.filt.style.width = "150px"; this.filt.addEventListener("change", () => this.fill());
    this.lst = h("div.list"); this.count = h("div.muted");
    const left = h("div.col", { style: { flex: "2", minWidth: 0, gap: "8px" } }, h("div.row", h("div.flex1", this.search), this.filt), this.lst, this.count);
    this.name = h("div.h1", "Select a company"); this.name.style.fontSize = "30px"; this.fin = h("div.muted");
    this.prof = h("textarea", { placeholder: "Paste or type the business description from the annual report / website…", style: { flex: "1", minHeight: "300px" }, oninput: () => this.save() });
    this.note = h("input", { type: "text", placeholder: "e.g. Functionally different - product company with own brand", oninput: () => this.save() });
    const right = card("Qualitative screening - enter the company profile, then accept or reject"); right.style.flex = "3";
    right.append(this.name, this.fin, h("div", "Business profile of this comparable company (products / services, functions, assets, risks)"), this.prof, h("div", "Reason / remarks"), this.note,
      h("div.row", btn("Accept comparable", "good", "check", "#C9FFE9", () => this.decide("accepted")), btn("Reject comparable", "bad", "x", "#FFD3D8", () => this.decide("rejected")), btn("Next pending", "", "arrow", "#fff", () => this.nextPending())));
    right.querySelectorAll(".row .btn").forEach((b) => { b.style.flex = "1"; });
    this.el = h("div.tabpane.qual", left, right);
    this.names = [];
  }
  snapshot(n) {
    const s = this.s, r = s.screen.get(n); if (!r || !r.sums) return "";
    const v = bm.pliValue(s.pli, r.sums), f = (x) => (x === null ? "n/a" : s.pli === "BERRY" ? x.toFixed(2) : `${(x * 100).toFixed(2)}%`);
    const rp = (s.rpt[n] || {})[s.settings.years.length ? s.settings.years[s.settings.years.length - 1] : ""] || null;
    const rpt = rp ? `   |   RPT: receipts ${(rp.rec_pct || 0).toFixed(1)}% / payments ${(rp.exp_pct || 0).toFixed(1)}%` : "";
    return `Avg. operating revenue Rs ${r.avg_orv.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} cr   |   ${s.pli} = ${f(v)}${rpt}`;
  }
  fill() {
    if (this.loading) return;
    const s = this.s, q = this.search.value.toLowerCase(), flt = this.filt.value.toLowerCase();
    const sl = s.shortlist(); const keepScroll = this.lst.scrollTop; this.names = [];
    const items = [];
    for (const n of sl) {
      const d = s.decision(n);
      if (q && !n.toLowerCase().includes(q)) continue;
      if (flt !== "all" && d !== flt.replace("pending", "pending")) continue;
      const mark = { accepted: "✔  ", rejected: "✖  ", pending: "•  " }[d];
      const it = h("div.it", { class: n === this.cur ? "sel" : "", style: { color: { accepted: C.green, rejected: C.red, pending: C.text }[d] } }, mark + n);
      it.addEventListener("click", () => { this.cur = n; if (innerWidth <= 900) setTimeout(() => this.name.scrollIntoView({ behavior: "smooth" }), 0); this.lst.querySelectorAll(".it").forEach((e) => e.classList.remove("sel")); it.classList.add("sel"); this.select(n); });
      items.push(it); this.names.push(n);
    }
    this.lst.replaceChildren(...items); this.lst.scrollTop = keepScroll;
    const c = s.counts(); this.count.textContent = `${c.accepted} accepted  |  ${c.rejected} rejected  |  ${c.pending} pending  |  ${c.passed} shortlisted`;
  }
  select(n) {
    const q = this.s.qual[n] || {}; this.loading = true;
    this.name.textContent = n; this.fin.textContent = this.snapshot(n); this.prof.value = q.profile || ""; this.note.value = q.note || ""; this.loading = false;
  }
  save() { if (this.loading || !this.cur) return; const q = (this.s.qual[this.cur] ||= { profile: "", decision: "pending", note: "" }); q.profile = this.prof.value; q.note = this.note.value; }
  decide(d) {
    if (!this.cur) return;
    if (d === "accepted" && !this.prof.value.trim()) { this.prof.focus(); this.fin.textContent = "⚠ Please enter the company profile before accepting."; return; }
    this.s.setQual(this.cur, { profile: this.prof.value, decision: d, note: this.note.value }); this.nextPending();
  }
  nextPending() {
    const names = this.names; if (!names.length) return;
    const start = names.includes(this.cur) ? names.indexOf(this.cur) + 1 : 0;
    for (const n of [...names.slice(start), ...names.slice(0, start)]) if (this.s.decision(n) === "pending" && n !== this.cur) {
      this.cur = n; this.fill(); this.select(n); const e = [...this.lst.children][names.indexOf(n)]; e && e.scrollIntoView({ block: "nearest" }); return;
    }
  }
}

export class ReviewPage {
  constructor(state) {
    this.s = state; this.el = h("div.page#page-review"); this.el.style.gap = "0";
    this.rev = h("input", { type: "text", value: state.reviewer, placeholder: "Name of the person who reviewed this benchmarking", oninput: () => this.sign() });
    this.date = h("input", { type: "date", value: state.review_date, style: { minWidth: "150px", width: "170px" }, oninput: () => this.sign() });
    const sign = card("Maker-checker sign-off (optional)");
    sign.append(h("div.row", { style: { gap: "14px" } }, h("span", "Reviewed by"), h("div", { style: { flex: 2 } }, this.rev), h("span", "Date of review"), this.date,
      btn("Today", "", null, "#fff", () => { const d = new Date(); this.date.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; this.sign(); })),
      h("div.muted", "Printed at the end of every Excel worksheet and at the end of the PDF. Leave the name blank and nothing is added to the exported files."));
    sign.style.marginBottom = "12px";
    this.ocr = new OcrReview(state); this.qual = new QualReview(state);
    this.tabs = [["  OCR verification  ", this.ocr.el], ["  Qualitative screening  ", this.qual.el]];
    this.bar = h("div.tabbar", this.tabs.map(([t], i) => h("button.tab", { type: "button", onclick: () => this.show(i) }, t.trim())));
    this.el.append(pageHeader("Review", "Approve the OCR-extracted figures and screen comparables on qualitative criteria"), sign, this.bar, this.ocr.el, this.qual.el);
    this.show(0);
  }
  show(i) { [...this.bar.children].forEach((b, k) => b.classList.toggle("sel", k === i)); this.tabs.forEach(([, el], k) => el.classList.toggle("active", k === i)); }
  sign() { this.s.reviewer = this.rev.value.trim(); this.s.review_date = this.date.value; }
  refresh() { this.ocr.refresh(); this.qual.fill(); }
}
