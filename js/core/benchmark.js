// Quantitative screening, PLI maths and arm's-length range (port of benchmark.py).
import { fg } from "./util.js";
import * as M from "./model.js";
export * from "./model.js";
import { PLIS, MARGIN_PLIS, MATRIX_METHODS, SHORT_RANGE, LOSS_MODES, NW_BASIS, RPT_BASIS, RPT_AGG, Stage, ScreenSettings, specFor, rangeLabel, terms } from "./model.js";

export function pliValue(key, s) {
  const orv = s.orv, oc = s.oc, cogs = s.cogs || 0, assets = s.assets || 0, op = orv - oc;
  if (key === "OP/OC") return oc ? op / oc : null;
  if (key === "OP/OR") return orv ? op / orv : null;
  if (key === "BERRY") { const d = oc - cogs; return d ? (orv - cogs) / d : null; }
  if (key === "OP/TA") return assets ? op / assets : null;
  return null;
}
const sortNum = (a) => [...a].sort((x, y) => x - y);
export function percentileNearestRank(vals, p) {
  const v = sortNum(vals), n = v.length;
  const r = Math.max(1, Math.ceil(p / 100 * n - 1e-12 * 0));
  return v[Math.min(r, n) - 1];
}
export function percentileInc(vals, p) {
  const v = sortNum(vals), n = v.length;
  if (n === 1) return v[0];
  const k = (n - 1) * p / 100, f = Math.floor(k), c = Math.min(f + 1, n - 1);
  return v[f] + (v[c] - v[f]) * (k - f);
}
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const median = (a) => { const v = sortNum(a), n = v.length; return n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2; };

export function armLengthRange(vals, method = "INDIA", custom = null) {
  const v = vals.filter((x) => x !== null && x !== undefined);
  const n = v.length;
  if (n === 0) return null;
  const out = { n, min: Math.min(...v), max: Math.max(...v), mean: mean(v), median: median(v) };
  const sp = specFor(method, custom);
  if (method === "FULL" || !sp) Object.assign(out, { lo: out.min, hi: out.max, note: "Full range of comparables." });
  else if (method === "INDIA") {
    if (n >= 6) Object.assign(out, { lo: percentileNearestRank(v, 35), hi: percentileNearestRank(v, 65), note: "35th-65th percentile (nearest rank) as per Rule 10CA(5)-(7)." });
    else Object.assign(out, { lo: out.mean, hi: out.mean, note: "Fewer than 6 comparables: arithmetic mean applies (price tolerance of 1%/3% under s.92C(2) proviso)." });
  } else {
    const [loP, hiP, interp] = sp;
    const f = interp ? percentileInc : percentileNearestRank;
    Object.assign(out, { lo: f(v, loP), hi: f(v, hiP), note: `${fg(loP)}th-${fg(hiP)}th percentile (${interp ? "interpolated" : "nearest rank"}).` });
  }
  return out;
}

