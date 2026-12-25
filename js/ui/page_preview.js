import { excelPreview } from "../core/preview.js";
import { buildPdf } from "../core/export_pdf.js";
import { loadPdfAssets } from "../assets_loader.js";
import { C } from "./theme.js";
import { h, btn, card, pageHeader, table } from "./widgets.js";

let pdfjsP = null;
const pdfjs = () => (pdfjsP ||= import("../../vendor/pdfjs/pdf.min.mjs").then((m) => { m.GlobalWorkerOptions.workerSrc = new URL("../../vendor/pdfjs/pdf.worker.min.mjs", import.meta.url).href; return m; }));

export class PreviewPage {
  constructor(state, appVersion) {
    this.s = state; this.ver = appVersion; this.sig = null; this.pages = []; this.pg = 0; this.zoom = 1; this.sheets = {}; this.curSheet = null; this.building = false;
    this.el = h("div.page.scrolly#page-preview");
    this.status = h("div.muted", { style: { marginBottom: "18px" } });
    const top = h("div.row", { style: { alignItems: "flex-start", marginBottom: "18px" } }, h("div.flex1", pageHeader("Preview", "Exactly what will be exported - review the Excel workbook and the PDF report before saving")),
      btn("Refresh preview", "primary", "reset", "#fff", () => this.rebuild(true)));
    this.lst = h("div.list"); const left = card("Worksheets"); left.classList.add("sidecard"); left.append(this.lst);
    this.sheetTitle = h("div.h2"); this.sheetNote = h("div.muted"); this.T = table([]); this.T.wrap.style.minHeight = "560px";
    const right = card(""); right.style.flex = "1"; right.append(this.sheetTitle, this.sheetNote, this.T.wrap);
    this.excel = h("div.tabpane.active.split", left, right);
    // pdf
    this.prev = btn("‹  Previous", "", null, "#fff", () => this.goto(this.pg - 1)); this.next = btn("Next  ›", "", null, "#fff", () => this.goto(this.pg + 1)); this.lbl = h("span");
    const bar = h("div.row", this.prev, this.lbl, this.next, h("div.flex1"), btn("", "", "zoomout", "#fff", () => this.zoomBy(1 / 1.2)), btn("", "", "zoomin", "#fff", () => this.zoomBy(1.2)));
    this.toc = h("div.list.wrapit", { style: { minHeight: "400px" } });
    const tc = card("Contents"); tc.classList.add("sidecard"); tc.append(this.toc, h("div.muted", "Click a heading to open that page. In the exported PDF the same index is clickable."));
    this.img = h("img", { style: { display: "block", background: "#fff", margin: "0 auto" } }); this.imgBox = h("div.scroll", { style: { flex: 1, minHeight: "600px", padding: "10px", textAlign: "center" } }, h("div.muted", { style: { padding: "30px" } }, "Nothing to preview yet"));
    this.pdf = h("div.tabpane", { style: { gap: "14px", marginTop: "8px" } }, bar, h("div.split", tc, this.imgBox));
    this.tabs = [["Excel workbook (.xlsx)", this.excel], ["PDF report (.pdf)", this.pdf]];
    this.tabbar = h("div.tabbar", this.tabs.map(([t], i) => h("button.tab", { type: "button", onclick: () => this.showTab(i) }, t)));
    this.el.append(top, this.status, this.tabbar, this.excel, this.pdf); this.showTab(0);
    this.el.style.paddingBottom = "36px";
  }
  showTab(i) { [...this.tabbar.children].forEach((b, k) => b.classList.toggle("sel", k === i)); this.tabs.forEach(([, el], k) => el.classList.toggle("active", k === i)); }
  refresh() { if (this.el.classList.contains("active")) this.rebuild(false); }
  async rebuild(force) {
    const s = this.s, sig = s.signature();
    if ((!force && sig === this.sig) || this.building) return;
    const probs = s.exportProblems();
    if (probs.length) {
      this.sig = null; this.lst.replaceChildren(); this.T.thead.replaceChildren(); this.T.tbody.replaceChildren(); this.sheetTitle.textContent = "Nothing to preview yet"; this.sheetNote.textContent = "";
      this.imgBox.replaceChildren(h("div.muted", { style: { padding: "30px" } }, "Nothing to preview yet")); this.lbl.textContent = ""; this.toc.replaceChildren();
      this.status.textContent = "⚠  " + probs.join("   "); this.status.style.color = C.amber; return;
    }
    this.building = true; document.body.style.cursor = "wait"; this.status.textContent = "Building preview…"; this.status.style.color = C.muted;
    await new Promise((r) => setTimeout(r, 30));
    try {
      const rd = s.buildReport();
      this.sheets = excelPreview(rd);
      const cur = this.curSheet; const names = Object.keys(this.sheets);
      this.curSheet = names.includes(cur) ? cur : names[0];
      this.lst.replaceChildren(...names.map((nm) => { const it = h("div.it", { class: nm === this.curSheet ? "sel" : "", title: `${this.sheets[nm][1].length.toLocaleString("en-US")} rows` }, nm); it.addEventListener("click", () => { this.curSheet = nm; [...this.lst.children].forEach((c) => c.classList.toggle("sel", c === it)); this.showSheet(); }); return it; }));
      this.showSheet();
      const assets = await loadPdfAssets();
      const { bytes, toc } = await buildPdf(rd, { ...assets, appVersion: this.ver });
      this.toc.replaceChildren(...toc.map(([lvl, text, pg]) => { const it = h("div.it.wrapit", { style: { display: "flex", justifyContent: "space-between", gap: "10px", paddingLeft: lvl ? "28px" : "12px", fontWeight: lvl ? "400" : "700", cursor: "pointer" } }, h("span", text), h("span.muted", String(pg))); it.addEventListener("click", () => this.goto(pg - 1)); return it; }));
      const lib = await pdfjs(), task = lib.getDocument({ data: bytes.slice() }), pdf = await task.promise;
      this.pages = [];
      for (let i = 1; i <= pdf.numPages; i++) {
        const pg = await pdf.getPage(i), vp = pg.getViewport({ scale: 1.6 }), cv = document.createElement("canvas"); cv.width = vp.width; cv.height = vp.height;
        await pg.render({ canvasContext: cv.getContext("2d"), viewport: vp, background: "white" }).promise; this.pages.push(cv);
      }
      await task.destroy();
      this.pg = Math.min(this.pg, Math.max(this.pages.length - 1, 0)); this.goto(this.pg); this.sig = sig;
      this.status.textContent = `✔  Preview reflects the current data: ${names.length} worksheets · PDF of ${this.pages.length} pages. Excel cells that are formulas show their calculated values here.`; this.status.style.color = C.green;
    } catch (e) { console.error(e); this.status.textContent = `Preview failed: ${e.message || e}`; this.status.style.color = C.red; }
    finally { this.building = false; document.body.style.cursor = ""; }
  }
  showSheet() {
    const [hdr, rows, note] = this.sheets[this.curSheet];
    this.sheetTitle.textContent = this.curSheet; this.sheetNote.textContent = note;
    this.T.thead.replaceChildren(h("tr", hdr.map((t) => h("th", String(t).replace(/\n/g, " ")))));
    const frag = document.createDocumentFragment();
    for (const row of rows) frag.append(h("tr", row.map((v, c) => { const sv = String(v); const td = h("td", sv);
      if ((/^[\d-]/.test(sv)) && c >= 2 && sv.length < 18) td.classList.add("r"); if (sv === "Accepted") td.style.color = "#00FF00"; else if (sv === "Rejected") td.style.color = "#FF0000"; return td; })));
    this.T.tbody.replaceChildren(frag);
  }
  goto(i) {
    if (!this.pages.length) return; this.pg = Math.max(0, Math.min(i, this.pages.length - 1));
    const cv = this.pages[this.pg]; const url = cv.toDataURL("image/png");
    this.img.src = url; this.img.style.width = Math.round(Math.min(cv.width * 0.72, (this.imgBox.clientWidth || 900) - 22) * this.zoom) + "px"; this.imgBox.replaceChildren(this.img);
    this.lbl.textContent = `Page ${this.pg + 1} of ${this.pages.length}`; this.prev.disabled = this.pg === 0; this.next.disabled = this.pg >= this.pages.length - 1;
  }
  zoomBy(f) { this.zoom = Math.max(0.4, Math.min(2.5, this.zoom * f)); this.goto(this.pg); }
}
