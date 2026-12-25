// Search-trail sheets: Control Sheet, Search Criteria and one annexure per filter (live formulas). Port of export_trail.py.
import { fg } from "./util.js";
import { NW_BASIS, RPT_BASIS, RPT_AGG, terms } from "./model.js";
import { L, F_FX, F_B, F_IN, F_NOTE, F_LINK, BOX, NUM, OKF, BADF, AL_WRAP_TOP, AL_RIGHT, cell, _hdr, _title, _widths, freeze } from "./xl_style.js";

export const SHORT = { universe: "Universe", data: "Data Availability", revenue: "Revenue", profit: "Operating Profit",
  networth: "Net Worth", employee: "Employee Cost", fininc: "Fin Income", rpt: "RPT", qual: "Qualitative" };

export function ctrl(ws, rd) {
  _title(ws, "Control Sheet - filter parameters", "Blue cells are inputs. Annexure status formulas read these cells, so changing a value re-tests every company.");
  const s = rd.settings;
  let rows = [["Tested party", rd.tested_name, null, null], ["Test period (FY ending)", rd.test_period, null, null],
    ["Years analysed", s.years.join(", "), null, null], [null, null, null, null],
    ["years_all", "Require data in all selected years (1 = yes, 0 = at least one year)", s.require_all_years ? 1 : 0, ""],
    ["sales_lo", "Sales / operating revenue - lower filter", s.min_turnover, "(Rs crore, average of years)"],
    ["sales_hi", "Sales / operating revenue - upper filter", s.max_turnover, "(Rs crore; 0 = no limit)"],
    ["nw_lo", "Net worth - lower filter", s.min_networth, "(Rs crore)"],
    ["nw_hi", "Net worth - upper filter", s.max_networth, "(Rs crore; 0 = no limit)"],
    ["nw_basis", "Net worth test basis", NW_BASIS[s.nw_basis], "(information)"],
    ["loss_cont", "Reject continuous loss-making (1 = yes)", s.loss_mode === "continuous" ? 1 : 0, ""],
    ["loss_n", "Reject if operating loss in at least N years (0 = off)", s.loss_mode === "n" ? s.loss_years_n : 0, ""],
    ["emp_lo", "Employee cost % of operating revenue - minimum", s.min_emp_pct, "(%; 0 = off)"],
    ["emp_hi", "Employee cost % of operating revenue - maximum", s.max_emp_pct, "(%; 0 = off)"],
    ["fin_hi", "Financial-services income % of total income - maximum", s.max_fin_income_pct, "(%; 0 = off)"],
    ["rpt_hi", "Related-party transactions - cap", s.max_rpt_pct, "(%; 0 = off)"],
    ["rpt_basis", "RPT test basis", RPT_BASIS[s.rpt_basis], "(information)"],
    ["rpt_agg", "RPT year aggregation", RPT_AGG[s.rpt_agg], "(information)"],
    ["rpt_miss", "Reject companies with no RPT data (1 = yes)", s.exclude_missing_rpt ? 1 : 0, ""]];
  const exc = terms(s.name_exclude).slice(0, 10), inc = terms(s.name_include).slice(0, 10);
  rows.push([null, null, null, null], ["Company-name keywords (not case sensitive)", "", null, null]);
  for (let i = 0; i < 10; i++) rows.push([`kw_ex${i}`, `Excluded keyword ${i + 1}`, i < exc.length ? exc[i] : null, i === 0 ? "(company name containing it is rejected)" : ""]);
  for (let i = 0; i < 10; i++) rows.push([`kw_in${i}`, `Required keyword ${i + 1}`, i < inc.length ? inc[i] : null, i === 0 ? "(if any is entered, the name must contain at least one)" : ""]);
  const ref = {};
  let r = 4;
  for (const [key, label, val, note] of rows) {
    if (key === null && label === null) { r += 1; continue; }
    if (val === null && note === null) {        // descriptive header rows
      cell(ws, r, 1, key).font = F_B;
      cell(ws, r, 2, label);
    } else {
      cell(ws, r, 1, label).font = F_FX;
      const c = cell(ws, r, 2, val);
      c.font = F_IN; c.border = BOX; c.alignment = AL_RIGHT;
      cell(ws, r, 3, note).font = F_NOTE;
      ref[key] = `'Control Sheet'!$B$${r}`;
    }
    r += 1;
  }
  _widths(ws, [66, 34, 44]);
  ref.kw_ex = ref.kw_ex0 + ":" + ref.kw_ex9.split("!")[1];
  ref.kw_in = ref.kw_in0 + ":" + ref.kw_in9.split("!")[1];
  cell(ws, r + 1, 1, "Changing a parameter re-tests every company listed in the annexures. The lists themselves (which companies " +
    "reach each criterion) are fixed when the workbook is exported; re-export from BenchVerse to re-run the whole funnel.").font = F_NOTE;
  return ref;
}