export function yearMetrics(m) {
  if (!m) return null;
  const orv = m.op_income, te = m.total_exp;
  if (orv === undefined || orv === null || te === undefined || te === null) return null;
  const tax = m.tax || 0, fin = m.fin_exp || 0, oc = te - tax - fin;
  const cogs = (m.raw_mat || 0) + (m.purch_fg || 0) - (m.chg_stock || 0);
  return { orv, oc, op: orv - oc, cogs, assets: m.total_assets || 0, emp: m.emp_cost || 0, fin_income: m.fin_income || 0,
    total_income: m.total_income || 0, net_worth: m.net_worth ?? null, pbt: m.pbt ?? null, pat: m.pat ?? null };
}
export function sumMetrics(rows) {
  const s = { orv: 0, oc: 0, cogs: 0, assets: 0 };
  for (const r of rows) for (const k in s) s[k] += r[k];
  return s;
}
const cr = (x) => (!x ? "no limit" : `Rs ${fmt2(x)} cr`);
function fmt2(x) { return x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
const pct1 = (x) => x.toFixed(1);

/** Apply the quantitative filters one after another. Returns [results(Map name->result), stages]. */
export function runFunnel(companies, rpt, st, progress = null) {
  const Y = [...st.years], ny = Y.length;
  const inc = terms(st.name_include), exc = terms(st.name_exclude);
  const stages = [];
  const names = Object.keys(companies).sort(pyCmp);
  const res = new Map(names.map((n) => [n, { name: n, passed: true, reasons: [], sums: null, avg_orv: 0, rejected_at: "" }]));
  const reject = (n, stage, reason) => { const r = res.get(n); if (r.passed) { r.passed = false; r.reasons = [reason]; r.rejected_at = stage; } };
  let alive = [];
  const s1 = new Stage("universe", "Companies in database after name / keyword screen",
    "Excluded keywords: " + (st.name_exclude || "none") + "; required keywords: " + (st.name_include || "none"), ["Remark"]);
  for (const n of names) {
    const low = n.toLowerCase(); let rem = "";
    if (inc.length && !inc.some((t) => low.includes(t))) rem = "Name does not match required keywords";
    else { const hit = exc.find((t) => low.includes(t)); if (hit) rem = `Name contains excluded keyword '${hit}'`; }
    const ok = !rem;
    s1.rows.push({ name: n, vals: [rem], status: ok ? "Accepted" : "Rejected", reason: rem });
    if (ok) alive.push(n); else reject(n, s1.title, rem);
  }
  stages.push(s1);
  const ym = {};
  for (const n of names) { ym[n] = {}; for (const y of Y) ym[n][y] = yearMetrics(companies[n][y]); }
  const runStage = (stage, evaluate) => {
    const nxt = [];
    for (const n of alive) {
      const [vals, ok, why] = evaluate(n);
      stage.rows.push({ name: n, vals, status: ok ? "Accepted" : "Rejected", reason: why });
      if (ok) nxt.push(n); else reject(n, stage.title, why);
    }
    alive = nxt; stages.push(stage);
    if (progress) progress(stages.length, 8);
  };
  const need = st.require_all_years ? ny : 1;
  const s2 = new Stage("data", `Financial data available for ${st.require_all_years ? "all " + ny : "at least one of " + ny} selected years`,
    "Years: " + Y.join(", "), Y.map((y) => `${y} op. revenue`));
  runStage(s2, (n) => {
    const vals = Y.map((y) => (ym[n][y] ? ym[n][y].orv : null));
    const miss = Y.filter((y) => !ym[n][y]);
    const ok = (ny - miss.length) >= need && ny > 0;
    return [vals, ok, ok ? "" : (!ny ? "No years selected" : "Data not available for " + miss.join(", "))];
  });
  const avail = (n) => Y.filter((y) => ym[n][y]).map((y) => ym[n][y]);
  const s3 = new Stage("revenue", `Average operating revenue between ${cr(st.min_turnover)} and ${cr(st.max_turnover)}`,
    `Lower Rs ${fmt2(st.min_turnover)} cr / upper ${cr(st.max_turnover)}`, [...Y.map((y) => `${y} op. revenue`), "Average"]);
  runStage(s3, (n) => {
    const v = Y.map((y) => (ym[n][y] ? ym[n][y].orv : null)), a = v.filter((x) => x !== null);
    const avg = a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
    let why = "";
    if (st.min_turnover && avg < st.min_turnover) why = `Average operating revenue Rs ${fmt2(avg)} cr below Rs ${fmt2(st.min_turnover)} cr`;
    else if (st.max_turnover && avg > st.max_turnover) why = `Average operating revenue Rs ${fmt2(avg)} cr above Rs ${fmt2(st.max_turnover)} cr`;
    return [[...v, avg], !why, why];
  });
  if (st.loss_mode !== "off") {
    const ttl = st.loss_mode === "continuous" ? "Companies that are not continuously loss-making (operating profit positive in at least one year)"
      : `Companies with operating loss in fewer than ${st.loss_years_n} of the selected years`;
    const s4 = new Stage("profit", ttl, LOSS_MODES[st.loss_mode], [...Y.map((y) => `${y} OP`), "Loss years"]);
    runStage(s4, (n) => {
      const v = Y.map((y) => (ym[n][y] ? ym[n][y].op : null)), a = v.filter((x) => x !== null);
      const losses = a.filter((x) => x <= 0).length;
      const bad = st.loss_mode === "continuous" ? (a.length > 0 && losses === a.length) : losses >= Math.max(1, st.loss_years_n);
      return [[...v, losses], !bad, bad ? `Operating loss in ${losses} of ${a.length} years` : ""];
    });
  }
  const s5 = new Stage("networth", `Net worth between ${st.min_networth ? cr(st.min_networth) : "Rs 0 cr"} and ${cr(st.max_networth)}`,
    `Lower Rs ${fmt2(st.min_networth)} cr / upper ${cr(st.max_networth)}; basis: ${NW_BASIS[st.nw_basis]}`,
    [...Y.map((y) => `${y} net worth`), "Test low", "Test high"]);
  runStage(s5, (n) => {
    const v = Y.map((y) => (ym[n][y] ? ((companies[n][y] || {}).net_worth ?? null) : null)), a = v.filter((x) => x !== null);
    if (!a.length) return [[...v, null, null], false, "Net worth not available"];
    let lo, hi;
    if (st.nw_basis === "latest") lo = hi = a[a.length - 1];
    else if (st.nw_basis === "average") lo = hi = mean(a);
    else { lo = Math.min(...a); hi = Math.max(...a); }
    let why = "";
    if (lo < st.min_networth) why = `Net worth Rs ${fmt2(lo)} cr below Rs ${fmt2(st.min_networth)} cr`;
    else if (st.max_networth && hi > st.max_networth) why = `Net worth Rs ${fmt2(hi)} cr above Rs ${fmt2(st.max_networth)} cr`;
    return [[...v, lo, hi], !why, why];
  });
  if (st.min_emp_pct || st.max_emp_pct) {
    const s6 = new Stage("employee", "Employee cost as % of operating revenue within limits",
      `Min ${fg(st.min_emp_pct)}% / max ${fg(st.max_emp_pct)}% (0 = no limit)`, ["Employee cost", "Operating revenue", "Employee cost %"]);
    runStage(s6, (n) => {
      const rows = avail(n), e = rows.reduce((a, x) => a + x.emp, 0), r = rows.reduce((a, x) => a + x.orv, 0);
      const pct = r ? e / r * 100 : null; let why = "";
      if (pct === null) why = "Operating revenue is nil";
      else if (st.min_emp_pct && pct < st.min_emp_pct) why = `Employee cost ${pct1(pct)}% below ${fg(st.min_emp_pct)}%`;
      else if (st.max_emp_pct && pct > st.max_emp_pct) why = `Employee cost ${pct1(pct)}% above ${fg(st.max_emp_pct)}%`;
      return [[e, r, pct], !why, why];
    });
  }
  if (st.max_fin_income_pct) {
    const s7 = new Stage("fininc", `Income from financial services not more than ${fg(st.max_fin_income_pct)}% of total income`,
      `Cap ${fg(st.max_fin_income_pct)}%`, ["Financial-services income", "Total income", "Share %"]);
    runStage(s7, (n) => {
      const rows = avail(n), f = rows.reduce((a, x) => a + x.fin_income, 0), t = rows.reduce((a, x) => a + x.total_income, 0);
      const pct = t ? f / t * 100 : null, bad = pct !== null && pct > st.max_fin_income_pct;
      return [[f, t, pct], !bad, bad ? `Financial-services income ${pct1(pct)}% of total income` : ""];
    });
  }
  if (st.max_rpt_pct || st.exclude_missing_rpt) {
    const cols = []; for (const y of Y) cols.push(`${y} RPT receipts %`, `${y} RPT payments %`);
    const s8 = new Stage("rpt", `Related-party transactions not more than ${fg(st.max_rpt_pct)}% (${RPT_BASIS[st.rpt_basis].toLowerCase()})`,
      `Cap ${fg(st.max_rpt_pct)}%; ${RPT_AGG[st.rpt_agg].toLowerCase()}; missing RPT data ${st.exclude_missing_rpt ? "rejected" : "accepted"}`, [...cols, "RPT test value %"]);
    runStage(s8, (n) => {
      const vals = [], tests = [];
      for (const y of Y) {
        const d = (rpt[n] || {})[y];
        const rc = d ? (d.rec_pct ?? null) : null, pc = d ? (d.exp_pct ?? null) : null;
        vals.push(rc, pc);
        if (rc !== null || pc !== null) { const a = rc || 0, b = pc || 0; tests.push(st.rpt_basis === "max" ? Math.max(a, b) : a + b); }
      }
      if (!tests.length) return [[...vals, null], !st.exclude_missing_rpt, st.exclude_missing_rpt ? "No RPT data available" : ""];
      const agg = st.rpt_agg === "each" ? Math.max(...tests) : mean(tests);
      const bad = !!st.max_rpt_pct && agg > st.max_rpt_pct;
      return [[...vals, agg], !bad, bad ? `RPT ${pct1(agg)}% exceeds ${fg(st.max_rpt_pct)}%` : ""];
    });
  }
  for (const n of names) {
    const rows = Y.filter((y) => ym[n][y]).map((y) => ym[n][y]);
    if (rows.length) { res.get(n).sums = sumMetrics(rows); res.get(n).avg_orv = res.get(n).sums.orv / rows.length; }
  }
  return [res, stages];
}
// Python's sorted() on str compares code points
function pyCmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
export { pyCmp };

export function stageSummary(stages) {
  return stages.map((s, i) => ({ no: i + 1, title: s.title, param: s.param, evaluated: s.n_in, accepted: s.n_acc, rejected: s.n_rej, pending: s.n_pend, key: s.key }));
}
export function notApplied(st) {
  const out = [];
  if (st.loss_mode === "off") out.push("Operating-loss filter");
  if (!(st.min_emp_pct || st.max_emp_pct)) out.push("Employee-cost filter");
  if (!st.max_fin_income_pct) out.push("Financial-services-income filter");
  if (!(st.max_rpt_pct || st.exclude_missing_rpt)) out.push("Related-party-transaction filter");
  return out;
}
export function testedMetrics(vals) {
  const rev = vals.revenue_ops, te = vals.total_expenses;
  if (rev === undefined || rev === null || te === undefined || te === null) return null;
  const fin = vals.finance_costs || 0, oc = te - fin;
  const cogs = (vals.cost_materials || 0) + (vals.purchases_stock || 0) + (vals.changes_inventory || 0);
  return { orv: rev, oc, op: rev - oc, cogs, assets: vals.total_assets || 0 };
}
const within = (x, lo, hi) => (lo === hi ? Math.abs(x - lo) < 1e-9 : lo - 1e-12 <= x && x <= hi + 1e-12);

export function buildMatrix(rd) {
  const methods = [...MATRIX_METHODS, ...(rd.method === "CUSTOM" ? ["CUSTOM"] : [])];
  const tp = rd.tested_pli[rd.test_period];
  const out = [];
  for (const key of Object.keys(PLIS)) {
    const vals = rd.comps.map((c) => pliValue(key, c.sums)).filter((v) => v !== null);
    const t = tp ? pliValue(key, tp.m) : null;
    const row = { pli: key, n: vals.length, tested: t, ranges: [] };
    for (const m of methods) {
      const st = vals.length ? armLengthRange(vals, m, rd.custom) : null;
      if (!st) continue;
      let w = null, adj = null;
      if (t !== null) {
        w = within(t, st.lo, st.hi); adj = 0.0;
        if (!w && MARGIN_PLIS.has(key)) {
          const base = { "OP/OC": tp.m.oc, "OP/OR": tp.m.orv, "OP/TA": tp.m.assets }[key];
          adj = (st.median - t) * base;
        }
      }
      row.ranges.push({ method: m, label: SHORT_RANGE[m] || rangeLabel(m, rd.custom), lo: st.lo, hi: st.hi, median: st.median, within: w, adjustment: adj });
    }
    out.push(row);
  }
  return out;
}

export function buildReport(tested_name, periods, unit, unit_factor, pl_vals, bs_vals, comps_in, screen_log, settings, pli, method,
  stages = null, custom = null, universe = null, rpt_all = null, reviewer = "", review_date = "") {
  const comps = comps_in.map((c) => {
    const rows = settings.years.filter((y) => c.years[y]).map((y) => c.years[y]);
    const sums = sumMetrics(rows);
    return { ...c, sums, pli: pliValue(pli, sums) };
  });
  comps.sort((a, b) => ((a.pli === null) - (b.pli === null)) || ((a.pli ?? 0) - (b.pli ?? 0)) || pyCmp(a.name, b.name));
  const vals = comps.map((c) => c.pli).filter((v) => v !== null);
  const stats = vals.length ? armLengthRange(vals, method, custom) : null;
  const rv = (reviewer || "").trim();
  const rd = { tested_name, period_labels: periods, tested_unit: unit, tested_pl: pl_vals, tested_bs: bs_vals, unit_factor, years: settings.years,
    pli, method, comps, screen_log, settings, stats, tested_pli: {}, test_period: "", result: {}, stages: [], skipped: [], custom,
    matrix: [], base: [], reviewer: rv, review_date: rv ? review_date : "" };
  if (universe) {
    rd.base = Object.keys(universe).sort(pyCmp).map((n) => {
      const years = {}, rp = {};
      for (const y of settings.years) { years[y] = { ...(universe[n][y] || {}) }; rp[y] = { ...(((rpt_all || {})[n] || {})[y] || {}) }; }
      return { name: n, years, rpt: rp };
    });
  }
  for (const p of periods) {
    const v = {};
    for (const [k, d] of Object.entries(pl_vals)) if (d[p] !== undefined && d[p] !== null) v[k] = d[p];
    v.total_assets = ((bs_vals.total_assets) || {})[p];
    const tm = testedMetrics(v);
    if (tm) rd.tested_pli[p] = { m: tm, pli: pliValue(pli, tm) };
  }
  rd.stages = stages || [];
  rd.skipped = notApplied(settings);
  rd.test_period = periods.length ? periods[0] : "";
  const tp = rd.tested_pli[rd.test_period];
  if (tp && stats && tp.pli !== null) {
    const x = tp.pli;
    const w = stats.lo !== stats.hi ? (stats.lo - 1e-12 <= x && x <= stats.hi + 1e-12) : Math.abs(x - stats.lo) < 1e-9;
    let adj = 0.0;
    if (!w && MARGIN_PLIS.has(pli)) {
      const base = { "OP/OC": tp.m.oc, "OP/OR": tp.m.orv, "OP/TA": tp.m.assets }[pli];
      adj = (stats.median - x) * base;
    }
    rd.result = { pli: x, within: w, adjustment: adj };
  }
  rd.matrix = buildMatrix(rd);
  return rd;
}
