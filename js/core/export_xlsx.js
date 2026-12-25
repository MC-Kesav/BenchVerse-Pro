// Formula-driven Excel workbook for the transfer-pricing benchmarking study (port of export_xlsx.py, built with ExcelJS).
import { fg, nowStamp, fmtIsoDate } from "./util.js";
import { PLIS, MATRIX_METHODS, MARGIN_PLIS, NW_BASIS, LOSS_MODES, RPT_BASIS, RPT_AGG, rangeLabel, specFor } from "./model.js";
import * as s3 from "./schedule3.js";
import { writeTrail, SHORT } from "./export_trail.js";
import { writeBase } from "./export_base.js";
import {
  L, BLUE, NAVY, F_TITLE, F_HDR, F_IN, F_FX, F_B, F_NOTE, FILL_H, FILL_A, FILL_L, FILL_Y, BOX, NUM, PCT, RATIO,
  AL_CENTER, AL_LEFT, AL_WRAP_TOP, OKF, BADF, cell, _hdr, _title, _widths, freeze,
} from "./xl_style.js";

/** Excel formulas (lower, upper) for an arm's length range over the comparable PLI column `rng`. */
export function rangeFormulas(method, rng, custom = null) {
  if (method === "FULL") return [`=MIN(${rng})`, `=MAX(${rng})`];
  const [lo_p, hi_p, interp] = specFor(method, custom);
  const one = (p) => (interp ? `PERCENTILE(${rng},${fg(p / 100)})` : `SMALL(${rng},MAX(1,ROUNDUP(${fg(p / 100)}*COUNT(${rng}),0)))`);
  const lo = one(lo_p), hi = one(hi_p);
  if (method === "INDIA") return [`=IF(COUNT(${rng})>=6,${lo},AVERAGE(${rng}))`, `=IF(COUNT(${rng})>=6,${hi},AVERAGE(${rng}))`];
  return ["=" + lo, "=" + hi];
}

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const keyErr = () => { throw new Error("KeyError"); };

function yieldUi() { return new Promise((r) => setTimeout(r, 0)); }

