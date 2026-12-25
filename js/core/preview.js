// Value-only preview tables of the files that Export will create (port of preview.py).
import { fnum } from "./util.js";
import { PLIS, MATRIX_METHODS, MARGIN_PLIS, NW_BASIS, LOSS_MODES, RPT_BASIS, RPT_AGG, rangeLabel } from "./model.js";
import * as s3 from "./schedule3.js";
import { SHORT } from "./export_trail.js";
import { fg } from "./util.js";

export const MAX_ROWS = 600;

const isNum = (v) => typeof v === "number";
const _f = (v, d = 2) => (v === null || v === undefined ? "" : (isNum(v) ? fnum(v, d) : String(v)));
const _pct = (x, pli) => (x === null || x === undefined ? "n/a" : (pli === "BERRY" ? x.toFixed(3) : `${(x * 100).toFixed(2)}%`));
const nz = (v) => (v === null || v === undefined ? "" : v);

/** Returns ordered {sheet_name: [headers, rows, note]}. */
export function excelPreview(rd) {
  let out = {};
  const base_rows = [];
  rd.base.slice(0, MAX_ROWS).forEach((e, i0) => {
    const r = [i0 + 1, e.name];
    for (const y of rd.years) {
      const m = (e.years && e.years[y]) || {};
      r.push(_f(m.op_income), _f(m.total_exp), _f(m.net_worth), _f(m.total_assets), _f(m.emp_cost), _f(m.fin_income));
    }
    base_rows.push(r);
  });
  const bh = ["S.No", "Company"];
  for (const y of rd.years) bh.push(`${y} Op. revenue`, `${y} Total expenses`, `${y} Net worth`, `${y} Total assets`, `${y} Employee cost`, `${y} Fin. income`);
  out["Base Data"] = [bh, base_rows, rd.base.length > MAX_ROWS
    ? `All ${fnum(rd.base.length, 0)} companies. The workbook holds every CMIE column per year (RPT %, tax, COGS items) plus derived operating cost / profit; ` +
      `showing the main fields of the first ${fnum(MAX_ROWS, 0)} here.`
    : "The workbook holds every CMIE column per year (RPT %, tax, COGS items) plus derived operating cost / profit."];
  out.__final__ = null;
  const st = rd.stats, res = rd.result && Object.keys(rd.result).length ? rd.result : null;
  let rows = [["Tested party", rd.tested_name], ["Test period (FY ending)", rd.test_period], ["Profit level indicator", PLIS[rd.pli]],
    ["Range method", rangeLabel(rd.method, rd.custom)], ["Comparable years", rd.years.join(", ")], ["Accepted comparables", rd.comps.length], ["", ""]];
  if (st) {
    rows.push(["Minimum", _pct(st.min, rd.pli)], ["Lower bound of range", _pct(st.lo, rd.pli)], ["Median", _pct(st.median, rd.pli)],
      ["Arithmetic mean", _pct(st.mean, rd.pli)], ["Upper bound of range", _pct(st.hi, rd.pli)], ["Maximum", _pct(st.max, rd.pli)]);
  }
  if (res) {
    rows.push(["", ""], ["Tested party PLI", _pct(res.pli, rd.pli)],
      ["Result", res.within ? "WITHIN arm's length range" : "OUTSIDE arm's length range"]);
    if (MARGIN_PLIS.has(rd.pli)) {
      rows.push(["Indicative adjustment to median (statement unit)", _f(res.adjustment)],
        ["Indicative adjustment (Rs crore)", _f(res.adjustment * rd.unit_factor)]);
    }
  }
  out.Summary = [["Item", "Value"], rows, "Live formulas in Excel: percentile range, median, result and adjustment recalculate."];
  if (rd.stages.length) {
    rows = rd.stages.map((x, i) => [`Criteria ${i + 1}`, x.title, x.param, fnum(x.n_in, 0), fnum(x.n_acc, 0), fnum(x.n_rej, 0), x.key === "qual" ? fnum(x.n_pend, 0) : ""]);
    out["Search Criteria"] = [["S.No", "Criteria", "Parameter", "Evaluated", "Accepted", "Rejected", "Pending"], rows,
      (rd.skipped && rd.skipped.length) ? "Filters not applied: " + rd.skipped.join(", ") : ""];
    const s = rd.settings;
    const ctrl = [["Years analysed", s.years.join(", ")], ["Require data in all years", s.require_all_years ? "Yes" : "No"],
      ["Sales lower / upper (Rs cr)", `${fg(s.min_turnover)} / ${fg(s.max_turnover)}`],
      ["Net worth lower / upper (Rs cr)", `${fg(s.min_networth)} / ${fg(s.max_networth)}   (${NW_BASIS[s.nw_basis]})`],
      ["Operating-loss rule", LOSS_MODES[s.loss_mode] + (s.loss_mode === "n" ? ` (${s.loss_years_n})` : "")],
      ["Employee cost % min / max", `${fg(s.min_emp_pct)} / ${fg(s.max_emp_pct)}`], ["Financial income cap %", fg(s.max_fin_income_pct)],
      ["RPT cap %", `${fg(s.max_rpt_pct)}  (${RPT_BASIS[s.rpt_basis]}; ${RPT_AGG[s.rpt_agg]})`],
      ["Exclude if RPT data missing", s.exclude_missing_rpt ? "Yes" : "No"]];
    out["Control Sheet"] = [["Parameter", "Value"], ctrl, "Editable in Excel - annexure statuses re-test every company."];
    rd.stages.forEach((x, i0) => {
      const hdr = ["S.No", "Company", ...x.cols, "Accepted / Rejected", x.key !== "qual" ? "Reason" : "Remarks"];
      const rws = [];
      x.rows.slice(0, MAX_ROWS).forEach((r, k) => {
        const vals = r.vals.map((v) => (v !== null && v !== undefined ? (typeof v !== "string" ? _f(v) : v) : ""));
        rws.push([k + 1, r.name, ...vals, r.status, r.reason]);
      });
      const note = x.rows.length > MAX_ROWS ? `Showing first ${fnum(MAX_ROWS, 0)} of ${fnum(x.rows.length, 0)} companies; the workbook lists all.` : "";
      out[`A${i0 + 1} ${SHORT[x.key]}`] = [hdr, rws, note];
    });
  }
  // comparables
  const hdr = ["S.No", "Company"];
  for (const y of rd.years) hdr.push(`${y} Op. revenue`, `${y} Op. cost`);
  hdr.push("Σ Op. revenue", "Σ Op. cost", "Σ Op. profit", PLIS[rd.pli].split(" (")[0]);
  rows = [];
  rd.comps.slice(0, MAX_ROWS).forEach((c, i0) => {
    const r = [i0 + 1, c.name];
    for (const y of rd.years) {
      const m = c.years[y];
      r.push(m ? _f(m.orv) : "", m ? _f(m.oc) : "");
    }
    const sm = c.sums;
    r.push(_f(sm.orv), _f(sm.oc), _f(sm.orv - sm.oc), _pct(c.pli, rd.pli));
    rows.push(r);
  });
  out["Final Comparables"] = [hdr, rows, `Final comparables in ascending order of ${PLIS[rd.pli].split("(")[0].trim()}; every figure links to Base Data in Excel.`];
  // tested party  (NB: the Python original re-used `rows` here, so its preview showed the matrix rows under this sheet; fixed here)
  const P = rd.period_labels.slice(0, 2);
  const tp = [];
  for (const [stmt, data] of [["PL", rd.tested_pl], ["BS", rd.tested_bs]]) {
    for (const k of s3.ORDER[stmt]) {
      if (Object.prototype.hasOwnProperty.call(data, k)) tp.push([stmt === "PL" ? "P&L" : "B/S", s3.LABELS[stmt][k], ...P.map((p) => _f(data[k][p]))]);
    }
  }
  const tpm = (p) => (rd.tested_pli[p] || {});
  for (const [lab, key] of [["Operating revenue", "orv"], ["Operating cost", "oc"], ["Operating profit", "op"]]) {
    tp.push(["Calc", lab, ...P.map((p) => _f((tpm(p).m || {})[key]))]);
  }
  tp.push(["Calc", PLIS[rd.pli], ...P.map((p) => _pct(tpm(p).pli, rd.pli))]);
  if (rd.matrix && rd.matrix.length) {
    const mrows = [];
    for (const m of rd.matrix) {
      for (const rg of m.ranges) {
        const adj = rg.adjustment;
        mrows.push([PLIS[m.pli].split(" (")[0], _pct(m.tested, m.pli), rg.label, _pct(rg.lo, m.pli), _pct(rg.median, m.pli), _pct(rg.hi, m.pli),
          rg.within === null || rg.within === undefined ? "n/a" : (rg.within ? "WITHIN" : "OUTSIDE"),
          adj === null || adj === undefined || !MARGIN_PLIS.has(m.pli) ? "" : _f(adj * rd.unit_factor)]);
      }
    }
    out["PLI & Range Matrix"] = [["PLI", "Tested party", "Arm's length range", "Lower", "Median", "Upper", "Result", "Adjustment (Rs cr)"], mrows,
      "Conclusion under every PLI and every acceptable range; live formulas in Excel."];
  }
  out["Tested Party"] = [["Statement", "Particulars", ...P.map((p) => `FY ${p}`)], tp, `Unit: ${rd.tested_unit}. Approved OCR figures + client-specific benchmarking fields.`];
  const srows = rd.screen_log.slice(0, MAX_ROWS).map((e, i) => [i + 1, e.name, e.status, e.stage || "", e.reason || ""]);
  out["Company Status"] = [["S.No", "Company", "Status", "Rejected at criterion", "Reason"], srows,
    rd.screen_log.length > MAX_ROWS ? `Showing first ${fnum(MAX_ROWS, 0)} of ${fnum(rd.screen_log.length, 0)}.` : ""];
  delete out.__final__;
  const order = ["Base Data", "Final Comparables"];
  const res2 = {};
  for (const k of order) if (k in out) res2[k] = out[k];
  for (const k of Object.keys(out)) if (!order.includes(k)) res2[k] = out[k];
  out = res2;
  if (rd.reviewer) {
    const tail = `Reviewed by ${rd.reviewer}` + (rd.review_date ? `  |  Date of review: ${rd.review_date}` : "");
    const o2 = {};
    for (const [k, [h, r, n]] of Object.entries(out)) o2[k] = [h, r, (n ? n + "   " : "") + tail];
    out = o2;
  }
  return out;
}
