// 'Base Data' sheet: every loaded company with its CMIE financials for the selected years (port of export_base.py).
import { L, F_TITLE, F_NOTE, F_HDR, F_IN, F_FX, FILL_H, FILL_A, BOX, NUM, AL_CENTER, cell, _hdr, _widths, setView, freeze } from "./xl_style.js";

export const SHEET = "Base Data";
export const FIRST = 6;
// [key, header, kind]  kind: raw = CMIE value (blue input), rpt = RPT %, fx = formula
export const COLS = [["op_income", "Operating revenue\n(non-financial income)", "raw"], ["total_income", "Total income", "raw"],
  ["fin_income", "Financial-services income", "raw"], ["raw_mat", "Raw materials", "raw"],
  ["purch_fg", "Purchase of finished goods", "raw"], ["chg_stock", "Change in stock", "raw"],
  ["emp_cost", "Employee cost", "raw"], ["fin_exp", "Financial-services expenses", "raw"],
  ["tax", "Provision for tax", "raw"], ["total_exp", "Total expenses", "raw"],
  ["net_worth", "Net worth", "raw"], ["total_assets", "Total assets", "raw"],
  ["rec_pct", "RPT receipts %", "rpt"], ["exp_pct", "RPT payments %", "rpt"],
  ["valid", "Data valid\n(1 = yes)", "fx"], ["oc", "Operating cost", "fx"],
  ["op", "Operating profit", "fx"], ["cogs", "Cost of goods sold", "fx"]];
export const KEYS = COLS.map((c) => c[0]);

/** Returns {row:{name:row}, col(yi,key), ref(name,yi,key), last, name_ref(name)} */
export function writeBase(wb, rd, ws) {
  ws = ws || wb.addWorksheet(SHEET);
  const Y = rd.years, ny = Y.length, w = COLS.length;
  cell(ws, 1, 1, "Base Data - all companies, CMIE standalone financials (Rs crore)").font = F_TITLE;
  cell(ws, 2, 1, "Blue = data loaded from the CMIE files. Black = formula (operating cost = total expenses - tax provision - financial-services " +
    "expenses). Every other worksheet in this workbook links to this sheet.").font = F_NOTE;
  setView(ws, { showGridLines: false });
  _hdr(ws, 5, 1, ["S.No", "Company"], FILL_H, 48);
  ws.mergeCells(4, 1, 4, 2);
  const col = (yi, key) => L(3 + yi * w + KEYS.indexOf(key));

  Y.forEach((y, yi) => {
    const c0 = 3 + yi * w;
    ws.mergeCells(4, c0, 4, c0 + w - 1);
    const c = cell(ws, 4, c0, y);
    c.font = F_HDR; c.alignment = AL_CENTER;
    const f = yi % 2 === 0 ? FILL_A : FILL_H;
    for (let k = 0; k < w; k++) ws.getCell(4, c0 + k).fill = f;
    _hdr(ws, 5, c0, COLS.map((x) => x[1]), f, 48);
  });
  const rows = {};
  rd.base.forEach((e, i) => {
    const r = FIRST + i;
    rows[e.name] = r;
    const a = cell(ws, r, 1, i + 1); a.border = BOX;
    const b = cell(ws, r, 2, e.name); b.border = BOX;
    Y.forEach((y, yi) => {
      const m = (e.years && e.years[y]) || {};
      const rp = (e.rpt && e.rpt[y]) || {};
      const cl = {};
      for (const k of KEYS) cl[k] = col(yi, k);
      COLS.forEach(([key, , kind], k) => {
        const c = ws.getCell(r, 3 + yi * w + k);
        c.border = BOX;
        if (kind === "raw") { cell(ws, r, 3 + yi * w + k, m[key]); c.font = F_IN; c.numFmt = NUM; }
        else if (kind === "rpt") { cell(ws, r, 3 + yi * w + k, rp[key]); c.font = F_IN; c.numFmt = NUM; }
        else {
          c.font = F_FX; c.numFmt = NUM;
          if (key === "valid") {
            c.value = { formula: `IF(AND(ISNUMBER(${cl.op_income}${r}),ISNUMBER(${cl.total_exp}${r})),1,0)` };
            c.numFmt = "0";
          } else if (key === "oc") {
            c.value = { formula: `IF(${cl.valid}${r}=1,${cl.total_exp}${r}-N(${cl.tax}${r})-N(${cl.fin_exp}${r}),"")` };
          } else if (key === "op") {
            c.value = { formula: `IF(${cl.valid}${r}=1,${cl.op_income}${r}-${cl.oc}${r},"")` };
          } else if (key === "cogs") {
            c.value = { formula: `IF(${cl.valid}${r}=1,N(${cl.raw_mat}${r})+N(${cl.purch_fg}${r})-N(${cl.chg_stock}${r}),"")` };
          }
        }
      });
    });
  });
  const last = FIRST + Math.max(rd.base.length, 1) - 1;
  _widths(ws, [7, 46, ...Array(w * ny).fill(15)]);
  freeze(ws, `C${FIRST}`);
  ws.autoFilter = `A5:${L(2 + w * ny)}${last}`;
  const ref = (name, yi, key) => `'${SHEET}'!${col(yi, key)}${rows[name]}`;
  return { row: rows, col, ref, last, name_ref: (n) => `'${SHEET}'!$B$${rows[n]}` };
}
