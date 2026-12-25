// Shared constants / small data classes (port of the top of benchverse/core/benchmark.py). benchmark.js re-exports everything here.

export const PLIS = {
  "OP/OC": "Net Cost Plus (OP / Operating Cost)",
  "OP/OR": "Operating Margin (OP / Operating Revenue)",
  "BERRY": "Berry Ratio (Gross Profit / Operating Expenses)",
  "OP/TA": "Return on Total Assets (OP / Total Assets)",
};
export const RANGE_METHODS = {
  INDIA: "Indian range: 35th - 65th percentile (Rule 10CA)",
  IQR: "Inter-quartile range: 25th - 75th percentile (nearest rank)",
  IQR_INC: "Inter-quartile range: 25th - 75th percentile (interpolated - OECD / US Reg. 1.482-5)",
  P20_80: "20th - 80th percentile (nearest rank)",
  P10_90: "10th - 90th percentile (nearest rank)",
  FULL: "Full range: minimum - maximum",
  CUSTOM: "Custom percentile range",
};
// method -> [low pct, high pct, interpolated?]   INDIA falls back to the mean below 6 comparables
export const METHOD_SPECS = { INDIA: [35, 65, false], IQR: [25, 75, false], IQR_INC: [25, 75, true], P20_80: [20, 80, false], P10_90: [10, 90, false] };
export const SHORT_RANGE = {
  INDIA: "35th-65th percentile (India, Rule 10CA)", IQR: "25th-75th percentile (nearest rank)",
  IQR_INC: "25th-75th percentile (interpolated)", P20_80: "20th-80th percentile (nearest rank)",
  P10_90: "10th-90th percentile (nearest rank)", FULL: "Full range (minimum - maximum)",
};
export const MATRIX_METHODS = ["INDIA", "IQR", "IQR_INC", "P20_80", "P10_90", "FULL"];
export const MARGIN_PLIS = new Set(["OP/OC", "OP/OR", "OP/TA"]);   // PLIs for which a profit adjustment can be quantified

export const LOSS_MODES = { off: "Off", continuous: "Continuous loss-making (loss in every year)", n: "Loss in at least N years" };
export const NW_BASIS = { every: "Every analysed year", latest: "Latest year only", average: "Average of years" };
export const RPT_BASIS = { max: "Higher of receipts % / payments %", sum: "Receipts % + payments % (combined)" };
export const RPT_AGG = { each: "Every year must be within the cap", avg: "Average of years must be within the cap" };

/** spec_for(method, custom) -> [lo, hi, interp] | undefined */
export function specFor(method, custom = null) {
  if (method === "CUSTOM") { const [lo, hi, it] = custom || [25, 75, false]; return [lo, hi, it]; }
  return METHOD_SPECS[method];
}
import { fg } from "./util.js";
export function rangeLabel(method, custom = null) {
  if (method === "CUSTOM") {
    const [lo, hi, it] = custom || [25, 75, false];
    return `Custom: ${fg(lo)}th - ${fg(hi)}th percentile (${it ? "interpolated" : "nearest rank"})`;
  }
  return RANGE_METHODS[method];
}
/** _terms(s): split a ';' / ',' separated keyword string into lower-case terms */
export function terms(s) {
  return (s || "").replace(/,/g, ";").split(";").map((t) => t.trim().toLowerCase()).filter(Boolean);
}

/** Port of the Stage dataclass. rows: [{name, vals:[...], status:'Accepted'|'Rejected'|'Pending', reason}] */
export class Stage {
  constructor(key, title, param, cols, rows = [], applied = true) {
    this.key = key; this.title = title; this.param = param; this.cols = cols; this.rows = rows; this.applied = applied;
  }
  get n_in() { return this.rows.length; }
  get n_acc() { return this.rows.filter((r) => r.status === "Accepted").length; }
  get n_rej() { return this.rows.filter((r) => r.status === "Rejected").length; }
  get n_pend() { return this.rows.filter((r) => r.status === "Pending").length; }
  static from(o) { return new Stage(o.key, o.title, o.param, o.cols, o.rows, o.applied !== false); }
}

export class ScreenSettings {
  constructor(o = {}) {
    Object.assign(this, {
      years: [], require_all_years: true, min_turnover: 1.0, max_turnover: 0.0, loss_mode: "continuous", loss_years_n: 2,
      min_networth: 0.0, max_networth: 0.0, nw_basis: "every", min_emp_pct: 0.0, max_emp_pct: 0.0, max_fin_income_pct: 10.0,
      max_rpt_pct: 25.0, rpt_basis: "max", rpt_agg: "each", exclude_missing_rpt: false,
      name_exclude: "Bank; Insurance; Finance; Leasing; Securities", name_include: "",
    }, o);
  }
}
