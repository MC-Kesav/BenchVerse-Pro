// Persistent user settings (port of config.py). Browser version: localStorage + IndexedDB (for the chosen export folder handle).
const KEY = "benchverse.config.v1";
export const DEFAULT_EXPORT_LABEL = "Downloads (your browser's download folder)";

export class AppConfig {
  constructor() {
    this.ask_each_time = false;
    this.ocr_dpi = 200;
    this.export_dir_name = "";      // display name of the chosen export folder ("" = browser Downloads)
    this.dirHandle = null;          // FileSystemDirectoryHandle (kept in IndexedDB, not in localStorage)
  }
  static load() {
    const c = new AppConfig();
    try { const d = JSON.parse(localStorage.getItem(KEY) || "{}"); for (const k of ["ask_each_time", "ocr_dpi", "export_dir_name"]) if (k in d) c[k] = d[k]; } catch { /* ignore */ }
    return c;
  }
  save() {
    try { localStorage.setItem(KEY, JSON.stringify({ ask_each_time: this.ask_each_time, ocr_dpi: this.ocr_dpi, export_dir_name: this.export_dir_name })); } catch { /* ignore */ }
  }
  get export_dir() { return this.dirHandle ? this.dirHandle.name : DEFAULT_EXPORT_LABEL; }
  async resetExportDir() { this.dirHandle = null; this.export_dir_name = ""; await idbSet("dir", null); this.save(); }
  async setDir(h) { this.dirHandle = h; this.export_dir_name = h ? h.name : ""; await idbSet("dir", h); this.save(); }
  async restoreDir() {
    try { const h = await idbGet("dir"); if (h) { this.dirHandle = h; this.export_dir_name = h.name; } } catch { /* ignore */ }
  }
}
function idb() {
  return new Promise((res, rej) => { const r = indexedDB.open("benchverse", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}
async function idbSet(k, v) { try { const d = await idb(); await new Promise((res, rej) => { const t = d.transaction("kv", "readwrite"); t.objectStore("kv").put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); }); } catch { /* ignore */ } }
async function idbGet(k) { const d = await idb(); return new Promise((res, rej) => { const t = d.transaction("kv").objectStore("kv").get(k); t.onsuccess = () => res(t.result); t.onerror = () => rej(t.error); }); }
