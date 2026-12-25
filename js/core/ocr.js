// OCR pipeline: scanned PDF / image -> text lines -> Schedule III line items (for human approval). Port of ocr.py;
// the engine is Tesseract.js (WebAssembly, runs in the browser) and pdf.js renders / reads the PDF pages.
import * as s3 from "./schedule3.js";
import { fnum } from "./util.js";

const MONTHS = Object.fromEntries(["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].map((m, i) => [m, i + 1]));
export const UNIT_FACTORS = { "INR Crore": 1.0, "INR Million": 0.1, "INR Lakhs": 0.01, "INR Thousand": 0.0001, "INR (Rupees)": 1e-7 };

export class OcrLine { constructor(text, conf = 100.0, words = []) { this.text = text; this.conf = conf; this.words = words; } }

// ------------------------------------------------------------------ number handling
const SUBS = { S: "5", "§": "5", $: "5", O: "0", o: "0", l: "1", I: "1", "|": "1", B: "8", Z: "2", z: "2" };
const OKCHARS = /^[\d,.\-()SOoIl|§$BZz–—]+$/;
const VAL = /^\(?-?\d{1,3}(?:,\d{2,3})*(?:\.\d+)?\)?$|^\(?-?\d+(?:\.\d+)?\)?$/;

/** -> [value, fixed_flag, value_like] or null */
export function cleanNumber(tok) {
  const t = tok.trim();
  if (["-", "–", "—", "--"].includes(t)) return [0.0, false, true];
  if (!/\d/.test(t) || !OKCHARS.test(t)) return null;
  let fixed = false;
  let t2 = [...t].map((c) => SUBS[c] ?? c).join("");
  if (t2 !== t) fixed = true;
  const m = /^(\(?-?\d{1,3}(?:,\d{2,3})*),(\d{2})\)?$/.exec(t2);   // 1,089,88 -> 1,089.88
  if (m && !/\./.test(t2)) { t2 = m[1] + "." + m[2] + (t2.endsWith(")") ? ")" : ""); fixed = true; }
  if (!VAL.test(t2)) return null;
  const neg = t2.startsWith("(") || t2.startsWith("-");
  const num = parseFloat(t2.replace(/[(),\-]/g, ""));
  const valueLike = t2.includes(".") || t2.includes(",");
  return [neg ? -num : num, fixed, valueLike];
}
/** -> [label, [values], fixed, nTokens] */
export function extractValues(text) {
  const toks = text.split(/\s+/).filter(Boolean);
  let vals = [], fixedAny = false, i = toks.length;
  while (i > 0) {
    const r = cleanNumber(toks[i - 1]);
    if (r === null || !r[2]) break;
    vals.push(r[0]); fixedAny = fixedAny || r[1]; i--;
  }
  if (!vals.length) {   // whole-number statements: accept up to two integer tokens of 3+ digits
    let j = toks.length;
    while (j > 0 && vals.length < 2) {
      const r = cleanNumber(toks[j - 1]);
      if (r === null || toks[j - 1].replace(/\D/g, "").length < 3) break;
      vals.push(r[0]); fixedAny = fixedAny || r[1]; j--;
    }
    i = j;
  }
  vals.reverse();
  return [toks.slice(0, i).join(" "), vals, fixedAny, toks.length];
}
function cleanLabel(label) {
  let s = label.replace(/\([\d\s+\-–,]+\)/g, " ");
  s = s.replace(/\(\s*[ivx]+\s*\)|\(\s*[a-z¢€]\s*\)/gi, " ");
  s = s.trim().replace(/^\s*(\d{1,2}|[IVX]{1,4}|[A-H])[.)]?\s+(?=[A-Za-z])/, "");
  s = s.trim().replace(/\s+\d{1,2}(\([a-z]\))?\s*$/, "");
  return s.replace(/\s+/g, " ").trim().replace(/^[ .:-]+|[ .:-]+$/g, "").toLowerCase();
}

// ------------------------------------------------------------------ page-level parsing
export function classifyPage(text) {
  const t = text.toLowerCase();
  if (t.includes("balance sheet") && (t.includes("equity and liabilities") || t.includes("assets"))) return "BS";
  if (t.includes("profit and loss") || t.includes("profit & loss") || t.includes("statement of profit")) return "PL";
  return null;
}
export function detectPeriods(text) {
  text = text.split("\n").slice(0, 14).join("\n");
  const found = [];
  const pats = [/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+(\d{4})/gi,
    /\d{1,2}(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s+(\d{4})/gi];
  for (const p of pats) for (const m of text.matchAll(p)) {
    const lab = `${m[1][0].toUpperCase()}${m[1].slice(1, 3).toLowerCase()} ${m[2]}`;
    if (!found.includes(lab)) found.push(lab);
  }
  const key = (l) => { const [mo, yr] = l.split(" "); return parseInt(yr) * 100 + MONTHS[mo.toLowerCase()]; };
  return found.sort((a, b) => key(b) - key(a)).slice(0, 2);
}
export function detectUnit(text) {
  const t = text.toLowerCase();
  if (/lakh|lac\b|lacs/.test(t)) return "INR Lakhs";
  if (/crore|\bcr\b/.test(t)) return "INR Crore";
  if (/million|\bmn\b/.test(t)) return "INR Million";
  if (/thousand|'000|000s/.test(t)) return "INR Thousand";
  return "INR (Rupees)";
}
export function detectEntity(lines) {
  for (const l of lines.slice(0, 6)) if (/limited|ltd|llp|pvt|private/i.test(l.text)) return l.text.replace(/\s*CIN.*$/, "").trim();
  return "";
}
export function parsePage(lines, stmt, source, pageNo) {
  const items = [], seen = new Set();
  let sec = null, ncaSubs = 0, totalsSeen = 0;
  for (const ln of lines) {
    const raw = ln.text.trim();
    if (!raw) continue;
    if (/statement of|balance sheet|year ended|as at|period ended/i.test(raw) && !/\d,\d{3}\.\d{2}/.test(raw)) continue;
    const [labelPart, vals, fixed] = extractValues(raw);
    const label = cleanLabel(labelPart);
    if (!vals.length) {   // section tracking (headings carry no figures)
      for (const [rx, name] of s3.SECTION_HEADINGS) if (rx.test(label)) { sec = name; ncaSubs = 0; }
      continue;
    }
    let key = null;
    if (label === "" || label === "-" || /^[\W\d]*$/.test(label)) {   // un-labelled sub-total
      if (stmt === "BS" && sec === "nca") { key = ncaSubs === 0 ? "fixed_assets_total" : "total_nca"; ncaSubs++; }
      else if (stmt === "BS" && sec in s3.SECTION_SUBTOTAL) key = s3.SECTION_SUBTOTAL[sec];
      else if (stmt === "PL" && sec === "tax") key = "tax_total";
    } else if (stmt === "BS" && label === "total") {
      key = totalsSeen === 0 ? "total_equity_liab" : "total_assets"; totalsSeen++;
    } else {
      key = s3.matchLabel(stmt, label);
      if (key && stmt === "PL" && key === "tax_total") sec = "tax";
    }
    if (!key || seen.has(key)) continue;
    seen.add(key);
    let cur = vals.length ? vals[0] : null, prior = vals.length > 1 ? vals[1] : null;
    const flags = [];
    if (fixed) flags.push("OCR character auto-corrected");
    if (vals.length < 2) flags.push("only one value found");
    if (vals.length > 2) { cur = vals[vals.length - 2]; prior = vals[vals.length - 1]; flags.push("extra numbers on line"); }
    let conf = ln.conf;
    if (ln.words.length && ln.words.length >= vals.length && vals.length) {
      const cs = ln.words.slice(-vals.length).map((w) => w[1]).filter((c) => c >= 0);
      conf = cs.length ? Math.min(...cs) : ln.conf;
    }
    if (conf < 60) flags.push(`low OCR confidence (${conf.toFixed(0)})`);
    items.push({ stmt, key, label: s3.LABELS[stmt][key], raw_label: raw, cur, prior, conf, flags, status: "pending", source, page: pageNo });
  }
  return items;
}

// ------------------------------------------------------------------ engines (browser only)
let _pdfjs = null, _worker = null;
async function pdfjs() {
  if (!_pdfjs) {
    _pdfjs = await import(new URL("../../vendor/pdfjs/pdf.min.mjs", import.meta.url).href);
    _pdfjs.GlobalWorkerOptions.workerSrc = new URL("../../vendor/pdfjs/pdf.worker.min.mjs", import.meta.url).href;
  }
  return _pdfjs;
}
export async function getOcrWorker(progress) {
  if (_worker) return _worker;
  const base = new URL("../../vendor/tesseract/", import.meta.url).href;
  _worker = await globalThis.Tesseract.createWorker("eng", 1, {
    workerPath: base + "worker.min.js", corePath: base, langPath: base + "lang", gzip: true, cacheMethod: "none", workerBlobURL: false,
    logger: (m) => { if (progress && m.status === "recognizing text") progress(`   recognising… ${Math.round(m.progress * 100)}%`, m.progress); },
  });
  await _worker.setParameters({ tessedit_pageseg_mode: "6", ...(globalThis.__BV_OCR_PARAMS || {}) });
  return _worker;
}
export function ocrEngineStatus() { return typeof globalThis.Tesseract !== "undefined"; }

function newCanvas(w, h) { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; }

/** -> {pages: [canvas...] (full-resolution), layers: [text|null...]} */
async function renderPages(file, dpi, say) {
  const name = file.name, ext = name.slice(name.lastIndexOf(".")).toLowerCase();
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (ext === ".pdf") {
    const lib = await pdfjs();
    const task = lib.getDocument({ data: bytes.slice(), isEvalSupported: false }); const pdf = await task.promise;
    const pages = [], layers = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      say(`${name}: rendering page ${i}/${pdf.numPages} …`);
      const pg = await pdf.getPage(i);
      const vp = pg.getViewport({ scale: dpi / 72 });
      const cv = newCanvas(Math.ceil(vp.width), Math.ceil(vp.height));
      const k = globalThis.__BV_DOWN || 1;
      if (k > 1) {
        const vp2 = pg.getViewport({ scale: dpi / 72 / k }), small = newCanvas(Math.ceil(vp2.width), Math.ceil(vp2.height));
        await pg.render({ canvasContext: small.getContext("2d"), viewport: vp2, background: "white" }).promise;
        const g = cv.getContext("2d"); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high"; g.drawImage(small, 0, 0, cv.width, cv.height);
      } else await pg.render({ canvasContext: cv.getContext("2d"), viewport: vp, background: "white" }).promise;
      pages.push(cv);
      const tc = await pg.getTextContent();
      const rows = [];
      for (const it of tc.items) {
        if (!it.str || !it.str.trim()) continue;
        const y = it.transform[5], x = it.transform[4];
        let row = rows.find((r) => Math.abs(r.y - y) < 3);
        if (!row) rows.push((row = { y, items: [] }));
        row.items.push([x, it.str]);
      }
      rows.sort((a, b) => b.y - a.y);
      const text = rows.map((r) => r.items.sort((a, b) => a[0] - b[0]).map((x) => x[1]).join(" ")).join("\n");
      layers.push(text.trim().length > 200 ? text : null);
    }
    await task.destroy();
    return { pages, layers };
  }
  if (ext === ".tif" || ext === ".tiff") {
    const UTIF = globalThis.UTIF;
    const ifds = UTIF.decode(bytes.buffer);
    const pages = [];
    for (const ifd of ifds) {
      UTIF.decodeImage(bytes.buffer, ifd);
      const rgba = new Uint8ClampedArray(UTIF.toRGBA8(ifd));
      const cv = newCanvas(ifd.width, ifd.height);
      cv.getContext("2d").putImageData(new ImageData(rgba, ifd.width, ifd.height), 0, 0);
      pages.push(cv);
    }
    return { pages, layers: pages.map(() => null) };
  }
  const bmp = await createImageBitmap(new Blob([bytes]));
  const cv = newCanvas(bmp.width, bmp.height);
  const cx = cv.getContext("2d"); cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(bmp, 0, 0);
  return { pages: [cv], layers: [null] };
}

/** Run Tesseract on a canvas -> OcrLine[] sorted top-to-bottom (same grouping as pytesseract image_to_data). */
export async function ocrImage(canvas, progress) {
  const w = await getOcrWorker(progress);
  // greyscale like img.convert("L")
  const g = newCanvas(canvas.width, canvas.height), cx = g.getContext("2d");
  if (globalThis.__BV_NOGRAY) cx.drawImage(canvas, 0, 0); else { cx.filter = "grayscale(1)"; cx.drawImage(canvas, 0, 0); }
  const { data } = await w.recognize(g, {}, { blocks: true });
  const out = [];
  for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) {
    const ws = (l.words || []).filter((x) => String(x.text).trim());
    if (!ws.length) continue;
    ws.sort((a, b) => a.bbox.x0 - b.bbox.x0);
    const top = ws.reduce((a, x) => a + x.bbox.y0, 0) / ws.length;
    const confs = ws.map((x) => x.confidence).filter((c) => c >= 0);
    out.push([top, new OcrLine(ws.map((x) => x.text).join(" "), confs.length ? Math.min(...confs) : 0.0, ws.map((x) => [x.text, x.confidence]))]);
  }
  out.sort((a, b) => a[0] - b[0]);
  return out.map((x) => x[1]);
}

function previewUrl(cv, maxW = 1100) {
  const s = Math.min(1, maxW / cv.width), c = newCanvas(Math.round(cv.width * s), Math.round(cv.height * s));
  c.getContext("2d").drawImage(cv, 0, 0, c.width, c.height);
  return new Promise((res) => c.toBlob((b) => res({ url: URL.createObjectURL(b), width: c.width, height: c.height }), "image/png"));
}

/** file: a File. progress(msg). Returns OcrResult. */
export async function processFile(file, dpi = 300, progress = null) {
  const say = progress || (() => {});
  const name = file.name;
  say(`Rendering ${name} …`);
  const { pages, layers } = await renderPages(file, dpi, say);
  const allItems = [], stmts = [], msgs = [], raw = [], previews = [];
  let periods = [], unit = "", entity = "";
  for (let pi = 0; pi < pages.length; pi++) {
    say(`${name}: reading page ${pi + 1}/${pages.length} …`);
    let lines;
    if (layers[pi]) {
      lines = layers[pi].split("\n").filter((t) => t.trim()).map((t) => new OcrLine(t, 100.0));
      msgs.push(`Page ${pi + 1}: text layer used (no OCR needed).`);
    } else {
      lines = await ocrImage(pages[pi], (m) => say(`${name}: page ${pi + 1}/${pages.length}${m}`));
    }
    previews.push(await previewUrl(pages[pi]));
    pages[pi].width = pages[pi].height = 0;     // release the big bitmap
    const text = lines.map((l) => l.text).join("\n");
    raw.push(text);
    const stmt = classifyPage(text);
    stmts.push(stmt);
    if (stmt === null) { msgs.push(`Page ${pi + 1}: not recognised as a Balance Sheet or Profit & Loss – skipped.`); continue; }
    const pr = detectPeriods(text);
    if (pr.length && !periods.length) periods = pr;
    if (!unit) unit = detectUnit(text);
    entity = entity || detectEntity(lines);
    const found = parsePage(lines, stmt, name, pi + 1);
    msgs.push(`Page ${pi + 1}: ${stmt === "BS" ? "Balance Sheet" : "Profit & Loss"} – ${found.length} line items read.`);
    allItems.push(...found);
  }
  return { path: name, pages: previews, stmts, items: allItems, periods, unit: unit || "INR Lakhs", entity, raw_text: raw.join("\n\n"), messages: msgs };
}
