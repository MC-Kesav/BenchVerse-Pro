import { KIND_LABEL } from "../state.js";
import { C, iconSvg } from "./theme.js";
import { h, btn, card, pageHeader, ask, table, setTip } from "./widgets.js";

export class UploadPage {
  constructor(state) {
    this.s = state; this.selected = new Set(); this.last = null;
    this.el = h("div.page#page-upload");
    this.input = h("input", { type: "file", multiple: true, accept: ".csv,.pdf,.png,.jpg,.jpeg,.tif,.tiff", style: { display: "none" }, onchange: () => { const f = [...this.input.files]; this.input.value = ""; if (f.length) this.add(f); } });
    this.drop = h("div.drop", h("span", { html: iconSvg("upload", C.yellow, 38) }), h("div", h("b", matchMedia("(pointer: coarse)").matches ? "Tap to choose files" : "Drag & drop files here")),
      h("div.muted", "CMIE P&L CSV  |  Related-party CSV  |  Scanned Balance Sheet / P&L (PDF, PNG, JPG)"));
    const hov = (on) => this.drop.classList.toggle("hover", on);
    this.drop.addEventListener("dragenter", (e) => { e.preventDefault(); hov(true); });
    this.drop.addEventListener("dragover", (e) => { e.preventDefault(); hov(true); });
    this.drop.addEventListener("dragleave", () => hov(false));
    this.drop.addEventListener("drop", (e) => { e.preventDefault(); hov(false); const f = [...e.dataTransfer.files]; if (f.length) this.add(f); });
    this.drop.addEventListener("click", () => this.input.click());
    this.bDel = btn("Remove selected", "bad", "trash", "#FFD3D8", () => this.removeSelected());
    this.bar = h("div.row", btn("Add files…", "primary", "plus", "#fff", () => this.input.click()), this.bDel, btn("Clear all", "", "x", "#fff", () => this.clearAll()));
    this.T = table(["File", "Type (auto-detected)", "Details", "Size"]);
    this.msg = h("div.muted", { style: { minHeight: "20px" } });
    const left = h("div.col.flex1", { style: { gap: "12px", minHeight: 0, flex: "3" } }, this.drop, this.bar, this.T.wrap, this.msg);
    this.name = h("input", { type: "text", placeholder: "Auto-filled from the OCR'd statements", oninput: () => { this.s.tested_name = this.name.value; } });
    this.desc = h("textarea", { placeholder: "e.g. Contract manufacturer of injection-moulded plastic automotive components; low-risk, captive supplier to group companies…", style: { flex: "1" }, oninput: () => { this.s.tested_desc = this.desc.value; } });
    const right = card("Tested party"); right.style.flex = "2";
    right.append(h("div", "Entity name"), this.name, h("div", "Functional profile (used as reference during qualitative screening)"), this.desc,
      h("div.muted", "Tip: upload the Balance Sheet and Profit & Loss as separate files or as one multi-page PDF - pages are classified automatically."));
    this.el.append(this.input, pageHeader("Upload", "Add the comparable-company data (CSV) and the tested party's scanned financial statements"),
      h("div.row.grow", { style: { alignItems: "stretch", gap: "24px", marginTop: "8px" } }, left, right));
    this.el.style.gap = "18px";
  }
  async add(files) {
    document.body.style.cursor = "wait";
    this.msg.textContent = "Reading files…"; this.msg.style.color = C.muted;
    await new Promise((r) => setTimeout(r, 30));
    try {
      const [n, errs] = await this.s.addFiles(files);
      this.msg.textContent = `Added ${n} file(s).` + (errs.length ? "  Skipped: " + errs.join(" | ") : "");
      this.msg.style.color = errs.length ? C.amber : C.green;
    } finally { document.body.style.cursor = ""; }
  }
  removeSelected() {
    const ids = [...this.selected]; for (const id of ids) this.s.removeFile(id);
    this.selected.clear(); if (ids.length) this.msg.textContent = `Removed ${ids.length} file(s).`;
  }
  async clearAll() {
    const n = this.s.files.length; if (!n) return;
    const names = this.s.files.slice(0, 6).map((f) => f.name).concat(n > 6 ? [`…and ${n - 6} more`] : []);
    if (await ask({ title: "Clear all files", heading: `Remove all ${n} uploaded file(s)?`, body: "Your original files stay untouched on your computer; they are only removed from this study.", bullets: names, yes: "Remove all", no: "Keep files", danger: true }))
      for (const f of [...this.s.files]) this.s.removeFile(f.id);
  }
  refresh() {
    const col = { pl: C.blue, rpt: C.yellow, pdf: C.green };
    this.T.tbody.replaceChildren(...this.s.files.map((f, i) => {
      const tr = h("tr", { class: this.selected.has(f.id) ? "sel" : "" },
        h("td", { title: f.name }, f.name), h("td", { style: { color: col[f.kind] } }, KIND_LABEL[f.kind]), h("td", f.info),
        h("td.r", f.size_kb > 1024 ? `${(f.size_kb / 1024).toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB` : `${Math.round(f.size_kb).toLocaleString("en-US")} KB`));
      tr.addEventListener("click", (e) => {
        if (e.shiftKey && this.last !== null) { const a = Math.min(this.last, i), b = Math.max(this.last, i); this.selected.clear(); for (let k = a; k <= b; k++) this.selected.add(this.s.files[k].id); }
        else if (e.ctrlKey || e.metaKey || matchMedia("(pointer: coarse)").matches) { this.selected.has(f.id) ? this.selected.delete(f.id) : this.selected.add(f.id); this.last = i; }
        else { this.selected = new Set([f.id]); this.last = i; }
        this.refresh();
      });
      return tr;
    }));
    this.bDel.disabled = false;
    if (document.activeElement !== this.name && this.name.value !== this.s.tested_name) this.name.value = this.s.tested_name;
  }
}
