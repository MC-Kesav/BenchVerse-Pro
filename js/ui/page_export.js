import { buildWorkbook } from "../core/export_xlsx.js";
import { buildPdf } from "../core/export_pdf.js";
import { loadPdfAssets } from "../assets_loader.js";
import { DEFAULT_EXPORT_LABEL } from "../config.js";
import { C } from "./theme.js";
import { h, btn, card, pageHeader, check, ask } from "./widgets.js";

const MIME = { xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", pdf: "application/pdf" };

export class ExportPage {
  constructor(state, appVersion) {
    this.s = state; this.ver = appVersion; this.autoName = true; this.files = [];
    this.el = h("div.page#page-export"); this.el.style.gap = "18px";
    this.xXlsx = check("Excel workbook (.xlsx) - formula-enabled: range, PLIs, adjustment recalculate", true);
    this.xPdf = check("PDF report (.pdf) - conclusion, comparable set, screening summary", true);
    this.base = h("input", { type: "text", oninput: () => { this.autoName = false; } });
    const c = card("Formats"); c.append(this.xXlsx, this.xPdf, h("div", "File name"), this.base);
    this.loc = h("input", { type: "text", readOnly: true });
    this.ask = check("Ask me for a location every time I export", state.cfg.ask_each_time, (v) => { state.cfg.ask_each_time = v; state.cfg.save(); });
    this.dflt = h("div.muted");
    const c2 = card("Save location"); c2.append(this.loc, h("div.row", btn("Customise…", "", "folder", "#fff", () => this.choose()), btn("Reset to default", "", "reset", "#fff", () => this.reset()), btn("Open folder", "", "arrow", "#fff", () => this.openFolder())), this.ask, this.dflt);
    this.btn = btn("Export now", "accent", "export", "#fff", () => this.doExport()); this.btn.classList.add("tall");
    this.prog = h("div.muted", { style: { minHeight: "20px" } });
    const left = h("div.col", { style: { flex: 3, gap: "18px", minWidth: 0 } }, c, c2, this.btn, this.prog);
    this.ready = h("div.list", { style: { minHeight: "170px" } }); this.out = h("div.list", { style: { minHeight: "170px" } });
    const right = card("Readiness check"); right.style.flex = "2"; right.append(this.ready, h("div", "Exported files"), this.out, h("div.muted", "Double-click an exported file to open it."));
    this.el.append(pageHeader("Export", "Generate the benchmarking workbook (live Excel formulas, full search trail) and the PDF report - check them first on the Preview tab"),
      h("div.row.grow", { style: { alignItems: "stretch", gap: "24px" } }, left, right));
    this.refresh();
  }
  async choose() {
    if (!window.showDirectoryPicker) { await ask({ heading: "Your browser cannot pick a folder", body: "Files are saved to your browser's Downloads folder. Use Chrome or Edge to choose a different export folder, or change the download location in your browser settings.", yes: "OK", info: true, icon: "x" }); return; }
    try { const d = await window.showDirectoryPicker({ mode: "readwrite", id: "benchverse-export" }); await this.s.cfg.setDir(d); this.refresh(); } catch { /* cancelled */ }
  }
  async reset() { await this.s.cfg.resetExportDir(); this.refresh(); }
  async openFolder() {
    await ask({ heading: "Browsers cannot open folders", body: `Your exports are saved to: ${this.s.cfg.export_dir}. Open that folder in File Explorer.`, yes: "OK", info: true });
  }
  problems() { return this.s.exportProblems(); }
  refresh() {
    const s = this.s, cfg = s.cfg;
    this.loc.value = cfg.export_dir; this.dflt.textContent = `Default: ${DEFAULT_EXPORT_LABEL}`; this.ask.input.checked = cfg.ask_each_time;
    if (!this.base.value || this.autoName) {
      const nm = (s.tested_name || "Tested_Party").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
      const d = new Date(); this.base.value = `BenchVerse_${nm}_${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`; this.autoName = true;
    }
    const c = s.counts(), oc = s.ocrCounts();
    const rows = [[s.items.length > 0 && oc.approved > 0, `Tested party figures approved (${oc.approved} lines)`], [oc.pending === 0, `No OCR lines pending (${oc.pending} pending)`], [c.accepted > 0, `Accepted comparables: ${c.accepted}`],
      [c.accepted >= 6 || c.accepted === 0, c.accepted >= 6 ? "At least 6 comparables for the Indian percentile range" : (c.accepted ? "Fewer than 6 comparables: arithmetic mean will be used" : "Accept comparables on the Review tab")]];
    this.ready.replaceChildren(...rows.map(([ok, t]) => h("div.it", { style: { color: ok ? C.green : C.amber } }, (ok ? "✔  " : "✖  ") + t)));
    this.out.replaceChildren(...this.files.map((f) => { const it = h("div.it", { title: "Double-click to open" }, `${f.name}  (${Math.round(f.blob.size / 1024).toLocaleString("en-US")} KB)`); it.addEventListener(matchMedia("(pointer: coarse)").matches ? "click" : "dblclick", () => this.open(f)); return it; }));
  }
  open(f) { const url = URL.createObjectURL(f.blob); if (f.name.endsWith(".pdf")) window.open(url, "_blank"); else this.download(f.name, f.blob); setTimeout(() => URL.revokeObjectURL(url), 60000); }
  download(name, blob) { const a = h("a", { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000); }
  async save(name, blob, dir) {
    if (dir) { const fh = await dir.getFileHandle(name, { create: true }); const w = await fh.createWritable(); await w.write(blob); await w.close(); return dir.name; }
    this.download(name, blob); return DEFAULT_EXPORT_LABEL;
  }
  async doExport() {
    const s = this.s, probs = this.problems();
    if (probs.length) { await ask({ title: "Not ready to export", heading: "A few things need attention before exporting", body: "Complete the following and try again:", bullets: probs, yes: "Got it", icon: "x", info: true }); return; }
    const pend = s.ocrCounts().pending;
    if (pend && !(await ask({ title: "Pending OCR lines", heading: `${pend} scanned line(s) have not been approved`, body: "Lines that are still pending are left out of the tested-party figures. You can approve them on the Review tab first.",
      bullets: ["Continue: export now without the pending lines", "Cancel: go back and review them"], yes: "Export anyway", no: "Go back" }))) return;
    if (!(this.xXlsx.input.checked || this.xPdf.input.checked)) { await ask({ title: "Choose a format", heading: "No export format selected", body: "Tick at least one of the options below.", bullets: ["Excel workbook (.xlsx) with live formulas", "PDF report (.pdf) with contents page"], yes: "OK", info: true }); return; }
    let dir = s.cfg.dirHandle;
    try {
      if (dir) { const p = (await dir.queryPermission({ mode: "readwrite" })) === "granted" || (await dir.requestPermission({ mode: "readwrite" })) === "granted"; if (!p) dir = null; }
      if (s.cfg.ask_each_time && window.showDirectoryPicker) dir = await window.showDirectoryPicker({ mode: "readwrite", id: "benchverse-export" });
    } catch { return; }   // picker cancelled
    const name = (this.base.value.trim() || "BenchVerse_report").replace(/[\\/:*?"<>|]+/g, "_");
    this.btn.disabled = true; document.body.style.cursor = "wait";
    try {
      await new Promise((r) => setTimeout(r, 30));
      const rd = s.buildReport(), made = []; let where = "";
      if (this.xXlsx.input.checked) { this.prog.textContent = "Building Excel workbook…"; await new Promise((r) => setTimeout(r, 20)); const buf = await buildWorkbook(rd, this.ver, (m) => { this.prog.textContent = m; });
        const blob = new Blob([buf], { type: MIME.xlsx }); where = await this.save(`${name}.xlsx`, blob, dir); made.push({ name: `${name}.xlsx`, blob }); }
      if (this.xPdf.input.checked) { this.prog.textContent = "Building PDF report…"; await new Promise((r) => setTimeout(r, 20)); const assets = await loadPdfAssets(); const { bytes } = await buildPdf(rd, { ...assets, appVersion: this.ver });
        const blob = new Blob([bytes], { type: MIME.pdf }); where = await this.save(`${name}.pdf`, blob, dir); made.push({ name: `${name}.pdf`, blob }); }
      this.prog.textContent = "";
      for (const m of made) { this.files.unshift(m); s.log(`Exported ${m.name}`); }
      s.notify(); this.refresh();
      await ask({ title: "Export complete", heading: `${made.length} file(s) saved`, body: `Location: ${where}`, bullets: made.map((m) => `${m.name}  (${Math.round(m.blob.size / 1024).toLocaleString("en-US")} KB)`), yes: "Close", info: true });
    } catch (e) {
      console.error(e); this.prog.textContent = "";
      await ask({ title: "Export failed", heading: "Something went wrong while creating the files", body: String(e.message || e), yes: "OK", danger: true, info: true });
    } finally { this.btn.disabled = false; document.body.style.cursor = ""; }
  }
}