function statusFill(ws, col, first, last) {
  const rng = `${L(col)}${first}:${L(col)}${last}`;
  const cf = (f) => ({ type: "cellIs", operator: "equal", formulae: ['"' + f[0] + '"'], style: { fill: { type: "pattern", pattern: "solid", fgColor: f[1].fgColor, bgColor: f[1].fgColor } } });
  ws.addConditionalFormatting({ ref: rng, rules: [cf(["Accepted", OKF]), cf(["Rejected", BADF])] });
}

/** sheets: {ctrl, ann:{name->ws}, crit} worksheets created by the caller (so the final order is controlled there).
 * Returns [orderList, info]. */
export function writeTrail(wb, rd, B, sheets) {
  const C = ctrl(sheets.ctrl, rd);
  const Y = rd.years, ny = Y.length;
  const ann = [];   // [sheet_name, status_col, first, last, stage, no]
  const names = [];
  rd.stages.forEach((st, idx) => {
    const i = idx + 1;
    const nm = `A${i} ${SHORT[st.key]}`;
    const ws = sheets.ann[nm];
    names.push(nm);
    _title(ws, `Annexure ${i}: ${st.title}`, st.param);
    let hdr = ["S.No", "Company Name"];
    const first = 5;
    const n = st.rows.length;
    const last = first + Math.max(n, 1) - 1;
    const col0 = 3;
    const put = (r, c, v, fmt = null, inp = false, bold = false) => {
      const x = cell(ws, r, c, v);
      x.border = BOX;
      x.font = inp ? F_IN : (bold ? F_B : F_FX);
      if (fmt) x.numFmt = fmt;
      return x;
    };
    const key = st.key;
    if (key === "universe") hdr.push("Remark", "Accepted / Rejected");
    else if (key === "data") hdr.push(...Y.map((y) => `${y}\nOp. revenue`), ...Y.map((y) => `${y}\nData?`), "Years with data", "Accepted / Rejected");
    else if (key === "revenue") hdr.push(...Y.map((y) => `${y}\nOp. revenue`), "Average", "Accepted / Rejected");
    else if (key === "profit") hdr.push(...Y.map((y) => `${y}\nOperating profit`), ...Y.map((y) => `${y}\nProfit / Loss`), "Loss years", "Years with data", "Accepted / Rejected");
    else if (key === "networth") hdr.push(...Y.map((y) => `${y}\nNet worth`), "Value tested (low)", "Value tested (high)", "Accepted / Rejected");
    else if (key === "employee") hdr.push("Σ Employee cost", "Σ Operating revenue", "Employee cost %", "Accepted / Rejected");
    else if (key === "fininc") hdr.push("Σ Financial-services income", "Σ Total income", "Share %", "Accepted / Rejected");
    else if (key === "rpt") {
      for (const y of Y) hdr.push(`${y}\nReceipts %`, `${y}\nPayments %`);
      hdr.push(...Y.map((y) => `${y}\nTest value`), "Aggregate test value", "Accepted / Rejected");
    } else if (key === "qual") hdr.push("Business profile", "Accepted / Rejected", "Remarks");
    _hdr(ws, 4, 1, hdr, undefined, 44);
    const status_col = key !== "qual" ? hdr.length : 4;
    st.rows.forEach((row, k) => {
      const r = first + k;
      put(r, 1, k + 1);
      put(r, 2, `=${B.name_ref(row.name)}`);
      const v = row.vals;
      const cname = row.name;
      const ref = (yi, kk) => B.ref(cname, yi, kk);
      if (key === "universe") {
        const inc = C.kw_in, exc = C.kw_ex;
        put(r, 4, `=IF(AND(COUNTA(${inc})>0,SUMPRODUCT(--ISNUMBER(SEARCH(${inc},B${r})),--(${inc}<>""))=0),"Rejected",` +
          `IF(SUMPRODUCT(--ISNUMBER(SEARCH(${exc},B${r})),--(${exc}<>""))>0,"Rejected","Accepted"))`, null, false, true);
        put(r, 3, `=IF(D${r}="Rejected","Name excluded / does not match keywords","")`);
      } else if (key === "data") {
        for (let j = 0; j < ny; j++) {
          put(r, col0 + j, `=IF(${ref(j, "valid")}=1,${ref(j, "op_income")},"")`, NUM);
          put(r, col0 + ny + j, `=IF(ISNUMBER(${L(col0 + j)}${r}),"Accepted","Rejected")`);
        }
        const ac = L(col0 + ny), ae = L(col0 + 2 * ny - 1);
        put(r, col0 + 2 * ny, `=COUNTIF(${ac}${r}:${ae}${r},"Accepted")`);
        put(r, col0 + 2 * ny + 1, `=IF(${L(col0 + 2 * ny)}${r}>=IF(${C.years_all}=1,${ny},1),"Accepted","Rejected")`, null, false, true);
      } else if (key === "revenue") {
        for (let j = 0; j < ny; j++) put(r, col0 + j, `=IF(${ref(j, "valid")}=1,${ref(j, "op_income")},"")`, NUM);
        const rng = `${L(col0)}${r}:${L(col0 + ny - 1)}${r}`;
        const a = L(col0 + ny);
        put(r, col0 + ny, `=IFERROR(AVERAGE(${rng}),0)`, NUM);
        put(r, col0 + ny + 1, `=IF(OR(${a}${r}<${C.sales_lo},AND(${C.sales_hi}>0,${a}${r}>${C.sales_hi})),"Rejected","Accepted")`, null, false, true);
      } else if (key === "profit") {
        for (let j = 0; j < ny; j++) {
          put(r, col0 + j, `=${ref(j, "op")}`, NUM);
          put(r, col0 + ny + j, `=IF(ISNUMBER(${L(col0 + j)}${r}),IF(${L(col0 + j)}${r}>0,"Profit","Loss"),"")`);
        }
        const pl = `${L(col0 + ny)}${r}:${L(col0 + 2 * ny - 1)}${r}`;
        const opr = `${L(col0)}${r}:${L(col0 + ny - 1)}${r}`;
        const lc = L(col0 + 2 * ny), dc = L(col0 + 2 * ny + 1);
        put(r, col0 + 2 * ny, `=COUNTIF(${pl},"Loss")`);
        put(r, col0 + 2 * ny + 1, `=COUNT(${opr})`);
        put(r, col0 + 2 * ny + 2,
          `=IF(AND(${C.loss_cont}=1,${dc}${r}>0,${lc}${r}=${dc}${r}),"Rejected",IF(AND(${C.loss_n}>0,${lc}${r}>=${C.loss_n}),"Rejected","Accepted"))`, null, false, true);
      } else if (key === "networth") {
        for (let j = 0; j < ny; j++) put(r, col0 + j, `=IF(AND(${ref(j, "valid")}=1,ISNUMBER(${ref(j, "net_worth")})),${ref(j, "net_worth")},"")`, NUM);
        const rng = `${L(col0)}${r}:${L(col0 + ny - 1)}${r}`;
        const lo = L(col0 + ny), hi = L(col0 + ny + 1);
        const basis = rd.settings.nw_basis;
        let flo, fhi;
        if (basis === "latest") flo = fhi = `=IF(COUNT(${rng})=0,"",LOOKUP(9.99E+307,${rng}))`;
        else if (basis === "average") flo = fhi = `=IF(COUNT(${rng})=0,"",AVERAGE(${rng}))`;
        else { flo = `=IF(COUNT(${rng})=0,"",MIN(${rng}))`; fhi = `=IF(COUNT(${rng})=0,"",MAX(${rng}))`; }
        put(r, col0 + ny, flo, NUM);
        put(r, col0 + ny + 1, fhi, NUM);
        put(r, col0 + ny + 2,
          `=IF(COUNT(${rng})=0,"Rejected",IF(OR(${lo}${r}<${C.nw_lo},AND(${C.nw_hi}>0,${hi}${r}>${C.nw_hi})),"Rejected","Accepted"))`, null, false, true);
      } else if (key === "employee") {
        const js = [...Array(ny).keys()];
        put(r, 3, "=" + js.map((j) => `IF(${ref(j, "valid")}=1,N(${ref(j, "emp_cost")}),0)`).join("+"), NUM);
        put(r, 4, "=" + js.map((j) => `IF(${ref(j, "valid")}=1,N(${ref(j, "op_income")}),0)`).join("+"), NUM);
        put(r, 5, `=IFERROR(C${r}/D${r}*100,"")`, NUM);
        put(r, 6, `=IF(E${r}="","Rejected",IF(OR(AND(${C.emp_lo}>0,E${r}<${C.emp_lo}),AND(${C.emp_hi}>0,E${r}>${C.emp_hi})),"Rejected","Accepted"))`, null, false, true);
      } else if (key === "fininc") {
        const js = [...Array(ny).keys()];
        put(r, 3, "=" + js.map((j) => `IF(${ref(j, "valid")}=1,N(${ref(j, "fin_income")}),0)`).join("+"), NUM);
        put(r, 4, "=" + js.map((j) => `IF(${ref(j, "valid")}=1,N(${ref(j, "total_income")}),0)`).join("+"), NUM);
        put(r, 5, `=IFERROR(C${r}/D${r}*100,"")`, NUM);
        put(r, 6, `=IF(E${r}="","Accepted",IF(E${r}>${C.fin_hi},"Rejected","Accepted"))`, null, false, true);
      } else if (key === "rpt") {
        for (let j = 0; j < ny; j++) {
          [[0, "rec_pct"], [1, "exp_pct"]].forEach(([q, kk]) => put(r, col0 + 2 * j + q, `=IF(ISNUMBER(${ref(j, kk)}),${ref(j, kk)},"")`, NUM));
        }
        const tc0 = col0 + 2 * ny;
        const fn = rd.settings.rpt_basis === "max" ? "MAX" : "SUM";
        for (let j = 0; j < ny; j++) {
          const a = `${L(col0 + 2 * j)}${r}`, b = `${L(col0 + 2 * j + 1)}${r}`;
          put(r, tc0 + j, `=IF(COUNT(${a},${b})=0,"",${fn}(${a},${b}))`, NUM);
        }
        const trng = `${L(tc0)}${r}:${L(tc0 + ny - 1)}${r}`;
        const afn = rd.settings.rpt_agg === "each" ? "MAX" : "AVERAGE";
        const ag = L(tc0 + ny);
        put(r, tc0 + ny, `=IF(COUNT(${trng})=0,"",${afn}(${trng}))`, NUM);
        put(r, tc0 + ny + 1,
          `=IF(${ag}${r}="",IF(${C.rpt_miss}=1,"Rejected","Accepted"),IF(AND(${C.rpt_hi}>0,${ag}${r}>${C.rpt_hi}),"Rejected","Accepted"))`, null, false, true);
      } else if (key === "qual") {
        put(r, 3, v[0], null, true).alignment = AL_WRAP_TOP;
        put(r, 4, row.status, null, true);
        put(r, 5, row.reason, null, true).alignment = AL_WRAP_TOP;
      }
    });
    const widths = key === "universe" ? [7, 46, 46, 18] : key === "qual" ? [7, 46, 90, 18, 50] : [7, 46, ...Array(hdr.length - 2).fill(15)];
    _widths(ws, widths);
    freeze(ws, "C5");
    ws.autoFilter = `A4:${L(hdr.length)}${Math.max(last, 5)}`;
    statusFill(ws, status_col, first, last);
    // header counters
    cell(ws, 2, 1, st.param);
    cell(ws, 3, 1, "Evaluated").font = F_B;
    cell(ws, 3, 2, `=COUNTA(B${first}:B${last})`).numFmt = "#,##0";
    cell(ws, 3, 3, "Accepted").font = F_B;
    cell(ws, 3, 4, `=COUNTIF(${L(status_col)}${first}:${L(status_col)}${last},"Accepted")`).numFmt = "#,##0";
    cell(ws, 3, 5, "Rejected").font = F_B;
    cell(ws, 3, 6, `=COUNTIF(${L(status_col)}${first}:${L(status_col)}${last},"Rejected")`).numFmt = "#,##0";
    ann.push([nm, status_col, first, last, st, i]);
  });

  // -------- Search Criteria (funnel)
  const ws = sheets.crit;
  _title(ws, "Annexure - Search trail for identification of comparable companies",
    `${rd.tested_name}  |  years analysed: ${Y.join(", ")}  |  counts are live formulas over the annexure sheets`);
  _hdr(ws, 4, 1, ["S.No", "Criteria", "Parameter", "Annexure", "Companies evaluated", "Accepted", "Rejected", "Pending review"], undefined, 36);
  const crit_rows = {};
  ann.forEach(([nm, scol, first, last, st, i], k) => {
    const r = 5 + k;
    const q = `'${nm}'`;
    cell(ws, r, 1, `Criteria ${i}`);
    cell(ws, r, 2, st.title).alignment = AL_WRAP_TOP;
    cell(ws, r, 3, st.param).alignment = AL_WRAP_TOP;
    const c = ws.getCell(r, 4);
    c.value = { text: nm, hyperlink: `#${q}!A1` };
    c.font = F_LINK;
    cell(ws, r, 5, `=COUNTA(${q}!$B$${first}:$B$${last})`);
    const rng = `${q}!$${L(scol)}$${first}:$${L(scol)}$${last}`;
    cell(ws, r, 6, `=COUNTIF(${rng},"Accepted")`);
    cell(ws, r, 7, `=COUNTIF(${rng},"Rejected")`);
    cell(ws, r, 8, st.key === "qual" ? `=COUNTIF(${rng},"Pending")` : null);
    for (let cc = 1; cc <= 8; cc++) {
      const x = ws.getCell(r, cc);
      x.border = BOX;
      if (cc >= 5) x.numFmt = "#,##0";
    }
    ws.getRow(r).height = 34;
    crit_rows[st.key] = r;
  });
  let r = 5 + ann.length;
  for (const [b, sh] of [["OP/OR, OP/OC and other PLIs of the accepted comparables", "Final Comparables"],
    [`PLI computation for the tested party - ${rd.tested_name}`, "Tested Party"]]) {
    cell(ws, r, 2, b);
    const h = ws.getCell(r, 4);
    h.value = { text: sh, hyperlink: `#'${sh}'!A1` };
    h.font = F_LINK;
    for (let cc = 1; cc <= 8; cc++) ws.getCell(r, cc).border = BOX;
    r += 1;
  }
  if (rd.skipped && rd.skipped.length) cell(ws, r + 1, 2, "Filters not applied: " + rd.skipped.join(", ")).font = F_NOTE;
  cell(ws, r + 2, 2, "Each annexure lists only the companies that passed all earlier criteria. " +
    "Rejected companies are shown with the reason in 'Company Status'.").font = F_NOTE;
  _widths(ws, [11, 62, 50, 22, 14, 12, 12, 14]);
  freeze(ws, "A5");
  return [["Search Criteria", "Control Sheet", ...names], { crit_rows, ann }];
}
