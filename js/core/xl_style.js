// Shared Excel styling helpers (port of xl_style.py) + a few openpyxl-like helpers on top of ExcelJS.
import { L } from "./util.js";
export { L };

export const NAVY = "0B1F3A", BLUE = "1E90FF", YELLOW = "FFC107", LIGHT = "EAF3FF", GREY = "F4F6F9";
export const argb = (hex) => ({ argb: "FF" + hex });
const font = (o) => Object.freeze({ name: "Garamond", ...o });
export const F_TITLE = font({ size: 16, bold: true, color: argb(NAVY) });
export const F_HDR = font({ size: 11, bold: true, color: argb("FFFFFF") });
export const F_IN = font({ size: 11, color: argb("0000FF") });          // hard-coded inputs
export const F_FX = font({ size: 11, color: argb("000000") });          // formulas
export const F_B = font({ size: 11, bold: true });
export const F_NOTE = font({ size: 10, italic: true, color: argb("666666") });
export const F_LINK = font({ size: 11, color: argb("0563C1"), underline: "single" });
const fill = (hex) => Object.freeze({ type: "pattern", pattern: "solid", fgColor: argb(hex) });
export const FILL_H = fill(NAVY);
export const FILL_A = fill(BLUE);
export const FILL_L = fill(LIGHT);
export const FILL_Y = fill("FFF3C4");
export const FILL_G = fill(GREY);
const THIN = { style: "thin", color: argb("C9D3E0") };
export const BOX = Object.freeze({ left: THIN, right: THIN, top: THIN, bottom: THIN });
export const NUM = '#,##0.00;[Red](#,##0.00);"-"', PCT = "0.00%", RATIO = "0.000";
export const OKF = fill("D8F3DC"), BADF = fill("FADBD8");
export const AL_HDR = Object.freeze({ horizontal: "center", vertical: "middle", wrapText: true });
export const AL_CENTER = Object.freeze({ horizontal: "center" });
export const AL_LEFT = Object.freeze({ horizontal: "left" });
export const AL_RIGHT = Object.freeze({ horizontal: "right" });
export const AL_WRAP_TOP = Object.freeze({ vertical: "top", wrapText: true });

/** Set a cell value like openpyxl: "=..." strings become formulas, null/undefined/"" leave the cell empty. */
export function setValue(cell, v) {
  if (v === null || v === undefined || v === "") return cell;
  if (typeof v === "string" && v.startsWith("=")) cell.value = { formula: v.slice(1) };
  else cell.value = v;
  return cell;
}
/** ws.cell(row=r, column=c, value=v) */
export function cell(ws, r, c, v) {
  const x = ws.getCell(r, c);
  return setValue(x, v);
}
/** Apply any of {font, fill, border, numFmt, alignment} to a cell. */
export function sty(c, o) {
  if (o.font) c.font = o.font;
  if (o.fill) c.fill = o.fill;
  if (o.border) c.border = o.border;
  if (o.numFmt) c.numFmt = o.numFmt;
  if (o.alignment) c.alignment = o.alignment;
  return c;
}
export function setView(ws, patch) {
  ws.views = [Object.assign({}, (ws.views && ws.views[0]) || {}, patch)];
}
/** ws.freeze_panes = "C5" style (column letters + row) */
export function freeze(ws, ref) {
  const m = /^([A-Z]+)(\d+)$/.exec(ref);
  let col = 0;
  for (const ch of m[1]) col = col * 26 + (ch.charCodeAt(0) - 64);
  setView(ws, { state: "frozen", xSplit: col - 1, ySplit: parseInt(m[2], 10) - 1, topLeftCell: ref, activeCell: ref });
}

export function _hdr(ws, row, c1, labels, fillObj = FILL_H, height = 30) {
  labels.forEach((t, i) => {
    const c = cell(ws, row, c1 + i, t);
    c.font = F_HDR; c.fill = fillObj; c.border = BOX; c.alignment = AL_HDR;
  });
  ws.getRow(row).height = height;
}
export function _title(ws, text, sub = null) {
  const a = cell(ws, 1, 1, text);
  a.font = F_TITLE;
  if (sub) { const b = cell(ws, 2, 1, sub); b.font = F_NOTE; }
  setView(ws, { showGridLines: false });
}
export function _widths(ws, widths) {
  widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
}