export async function buildWorkbook(rd, appVersion = "1.0.0", onProgress = null) {
  const ExcelJS = globalThis.ExcelJS;
  const wb = new ExcelJS.Workbook();
  wb.creator = "BenchVerse";
  wb.calcProperties = { fullCalcOnLoad: true };
  const prog = async (m) => { if (onProgress) { onProgress(m); await yieldUi(); } };

  // Final sheet order (the Python code reorders at the end; here the sheets are created in that order).
  const hasTrail = rd.stages.length > 0;
  const annNames = rd.stages.map((st, i) => `A${i + 1} ${SHORT[st.key]}`);
  const want = ["Base Data", "Final Comparables", "Summary", ...(hasTrail ? ["Search Criteria", "Control Sheet", ...annNames] : []),
    "PLI & Range Matrix", "Tested Party", "RPT", "Company Status", "Method & Filters"];
  const S = {};
  for (const n of want) S[n] = wb.addWorksheet(n);
  const ws_sum = S["Summary"], ws_tp = S["Tested Party"], ws_cp = S["Final Comparables"], ws_rp = S["RPT"], ws_sc = S["Company Status"], ws_nt = S["Method & Filters"];

  await prog("Writing Base Data…");
  const B = writeBase(wb, rd, S["Base Data"]);
  await prog("Writing search trail…");
  const [order, info] = hasTrail
    ? writeTrail(wb, rd, B, { ctrl: S["Control Sheet"], crit: S["Search Criteria"], ann: Object.fromEntries(annNames.map((n) => [n, S[n]])) })
    : [[], { crit_rows: {}, ann: [] }];
  const P = rd.period_labels.slice(0, 2);
  let ws, r;
  // ================================================================ Tested Party
  ws = ws_tp;
  _title(ws, `Tested Party - ${rd.tested_name}`, `Figures approved from OCR (blue = input, black = formula). Unit: ${rd.tested_unit}`);
  cell(ws, 3, 1, "Unit multiplier to Rs crore").font = F_B;
  const b3 = cell(ws, 3, 2, rd.unit_factor); b3.font = F_IN; b3.numFmt = "0.0000000";
  r = 5;
  const prow = {}, brow = {};
  for (const [stmt, title, store] of [["PL", "STATEMENT OF PROFIT AND LOSS (Schedule III)", prow], ["BS", "BALANCE SHEET (Schedule III)", brow]]) {
    const data = stmt === "PL" ? rd.tested_pl : rd.tested_bs;
    _hdr(ws, r, 1, [title, ...P.map((p) => `FY ${p}`)]);
    r += 1;
    for (const key of s3.ORDER[stmt]) {
      if (!has(data, key)) continue;
      const kind = s3.KINDS[stmt][key];
      cell(ws, r, 1, s3.LABELS[stmt][key]).font = (kind === "total" || kind === "sub") ? F_B : F_FX;
      P.forEach((p, j) => {
        const v = data[key][p];
        const c = cell(ws, r, 2 + j, v);
        c.font = F_IN; c.numFmt = NUM; c.border = BOX;
        if (kind === "total") c.fill = FILL_L;
      });
      store[key] = r;
      r += 1;
    }
    r += 1;
  }
  // ---- arithmetic checks (formulas)
  _hdr(ws, r, 1, ["ARITHMETIC CHECKS (difference should be 0.00)", ...P.map((p) => `FY ${p}`)]);
  r += 1;
  const chk = (label, fn) => {
    cell(ws, r, 1, label);
    for (let j = 0; j < P.length; j++) {
      const col = L(2 + j);
      let f;
      try { f = fn(col); } catch (e) { f = null; }
      const c = cell(ws, r, 2 + j, f);
      c.numFmt = NUM; c.border = BOX;
    }
    r += 1;
  };
  const hasAll = (o, ks) => ks.every((k) => has(o, k));
  const pr = (k) => (has(prow, k) ? prow[k] : keyErr());
  if (hasAll(prow, ["total_income", "revenue_ops", "other_income"])) {
    chk("Total income - (Revenue + Other income)", (c) => `=ROUND(${c}${pr("total_income")}-${c}${pr("revenue_ops")}-${c}${pr("other_income")},2)`);
  }
  if (hasAll(prow, ["pat", "pbt", "tax_total"])) {
    chk("PAT - (PBT - Tax)", (c) => `=ROUND(${c}${pr("pat")}-(${c}${pr("pbt")}-${c}${pr("tax_total")}),2)`);
  }
  if (hasAll(brow, ["total_assets", "total_equity_liab"])) {
    chk("Total assets - Total equity & liabilities", (c) => `=ROUND(${c}${brow.total_assets}-${c}${brow.total_equity_liab},2)`);
  }
  r += 1;
  // ---- benchmarking fields
  _hdr(ws, r, 1, ["CLIENT-SPECIFIC BENCHMARKING FIELDS", ...P.map((p) => `FY ${p}`)], FILL_A);
  r += 1;
  const br = {};
  const line = (key, label, fn, fmt = NUM, bold = false) => {
    cell(ws, r, 1, label).font = bold ? F_B : F_FX;
    for (let j = 0; j < P.length; j++) {
      const col = L(2 + j);
      let f;
      try { f = fn(col); } catch (e) { f = null; }
      const c = cell(ws, r, 2 + j, f);
      c.numFmt = fmt; c.border = BOX; c.font = bold ? F_B : F_FX;
    }
    br[key] = r;
    r += 1;
  };
  const g = (c, k) => (has(prow, k) ? `${c}${prow[k]}` : "0");
  line("orv", "Operating revenue (OR) = Revenue from operations", (c) => `=${c}${pr("revenue_ops")}`);
  line("oc", "Operating cost (OC) = Total expenses - Finance costs", (c) => `=${c}${pr("total_expenses")}-${g(c, "finance_costs")}`);
  line("op", "Operating profit (OP) = OR - OC", (c) => `=${c}${br.orv}-${c}${br.oc}`, NUM, true);
  line("cogs", "Cost of goods = Materials + Stock purchases + Change in inventories",
    (c) => `=${g(c, "cost_materials")}+${g(c, "purchases_stock")}+${g(c, "changes_inventory")}`);
  line("ta", "Total assets", (c) => (has(brow, "total_assets") ? `=${c}${brow.total_assets}` : null));
  line("p_ococ", "OP / OC  (Net cost plus)", (c) => `=IFERROR(${c}${br.op}/${c}${br.oc},"n/a")`, PCT, true);
  line("p_opor", "OP / OR  (Operating margin)", (c) => `=IFERROR(${c}${br.op}/${c}${br.orv},"n/a")`, PCT, true);
  line("p_berry", "Berry ratio = (OR - COGS) / (OC - COGS)",
    (c) => `=IFERROR((${c}${br.orv}-${c}${br.cogs})/(${c}${br.oc}-${c}${br.cogs}),"n/a")`, RATIO, true);
  line("p_ota", "OP / Total assets", (c) => `=IFERROR(${c}${br.op}/${c}${br.ta},"n/a")`, PCT, true);
  _widths(ws, [62, 20, 20]);
  freeze(ws, "B5");
  const PLI_ROW = { "OP/OC": br.p_ococ, "OP/OR": br.p_opor, BERRY: br.p_berry, "OP/TA": br.p_ota };

  // ================================================================ Comparables
  await prog("Writing comparables…");
  ws = ws_cp;
  _title(ws, "Final comparable companies (after quantitative and qualitative screening)",
    `Sorted in ascending order of ${PLIS[rd.pli].split(" (")[0]}. Rs crore. Every figure links to 'Base Data' by formula.`);
  const years = rd.years, ny = years.length;
  const top = 4, first = 6;
  _hdr(ws, top + 1, 1, ["S.No", "Company"], undefined, 34);
  ws.mergeCells(top, 1, top, 2);
  let col = 3;
  const ycols = [];
  for (const y of years) {
    ws.mergeCells(top, col, top, col + 3);
    const c = cell(ws, top, col, y);
    c.font = F_HDR; c.fill = FILL_A; c.alignment = AL_CENTER;
    for (let k = 0; k < 4; k++) ws.getCell(top, col + k).fill = FILL_A;
    _hdr(ws, top + 1, col, ["Operating revenue", "Operating cost", "COGS", "Total assets"], undefined, 34);
    ycols.push(col);
    col += 4;
  }
  const sum_c = col;
  ws.mergeCells(top, sum_c, top, sum_c + 4);
  let c = cell(ws, top, sum_c, "Aggregate of selected years");
  c.font = F_HDR; c.alignment = AL_CENTER;
  for (let k = 0; k < 5; k++) ws.getCell(top, sum_c + k).fill = FILL_H;
  _hdr(ws, top + 1, sum_c, ["Σ Op. revenue", "Σ Op. cost", "Σ Op. profit", "Σ COGS", "Σ Total assets"], undefined, 34);
  const pli_c = sum_c + 5;
  ws.mergeCells(top, pli_c, top, pli_c + 3);
  c = cell(ws, top, pli_c, "Profit level indicators (weighted average)");
  c.font = F_HDR; c.alignment = AL_CENTER;
  for (let k = 0; k < 4; k++) ws.getCell(top, pli_c + k).fill = FILL_A;
  _hdr(ws, top + 1, pli_c, ["OP / OC", "OP / OR", "Berry ratio", "OP / TA"], FILL_A, 34);
  const keys = ["OP/OC", "OP/OR", "BERRY", "OP/TA"];
  const sel_col = pli_c + keys.indexOf(rd.pli);
  const n = rd.comps.length;
  rd.comps.forEach((cp, i) => {
    const rr = first + i;
    cell(ws, rr, 1, i + 1).border = BOX;
    cell(ws, rr, 2, `=${B.name_ref(cp.name)}`).border = BOX;
    ycols.forEach((yc, yi) => {
      const rf = (key) => B.ref(cp.name, yi, key);
      const forms = [`=IF(${rf("valid")}=1,${rf("op_income")},"")`, `=${rf("oc")}`, `=${rf("cogs")}`,
        `=IF(${rf("valid")}=1,N(${rf("total_assets")}),"")`];
      forms.forEach((f, k) => {
        const x = cell(ws, rr, yc + k, f);
        x.font = F_FX; x.numFmt = NUM; x.border = BOX;
      });
    });
    const sumf = (k) => "=SUM(" + ycols.map((yc) => `${L(yc + k)}${rr}`).join(",") + ")";
    for (let k = 0; k < 5; k++) {
      const src = [0, 1, null, 2, 3][k];
      const f = src === null ? `=${L(sum_c)}${rr}-${L(sum_c + 1)}${rr}` : sumf(src);
      const x = cell(ws, rr, sum_c + k, f);
      x.numFmt = NUM; x.border = BOX; x.font = F_FX;
    }
    const [SR, SC, SP, SG, SA] = [0, 1, 2, 3, 4].map((k) => `${L(sum_c + k)}${rr}`);
    const fmls = [`=IFERROR(${SP}/${SC},"n/a")`, `=IFERROR(${SP}/${SR},"n/a")`,
      `=IFERROR((${SR}-${SG})/(${SC}-${SG}),"n/a")`, `=IFERROR(${SP}/${SA},"n/a")`];
    fmls.forEach((f, k) => {
      const x = cell(ws, rr, pli_c + k, f);
      x.numFmt = k === 2 ? RATIO : PCT; x.border = BOX;
      x.font = pli_c + k === sel_col ? F_B : F_FX;
      if (pli_c + k === sel_col) x.fill = FILL_Y;
    });
  });
  const last = first + n - 1;
  _widths(ws, [6, 44, ...Array(4 * ny + 9).fill(14)]);
  freeze(ws, `C${first}`);
  const sel_rng = n ? `'Final Comparables'!$${L(sel_col)}$${first}:$${L(sel_col)}$${last}` : null;

  // ================================================================ Summary
  ws = ws_sum;
  _title(ws, "BenchVerse - Transfer Pricing Benchmarking Summary", `Generated ${nowStamp()}  |  BenchVerse v${appVersion}`);
  const meta = [["Tested party", rd.tested_name], ["Test period (FY ending)", rd.test_period],
    ["Profit level indicator", PLIS[rd.pli]], ["Range method", rangeLabel(rd.method, rd.custom)],
    ["Comparable years (weighted avg.)", rd.years.join(", ")], ["Accepted comparables", n]];
  meta.forEach(([k, v], i) => {
    cell(ws, 4 + i, 1, k).font = F_B;
    cell(ws, 4 + i, 2, v).alignment = AL_LEFT;
  });
  const fmt = rd.pli === "BERRY" ? RATIO : PCT;
  const r0 = 12;
  _hdr(ws, r0, 1, ["ARM'S LENGTH RANGE", rd.pli]);
  const stats_rows = [["Number of comparables", sel_rng ? `=COUNT(${sel_rng})` : 0, "0"],
    ["Minimum", sel_rng ? `=MIN(${sel_rng})` : null, fmt],
    ["Lower bound of range", null, fmt],
    ["Median", sel_rng ? `=MEDIAN(${sel_rng})` : null, fmt],
    ["Arithmetic mean", sel_rng ? `=AVERAGE(${sel_rng})` : null, fmt],
    ["Upper bound of range", null, fmt],
    ["Maximum", sel_rng ? `=MAX(${sel_rng})` : null, fmt]];
  if (sel_rng) {
    const [lo, hi] = rangeFormulas(rd.method, sel_rng, rd.custom);
    stats_rows[2] = [stats_rows[2][0], lo, fmt];
    stats_rows[5] = [stats_rows[5][0], hi, fmt];
  }
  const sr = {};
  stats_rows.forEach(([lab, f, nf], i) => {
    const rr = r0 + 1 + i;
    cell(ws, rr, 1, lab).border = BOX;
    const x = cell(ws, rr, 2, f);
    x.numFmt = nf; x.border = BOX;
    if (lab === "Lower bound of range" || lab === "Median" || lab === "Upper bound of range") { x.fill = FILL_Y; x.font = F_B; }
    sr[lab] = `$B$${rr}`;
  });
  let rr = r0 + stats_rows.length + 2;
  _hdr(ws, rr, 1, ["TESTED PARTY vs RANGE", "Value"], FILL_A);
  const tcol = L(2);  // latest period is column B on Tested Party
  const tcell = `'Tested Party'!$${tcol}$${PLI_ROW[rd.pli]}`;
  const rows = [["Tested party PLI (test period)", `=${tcell}`, fmt],
    ["Result", `=IF(ISNUMBER(B${rr + 1}),IF(AND(B${rr + 1}>=${sr["Lower bound of range"]},B${rr + 1}<=${sr["Upper bound of range"]}),"WITHIN arm's length range","OUTSIDE arm's length range"),"n/a")`, null]];
  if (MARGIN_PLIS.has(rd.pli)) {
    const base_row = { "OP/OC": br.oc, "OP/OR": br.orv, "OP/TA": br.ta }[rd.pli];
    rows.push(["Base for adjustment (statement unit)", `='Tested Party'!$B$${base_row}`, NUM],
      ["Indicative adjustment to median (statement unit)", `=IF(LEFT(B${rr + 2},6)="WITHIN",0,(${sr.Median}-B${rr + 1})*B${rr + 3})`, NUM],
      ["Indicative adjustment (Rs crore)", `=B${rr + 4}*'Tested Party'!$B$3`, NUM]);
  }
  rows.forEach(([lab, f, nf], i) => {
    cell(ws, rr + 1 + i, 1, lab).border = BOX;
    const x = cell(ws, rr + 1 + i, 2, f);
    x.border = BOX;
    if (nf) x.numFmt = nf;
    x.font = F_B;
  });
  cell(ws, rr + rows.length + 2, 1, "Adjustment is shown only when the tested party falls outside the range and is measured to the median.").font = F_NOTE;
  const fr = rr + rows.length + 4;
  _hdr(ws, fr, 1, ["SEARCH FUNNEL (see 'Search Criteria')", "Accepted"], FILL_A);
  let r2 = fr + 1;
  cell(ws, r2, 1, "Companies in database").border = BOX;
  cell(ws, r2, 2, `=COUNTA('Base Data'!$B$${B.last - rd.base.length + 1}:$B$${B.last})`).border = BOX;
  for (const st of rd.stages) {
    r2 += 1;
    cell(ws, r2, 1, st.title.slice(0, 90)).border = BOX;
    cell(ws, r2, 2, `='Search Criteria'!$F$${info.crit_rows[st.key]}`).border = BOX;
  }
  r2 += 1;
  cell(ws, r2, 1, "Comparables used for benchmarking").font = F_B;
  cell(ws, r2, 2, n).font = F_B;
  _widths(ws, [52, 44]);

  // ================================================================ PLI & Range matrix
  ws = S["PLI & Range Matrix"];
  _title(ws, "All profit level indicators x arm's length ranges",
    "Live formulas on the Final Comparables sheet. Conclusion under every PLI and every acceptable range (35-65, 25-75, 20-80, 10-90, full).");
  let mrow = 4;
  const methods = [...MATRIX_METHODS, ...(rd.method === "CUSTOM" ? ["CUSTOM"] : [])];
  keys.forEach((key, k) => {
    const colx = pli_c + k;
    const rng = n ? `'Final Comparables'!$${L(colx)}$${first}:$${L(colx)}$${last}` : null;
    const nf = key === "BERRY" ? RATIO : PCT;
    _hdr(ws, mrow, 1, [`${PLIS[key]}`, "Lower", "Median", "Upper", "Tested party", "Result", "Adjustment to median (Rs crore)"], FILL_A, 34);
    cell(ws, mrow + 1, 1, "Comparables with a valid PLI").border = BOX;
    cell(ws, mrow + 1, 2, rng ? `=COUNT(${rng})` : 0).border = BOX;
    const tc = `'Tested Party'!$B$${PLI_ROW[key]}`;
    methods.forEach((m, j) => {
      const r_ = mrow + 2 + j;
      cell(ws, r_, 1, rangeLabel(m, rd.custom)).border = BOX;
      if (rng) {
        const [lo, hi] = rangeFormulas(m, rng, rd.custom);
        const vals = [lo, `=MEDIAN(${rng})`, hi, `=${tc}`,
          `=IF(ISNUMBER(E${r_}),IF(AND(E${r_}>=B${r_},E${r_}<=D${r_}),"WITHIN","OUTSIDE"),"n/a")`];
        if (MARGIN_PLIS.has(key)) {
          const base = { "OP/OC": br.oc, "OP/OR": br.orv, "OP/TA": br.ta }[key];
          vals.push(`=IF(F${r_}="OUTSIDE",(C${r_}-E${r_})*'Tested Party'!$B$${base}*'Tested Party'!$B$3,0)`);
        } else vals.push("n/a");
        vals.forEach((f, q) => {
          const x = cell(ws, r_, 2 + q, f);
          x.border = BOX;
          x.numFmt = q < 4 ? nf : (q === 5 ? "#,##0.00;[Red]-#,##0.00" : "General");
          if (q === 4) x.font = F_B;
        });
      }
    });
    mrow += methods.length + 4;
  });
  cell(ws, mrow, 1, "The Summary sheet and PDF conclusion use the PLI and range chosen on the Process tab. " +
    "Under the Indian range, fewer than 6 comparables fall back to the arithmetic mean.").font = F_NOTE;
  _widths(ws, [74, 14, 14, 14, 16, 14, 26]);

  // ================================================================ RPT
  ws = ws_rp;
  _title(ws, "Related-party transactions - accepted comparables", "RPT receipts / payments as % of total income / total expenses (CMIE), linked to Base Data.");
  const hdrs = ["Company"];
  for (const y of years) hdrs.push(`${y} receipts %`, `${y} payments %`);
  _hdr(ws, 4, 1, hdrs, undefined, 34);
  rd.comps.forEach((cp, i) => {
    cell(ws, 5 + i, 1, `=${B.name_ref(cp.name)}`).border = BOX;
    years.forEach((y, j) => {
      ["rec_pct", "exp_pct"].forEach((key, k) => {
        const rf = B.ref(cp.name, j, key);
        const x = cell(ws, 5 + i, 2 + 2 * j + k, `=IF(ISNUMBER(${rf}),${rf}/100,"")`);
        x.numFmt = PCT; x.border = BOX; x.font = F_FX;
      });
    });
  });
  _widths(ws, [44, ...Array(2 * years.length).fill(16)]);
  freeze(ws, "B5");

  // ================================================================ Company status (live, from the annexures)
  await prog("Writing company status…");
  ws = ws_sc;
  _title(ws, "Company status - outcome at every criterion",
    "Status columns look the company up in each annexure (formulas). '-' = not tested because an earlier criterion rejected it.");
  const ann = info.ann;
  const na = ann.length;
  const hdr = ["S.No", "Company", ...ann.map(([nm, , , , , i]) => `C${i}\n${nm.split(" ").slice(1).join(" ")}`), "Final status", "First rejected at", "Reason / remarks", "Business profile (qualitative review)"];
  _hdr(ws, 5, 1, hdr, undefined, 48);
  const fc = 3 + na, rc = 4 + na;
  const c1 = L(3), cl = L(2 + na);
  const logBy = new Map();
  for (const x of rd.screen_log) if (!logBy.has(x.name)) logBy.set(x.name, x);
  rd.base.forEach((e, i) => {
    const r_ = 6 + i;
    cell(ws, r_, 1, i + 1).border = BOX;
    cell(ws, r_, 2, `=${B.name_ref(e.name)}`).border = BOX;
    ann.forEach(([nm, scol, f1, fl], k) => {
      const q = `'${nm}'`;
      cell(ws, r_, 3 + k, `=IFERROR(INDEX(${q}!$${L(scol)}$${f1}:$${L(scol)}$${fl},MATCH($B${r_},${q}!$B$${f1}:$B$${fl},0)),"-")`).border = BOX;
    });
    const rng = `${c1}${r_}:${cl}${r_}`;
    if (na) {
      const ql = ann[na - 1][4].key === "qual" ? L(2 + na) : null;
      const fin = ql
        ? `=IF(COUNTIF(${rng},"Rejected")>0,"Rejected",IF(${ql}${r_}="Pending","Pending review",IF(${ql}${r_}="Accepted","Accepted","Not screened")))`
        : `=IF(COUNTIF(${rng},"Rejected")>0,"Rejected","Accepted")`;
      cell(ws, r_, fc, fin).font = F_B;
      cell(ws, r_, rc, `=IFERROR(INDEX($${c1}$5:$${cl}$5,MATCH("Rejected",${rng},0)),"")`);
    }
    const log = logBy.get(e.name) || {};
    cell(ws, r_, rc + 1, log.reason || "").alignment = AL_WRAP_TOP;
    cell(ws, r_, rc + 2, log.profile || "").alignment = AL_WRAP_TOP;
    for (let cc = fc; cc <= rc + 2; cc++) ws.getCell(r_, cc).border = BOX;
  });
  const last_sc = 5 + rd.base.length;
  if (na) {
    for (let col_ = 3; col_ <= fc; col_++) {
      const rg = `${L(col_)}6:${L(col_)}${last_sc}`;
      const cf = (v, f) => ({ type: "cellIs", operator: "equal", formulae: [`"${v}"`], style: { fill: { type: "pattern", pattern: "solid", fgColor: f.fgColor, bgColor: f.fgColor } } });
      ws.addConditionalFormatting({ ref: rg, rules: [cf("Accepted", OKF), cf("Rejected", BADF)] });
    }
  }
  _widths(ws, [7, 44, ...Array(na).fill(16), 18, 18, 60, 70]);
  ws.autoFilter = `A5:${L(rc + 2)}${last_sc}`;
  freeze(ws, "C6");

  // ================================================================ Method
  ws = ws_nt;
  _title(ws, "Methodology, filters & assumptions");
  const s = rd.settings;
  const noLim = (x) => (!x ? "no limit" : fg(x));
  const lines = [
    ["Quantitative filters applied", null],
    ["Years analysed", s.years.join(", ")], ["Data required in all years", s.require_all_years ? "Yes" : "No"],
    ["Min / max avg. operating revenue (Rs crore)", `${fg(s.min_turnover)} / ${noLim(s.max_turnover)}`],
    ["Max RPT % of income / expenses", `${fg(s.max_rpt_pct)}%`], ["Exclude if RPT data missing", s.exclude_missing_rpt ? "Yes" : "No"],
    ["Operating-loss rule", LOSS_MODES[s.loss_mode] + (s.loss_mode === "n" ? ` (${s.loss_years_n})` : "")],
    ["Net worth lower / upper limit (Rs crore)", `${fg(s.min_networth)} / ${noLim(s.max_networth)}  -  basis: ${NW_BASIS[s.nw_basis]}`],
    ["Employee cost % of revenue (min / max)", `${fg(s.min_emp_pct)} / ${fg(s.max_emp_pct)}`],
    ["Max financial-services income % of total income", `${fg(s.max_fin_income_pct)}%`],
    ["Name keywords excluded", s.name_exclude || "-"], ["Name keywords required", s.name_include || "-"],
    ["", null], ["Definitions", null],
    ["Operating revenue (comparables)", "CMIE 'Income from non-financial operations'."],
    ["Operating cost (comparables)", "CMIE 'Total expenses' less 'Provision for direct tax' less 'Financial services expenses' " +
      "(CMIE total expenses include the tax provision and interest)."],
    ["Operating revenue / cost (tested party)", "Revenue from operations; Total expenses less Finance costs (Schedule III)."],
    ["COGS", "Raw materials + purchase of finished goods - change in stock (comparables); materials + stock purchases + inventory change (tested party)."],
    ["Weighted average", "Sum of numerator over sum of denominator across the analysed years."],
    ["Arm's length range", rangeLabel(rd.method, rd.custom)],
    ["", null],
    ["Disclaimer", "Draft analysis prepared with BenchVerse. Figures must be reviewed by a qualified professional before use in a TP study."],
  ];
  lines.forEach(([a, b], i) => {
    const x = cell(ws, 3 + i, 1, a);
    x.font = (b === null || a === "Disclaimer") ? F_B : F_FX;
    if (b !== null) cell(ws, 3 + i, 2, b).alignment = AL_WRAP_TOP;
  });
  _widths(ws, [52, 100]);

  // ---- tab colours (sheets already sit in the final order)
  for (const w of wb.worksheets) w.properties.tabColor = { argb: "FF" + (w.name === "Summary" || w.name === "Final Comparables" ? BLUE : NAVY) };
  if (rd.reviewer) {                              // maker-checker sign-off at the end of every worksheet
    const dtxt = rd.review_date ? fmtIsoDate(rd.review_date) : "";
    for (const w of wb.worksheets) {
      const r0_ = w.rowCount + 2;
      cell(w, r0_, 1, "Reviewed by").font = F_B;
      cell(w, r0_, 2, rd.reviewer).font = F_B;
      if (dtxt) {
        cell(w, r0_ + 1, 1, "Date of review").font = F_B;
        const d = cell(w, r0_ + 1, 2, dtxt); d.font = F_B; d.alignment = AL_LEFT;
      }
      w.headerFooter = { oddFooter: "&C" + (`Reviewed by ${rd.reviewer}` + (dtxt ? ` on ${dtxt}` : "")).replace(/&/g, "&&") };
    }
  }
  // every cell in Garamond, whatever style it was given
  const cache = new Map();
  for (const w of wb.worksheets) {
    w.eachRow({ includeEmpty: true }, (row) => {
      row.eachCell({ includeEmpty: true }, (c) => {
        if (c.type === ExcelJS.ValueType.Merge) return;
        const f = c.font;
        if (!f || f.name !== "Garamond") {
          const k = JSON.stringify([f && f.size, f && f.bold, f && f.italic, f && f.underline, f && f.color && f.color.argb]);
          let nf = cache.get(k);
          if (!nf) {
            nf = { name: "Garamond", size: Math.max((f && f.size) || 11, 11) };
            if (f && f.bold) nf.bold = true;
            if (f && f.italic) nf.italic = true;
            if (f && f.underline) nf.underline = f.underline;
            if (f && f.color) nf.color = f.color;
            cache.set(k, nf);
          }
          c.font = nf;
        }
      });
    });
  }
  await prog("Compressing workbook…");
  return await wb.xlsx.writeBuffer();
}
