// PDF report of the benchmarking study - port of benchverse/core/export_pdf.py (ReportLab) to jsPDF + jspdf-autotable.
// Layout is a small flow engine that mimics ReportLab's SimpleDocTemplate (frame padding 6pt, spaceBefore/After
// collapsing, keep-with-next headings, repeated table headers, multiBuild two-pass table of contents).
import { PLIS, MARGIN_PLIS, rangeLabel } from "./model.js";
import { ORDER, LABELS } from "./schedule3.js";
import { fnum, fg, nowStamp, fmtIsoDate, counter, mostCommon } from "./util.js";

const PT = 72 / 25.4;                       // 1 mm in points
const mm = (v) => v * PT;
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const NAVY = hex("#0B1F3A"), BLUE = hex("#1E90FF"), YEL = hex("#FFC107"), WHITE = [255, 255, 255], BLACK = [0, 0, 0];
const GRID = hex("#C9D3E0"), ZEBRA = hex("#F4F6F9");
const truthy = (o) => (o && typeof o === "object" ? (Array.isArray(o) ? o.length > 0 : Object.keys(o).length > 0) : !!o);

function pct(x, pli) {
  if (x === null || x === undefined) return "n/a";
  return pli === "BERRY" ? x.toFixed(3) : `${fnum(x * 100, 2).replace(/,/g, "")}%`;
}
const num = (x) => (x === null || x === undefined ? "" : fnum(x, 2));

function bytesToBinary(u8) {
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return s;
}

// ---------------------------------------------------------------------------------------------- one build pass
function render(rd, opts, prevToc) {
  const lib = globalThis.jspdf;
  if (!lib || !lib.jsPDF) throw new Error("jsPDF is not loaded (globalThis.jspdf missing)");
  const doc = new lib.jsPDF({ orientation: "landscape", unit: "pt", format: "a4", compress: true });
  const autoTable = (o) => (typeof doc.autoTable === "function" ? doc.autoTable(o) : lib.autoTable(doc, o));
  const PW = doc.internal.pageSize.getWidth(), PH = doc.internal.pageSize.getHeight();

  // ---- fonts
  let F = "times", haveTtf = false;
  if (opts.fonts && opts.fonts.regular) {
    try {
      doc.addFileToVFS("BV-Garamond-Regular.ttf", bytesToBinary(opts.fonts.regular));
      doc.addFont("BV-Garamond-Regular.ttf", "BV-Garamond", "normal");
      doc.addFont("BV-Garamond-Regular.ttf", "BV-Garamond", "italic");
      doc.addFileToVFS("BV-Garamond-Bold.ttf", bytesToBinary(opts.fonts.bold || opts.fonts.regular));
      doc.addFont("BV-Garamond-Bold.ttf", "BV-Garamond", "bold");
      doc.addFont("BV-Garamond-Bold.ttf", "BV-Garamond", "bolditalic");
      F = "BV-Garamond"; haveTtf = true;
    } catch (e) { F = "times"; }
  }
  const sig = (s) => (haveTtf ? s : String(s).replace(/Σ/g, "Sum"));      // Times (WinAnsi) has no Greek sigma
  doc.setLineHeightFactor(1.2);
  doc.setProperties({ title: `BenchVerse - ${rd.tested_name}`, author: "BenchVerse" });
  const setF = (size, bold = false, color = BLACK) => { doc.setFont(F, bold ? "bold" : "normal"); doc.setFontSize(size); doc.setTextColor(...color); };

  // ---- frame geometry (ReportLab: margins + 6pt frame padding)
  const X0 = mm(12) + 6, XW = PW - 2 * (mm(12) + 6), TOP = mm(16) + 6, BOT = PH - mm(14) - 6;

  // ---- paragraph styles: [fontSize, leading, spaceBefore, spaceAfter, bold, color]
  const ST = {
    h1: { fs: 21, ld: 22, sb: 12, sa: 6, bold: true, color: NAVY },
    h2: { fs: 17, ld: 18, sb: 12, sa: 5, bold: true, color: BLUE },
    h3: { fs: 14, ld: 18, sb: 8, sa: 5, bold: true, color: NAVY },
    body: { fs: 11.5, ld: 14.5, sb: 6, sa: 0, bold: false, color: BLACK },
    small: { fs: 9.5, ld: 12, sb: 6, sa: 0, bold: false, color: hex("#555555") },
  };

  // ---- flow state
  const S = { y: TOP, atTop: true, prevAfter: 0 };
  const entries = [];                                // [lvl, text, page, y]
  const newPage = () => { doc.addPage(); S.y = TOP; S.atTop = true; S.prevAfter = 0; };
  const gapFor = (before) => (S.atTop ? 0 : Math.max(before - S.prevAfter, 0));   // y already includes the previous spaceAfter
  /** Reserve h points (after spaceBefore). Starts a new page when it does not fit. Returns the top y. */
  function place(h, before = 0, after = 0, keep = 0) {
    let g = gapFor(before);
    if (!S.atTop && S.y + g + h + keep > BOT) { newPage(); g = 0; }
    const top = S.y + g;
    S.y = top + h + after; S.atTop = false; S.prevAfter = after;
    return top;
  }
  function pageBreak() { if (!S.atTop) newPage(); }
  const spacer = (h) => { place(h, 0, 0); };

  // ---- rich text ("<b>..</b>") word wrapping
  function parseRich(text) {
    const out = []; let bold = false;
    for (const part of String(text).split(/(<\/?b>)/)) {
      if (part === "<b>") bold = true; else if (part === "</b>") bold = false; else if (part) out.push({ t: part, b: bold });
    }
    return out;
  }
  function wrapRich(text, width, st) {
    const words = [];
    for (const seg of parseRich(text)) for (const w of seg.t.split(/(\s+)/)) if (w) words.push({ t: w, b: seg.b, sp: /^\s+$/.test(w) });
    const wid = (w) => { doc.setFont(F, w.b || st.bold ? "bold" : "normal"); doc.setFontSize(st.fs); return doc.getTextWidth(w.t); };
    const lines = []; let cur = [], cw = 0;
    for (const w of words) {
      if (w.sp) { if (cur.length) { const ww = wid({ t: " ", b: false }); cur.push({ t: " ", b: false, w: ww }); cw += ww; } continue; }
      const ww = wid(w);
      if (cur.length && cw + ww > width + 0.01) {
        while (cur.length && cur[cur.length - 1].t === " ") cur.pop();
        lines.push(cur); cur = []; cw = 0;
      }
      cur.push({ ...w, w: ww }); cw += ww;
    }
    while (cur.length && cur[cur.length - 1].t === " ") cur.pop();
    if (cur.length || !lines.length) lines.push(cur);
    return lines;
  }
  function drawLine(line, x, base, st) {
    let cx = x;
    for (const w of line) { doc.setFont(F, w.b || st.bold ? "bold" : "normal"); doc.setFontSize(st.fs); doc.setTextColor(...st.color); doc.text(sig(w.t), cx, base); cx += w.w; }
  }
  const lineText = (l) => l.map((w) => w.t).join("");
  function paraHeight(text, st, width = XW) { return wrapRich(text, width, st).length * st.ld; }

  /** Paragraph flowable; splits across pages by lines like ReportLab. Returns {top, page} of first line. */
  function para(text, st, { keep = 0, width = XW, x = X0 } = {}) {
    const lines = wrapRich(sig(text), width, st);
    let i = 0, first = null;
    while (i < lines.length) {
      const h = (lines.length - i) * st.ld;
      let g = gapFor(st.sb);
      const room = BOT - (S.y + g);
      if (!S.atTop && (room < st.ld || (i === 0 && keep && S.y + g + Math.min(h, st.ld * 2) + keep > BOT))) { newPage(); g = 0; }
      const top = S.y + g;
      const fit = Math.max(1, Math.min(lines.length - i, Math.floor((BOT - top + 0.01) / st.ld)));
      for (let k = 0; k < fit; k++) drawLine(lines[i + k], x, top + k * st.ld + st.fs, st);
      if (!first) first = { top, page: doc.getNumberOfPages() };
      S.y = top + fit * st.ld; S.atTop = false; S.prevAfter = 0;
      i += fit;
      if (i < lines.length) newPage();
    }
    S.y += st.sa; S.prevAfter = st.sa;
    return first;
  }
  /** Heading (keeps with the next flowable: `nextH` = height needed after it). Registers bookmark / TOC entry. */
  function heading(text, lvl, nextH = 0) {
    const st = lvl === 0 ? ST.h2 : ST.h3;
    const lines = wrapRich(text, XW, st);
    const h = lines.length * st.ld;
    let g = gapFor(st.sb);
    if (!S.atTop && S.y + g + h + st.sa + nextH > BOT) { newPage(); g = 0; }
    const top = S.y + g;
    lines.forEach((ln, k) => drawLine(ln, X0, top + k * st.ld + st.fs, st));
    S.y = top + h + st.sa; S.atTop = false; S.prevAfter = st.sa;
    entries.push([lvl, text, doc.getNumberOfPages(), top]);
  }

  // ---- tables (autotable) -------------------------------------------------------------------------------
  /** cells: string | number | {p: "paragraph text"} ; widths in pt */
  function tbl(data, widths, { head = 1, arf = 1, font = 8, hAlign = "center", gapBefore = 0 } = {}) {
    const fs = font + 2;
    const total = widths.reduce((a, b) => a + b, 0);
    const left = X0 + (hAlign === "center" ? Math.max(0, (XW - total) / 2) : 0);
    const g = gapFor(gapBefore);
    let startY = S.y + g;
    if (S.atTop) startY = S.y;
    const toCell = (c, ci, isHead) => {
      if (c && typeof c === "object" && c.p !== undefined) {
        const nl = wrapRich(sig(c.p), widths[ci] - 12, ST.small).length;      // Paragraph cells: 12pt leading + 3pt padding top/bottom
        return { content: sig(c.p), styles: { fontSize: 9.5, textColor: hex("#555555"), overflow: "linebreak", halign: "left", isPara: true, minCellHeight: nl * 12 + 6 } };
      }
      return { content: sig(c === null || c === undefined ? "" : String(c)), styles: { overflow: "visible" } };
    };
    const body = data.slice(head).map((r) => r.map((c, ci) => toCell(c, ci, false)));
    const hd = data.slice(0, head).map((r) => r.map((c, ci) => toCell(c, ci, true)));
    const columnStyles = {};
    widths.forEach((w, i) => { columnStyles[i] = { cellWidth: w, minCellWidth: w }; });
    doc.setLineHeightFactor(12 / fs);                       // ReportLab Table default leading is 12pt
    autoTable({
      head: hd, body, startY, tableWidth: total,
      margin: { top: TOP, bottom: PH - BOT, left, right: PW - left - total },
      theme: "plain", rowPageBreak: "avoid", showHead: "everyPage",
      styles: { font: F, fontSize: fs, cellPadding: { top: 3, bottom: 3, left: 6, right: 6 }, lineColor: GRID, lineWidth: 0.25, valign: "middle", textColor: BLACK, halign: "left" },
      headStyles: { fillColor: NAVY, textColor: WHITE, fontStyle: "bold" },
      bodyStyles: { fontStyle: "normal" },
      columnStyles,
      didParseCell: (d) => {
        const ci = d.column.index;
        if (d.section === "head") d.cell.styles.halign = ci >= arf ? "center" : "left";
        else {
          if (!(d.cell.raw && d.cell.raw.styles && d.cell.raw.styles.isPara)) d.cell.styles.halign = ci >= arf ? "right" : "left";
          if (d.row.index % 2 === 1) d.cell.styles.fillColor = ZEBRA;
        }
      },
    });
    doc.setLineHeightFactor(1.2);
    S.y = doc.lastAutoTable.finalY; S.atTop = false; S.prevAfter = 0;
  }
  const colw = (...a) => a.map(mm);

  // =========================================================================================== page 1: banner
  const FONTSZ = ST.body;
  if (opts.logo) {
    const bw = mm(260), bx = X0 + (XW - bw) / 2;
    const ttl = { fs: 25, ld: 31, sb: 6, color: WHITE, bold: true }, sub = { fs: 14.5, ld: 19, sb: 6, color: YEL, bold: true },
      inf = { fs: 11.5, ld: 14.5, sb: 6, color: WHITE, bold: false };
    const tw = mm(220) - 8 - 6;
    const blocks = [[rd.tested_name, sub], [`Profit level indicator: ${PLIS[rd.pli]}`, inf], [`Test period: FY ending ${rd.test_period}`, inf]];
    const tl = wrapRich("Transfer Pricing Benchmarking Study", tw, ttl);
    const allBlocks = [[tl, ttl], ...blocks.map(([t, s]) => [wrapRich(t, tw, s), s])];
    const blockH = allBlocks.reduce((a, [ls, s]) => a + s.sb + ls.length * s.ld, 0);
    const imgH = mm(34);
    const cellH = Math.max(imgH, blockH);
    const bh = cellH + 12;
    const top = place(bh, 0, 0);
    doc.setFillColor(...BLACK); doc.rect(bx, top, bw, bh, "F");
    doc.addImage(opts.logo, "PNG", bx + 8, top + 6 + (cellH - imgH) / 2, imgH, imgH);
    let ty = top + 6 + (cellH - blockH) / 2;
    const tx = bx + mm(40) + 8;
    for (const [ls, s] of allBlocks) { ty += s.sb; ls.forEach((ln, k) => drawLine(ln, tx, ty + k * s.ld + s.fs, s)); ty += ls.length * s.ld; }
    spacer(6);
  } else {
    para("Transfer Pricing Benchmarking Study", ST.h1);
  }

  // ---------------- contents (clickable)
  spacer(6);
  heading("Contents", 0, 0); entries.pop();
  const tocLinks = [];
  {
    let y = S.y;
    for (const [lvl, text, pg, ey] of prevToc || []) {
      doc.setFont(F, "normal"); doc.setFontSize(13); doc.setTextColor(...NAVY);
      doc.text(sig(text), X0 + (lvl ? 30 : 8), y + 17);
      doc.text(String(pg), X0 + XW - 8, y + 17, { align: "right" });
      doc.setDrawColor(...GRID); doc.setLineWidth(0.4); doc.line(X0, y + 24, X0 + XW, y + 24);
      tocLinks.push({ x: X0, y, w: XW, h: 24, page: pg, top: ey });
      y += 24;
    }
    S.y = y; S.atTop = false; S.prevAfter = 0;
  }
  pageBreak();

  // =========================================================================================== report body
  const st = rd.stats, res = rd.result, s = rd.settings;
  const ok = truthy(st) && truthy(res) && res.pli !== null && res.pli !== undefined;
  // Every PLI is a profitability measure: a result above the range is favourable, only a shortfall is adverse.
  const atALP = (t, lo) => t >= lo - 1e-12;
  const position = !ok ? "" : !atALP(res.pli, st.lo) ? "below" : res.pli > st.hi + 1e-12 ? "above" : "within";
  const verdict = !ok ? "Not determinable" : position === "below" ? "Not at arm's length" : "At arm's length";
  const shortfall = position === "below" && MARGIN_PLIS.has(rd.pli) && res.adjustment
    ? ` The indicative adjustment to the median is ${fnum(res.adjustment, 2)} (${rd.tested_unit}), i.e. Rs ${fnum(res.adjustment * rd.unit_factor, 2)} crore.` : "";
  const finding = !ok ? "An arm's length conclusion cannot be drawn as the comparable set or the tested party figures are incomplete."
    : position === "below"
      ? `The tested party's margin is below the lower bound of the arm's length range and is therefore <b>not at arm's length</b>.${shortfall}`
      : `The tested party's margin ${position === "above" ? "exceeds the upper bound of" : "falls within"} the arm's length range. ` +
        `The result is therefore considered to be <b>at arm's length</b> and no transfer pricing adjustment is indicated.`;
  const section = (title, nextH = 70) => heading(title, 0, nextH);
  const sorted = [...(rd.comps || [])].sort((a, b) => ((a.pli === null) - (b.pli === null)) || ((a.pli || 0) - (b.pli || 0)));
  const P = (rd.period_labels || []).slice(0, 2);
  const rangeRows = () => [["Statistic", PLIS[rd.pli]], ["Number of comparables", st.n], ["Minimum", pct(st.min, rd.pli)],
    ["Lower bound of arm's length range", pct(st.lo, rd.pli)], ["Median", pct(st.median, rd.pli)],
    ["Upper bound of arm's length range", pct(st.hi, rd.pli)], ["Maximum", pct(st.max, rd.pli)]];

  section("1. Executive summary", 190);
  para(`This report documents the benchmarking analysis carried out for <b>${rd.tested_name}</b> for the financial year ending ` +
    `${rd.test_period}, to assess whether its profitability is consistent with the arm's length principle.`, ST.body);
  spacer(6);
  tbl([["Particulars", "Result"], ["Tested party", rd.tested_name], ["Profit level indicator", PLIS[rd.pli]],
    ["Comparable companies", rd.comps.length],
    ["Arm's length range", ok ? `${pct(st.lo, rd.pli)} to ${pct(st.hi, rd.pli)}` : "n/a"],
    ["Median", ok ? pct(st.median, rd.pli) : "n/a"], ["Tested party margin", ok ? pct(res.pli, rd.pli) : "n/a"],
    ["Conclusion", verdict]], colw(75, 150), { font: 8.5, arf: 9 });
  para(finding, ST.body);

  section("2. Scope and approach");
  para(`<b>Method.</b> Profitability is tested on a net margin basis under the Transactional Net Margin Method (TNMM), using ${PLIS[rd.pli]} as the profit level indicator.`, ST.body);
  para(`<b>Data.</b> Standalone annual financial data of companies from the CMIE database, for ${s.years.join(", ")}. Comparable margins are computed on the aggregate of the years analysed.`, ST.body);
  para(`<b>Range.</b> ${rangeLabel(rd.method, rd.custom)}.`, ST.body);

  if (truthy(rd.stages)) {
    section("3. Comparable search strategy");
    para(`The search started with ${fnum(rd.stages[0].n_in, 0)} companies and applied the criteria below in sequence, ` +
      `resulting in ${rd.comps.length} comparable companies.`, ST.body);
    spacer(6);
    tbl([["Step", "Criterion", "Parameter", "Screened", "Rejected", "Retained"],
      ...rd.stages.map((x, i) => [i + 1, { p: x.title }, { p: x.param }, fnum(x.n_in, 0), fnum(x.n_rej, 0), fnum(x.n_acc, 0)])],
      colw(14, 98, 76, 24, 24, 24), { font: 7.5, arf: 3 });
  }

  section("4. Arm's length analysis", 110);
  if (sorted.length) {
    para(`Comparable companies, arranged in ascending order of margin (amounts in Rs crore, aggregate of ${rd.years.join(", ")}).`, ST.body);
    spacer(6);
    tbl([["#", "Company", "Operating revenue", "Operating cost", "Operating profit", rd.pli],
      ...sorted.map((c, i) => [i + 1, c.name.slice(0, 60), num(c.sums.orv), num(c.sums.oc), num(c.sums.orv - c.sums.oc), pct(c.pli, rd.pli)])],
      colw(10, 110, 36, 36, 36, 30), { font: 7.5, arf: 2 });
  }
  if (truthy(st)) {
    heading("Arm's length range", 1, 130);
    tbl(rangeRows(), colw(90, 70), { font: 8 });
    if (st.note) para(st.note, ST.small);
  }

  section("5. Tested party margin and conclusion", 130);
  tbl([["Particulars", ...P.map((p) => `FY ${p}`)],
    ...[["Operating revenue", "orv"], ["Operating cost", "oc"], ["Operating profit", "op"]].map(([lab, key]) =>
      [`${lab} (${rd.tested_unit})`, ...P.map((p) => num((((rd.tested_pli || {})[p] || {}).m || {})[key]))]),
    [PLIS[rd.pli], ...P.map((p) => pct(((rd.tested_pli || {})[p] || {}).pli, rd.pli))]],
    [mm(130), ...P.map(() => mm(40))], { font: 8 });
  spacer(6);
  para(finding, ST.body);
  if (truthy(rd.matrix)) {
    heading("Corroborative analysis under other indicators", 1, 90);
    const rows = [["PLI", "Range basis", "Tested party", "Lower", "Median", "Upper", "Conclusion"]];
    for (const m of rd.matrix) for (const rg of m.ranges) {
      const have = m.tested !== null && m.tested !== undefined && rg.lo !== null && rg.lo !== undefined;
      rows.push([m.pli, { p: rg.label }, pct(m.tested, m.pli), pct(rg.lo, m.pli), pct(rg.median, m.pli), pct(rg.hi, m.pli),
        !have ? "n/a" : atALP(m.tested, rg.lo) ? "At arm's length" : "Below range"]);
    }
    tbl(rows, colw(22, 90, 28, 24, 24, 24, 36), { font: 7.5, arf: 2 });
  }
  heading("Basis and limitations", 1, 60);
  para("The analysis relies on the financial statements of the tested party, as reviewed and approved, and on database information " +
    "for the comparable companies, which has not been independently audited. It should be read together with the related party transaction documentation.", ST.body);

  pageBreak();
  if (Object.keys(rd.tested_pl || {}).length || Object.keys(rd.tested_bs || {}).length) {
  section("Annexure A - Tested party financial statements");
  for (const [stmt, data, title] of [["PL", rd.tested_pl, "Statement of Profit and Loss"], ["BS", rd.tested_bs, "Balance Sheet"]]) {
    const rows = [[`${title} (${rd.tested_unit})`, ...P.map((p) => `FY ${p}`)]];
    for (const k of ORDER[stmt]) if (data && data[k] !== undefined) rows.push([LABELS[stmt][k], ...P.map((p) => num((data[k] || {})[p]))]);
    if (rows.length > 1) { tbl(rows, [mm(130), ...P.map(() => mm(40))], { font: 7.5 }); spacer(8); }
  }
  }

  const profiles = (rd.screen_log || []).filter((e) => e.status === "Accepted" && e.profile);
  if (profiles.length) {
    section("Annexure B - Business profiles of comparable companies");
    tbl([["Company", "Business profile"], ...profiles.map((e) => [{ p: e.name }, { p: e.profile.length > 400 ? e.profile.slice(0, 397) + "..." : e.profile }])],
      colw(75, 185), { font: 7.5, arf: 9 });
  }

  if (rd.reviewer) {
    spacer(10);
    heading("Review sign-off", 0, 50);
    const rows = [["Reviewed by", rd.reviewer]];
    if (rd.review_date) rows.push(["Date of review", fmtIsoDate(rd.review_date, true)]);
    tbl([["Particulars", "Details"], ...rows], colw(55, 120), { font: 9, arf: 9 });
  }

  // =========================================================================================== header / footer on every page
  const n = doc.getNumberOfPages();
  for (let p = 1; p <= n; p++) {
    doc.setPage(p);
    doc.setFillColor(...NAVY); doc.rect(0, 0, PW, mm(10), "F");
    doc.setFillColor(...YEL); doc.rect(0, mm(10), PW, mm(0.6), "F");
    setF(9, true, WHITE); doc.text("BenchVerse  |  Transfer Pricing Benchmarking", mm(12), mm(6.6));
    setF(8, false, WHITE); doc.text(sig(rd.tested_name), PW - mm(12), mm(6.6), { align: "right" });
    setF(8, false, hex("#777777"));
    doc.text(`Generated ${nowStamp()} - BenchVerse v${opts.appVersion} - draft for professional review`, mm(12), PH - mm(7));
    doc.text(`Page ${p}`, PW - mm(12), PH - mm(7), { align: "right" });
    if (p > 1) {
      setF(9, false, BLUE);
      doc.text("Back to contents", PW / 2, PH - mm(7), { align: "center" });
      doc.link(PW / 2 - mm(22), PH - mm(10), mm(44), mm(5), { pageNumber: 1 });
    }
  }
  // contents links (page 1)
  doc.setPage(1);
  for (const l of tocLinks) doc.link(l.x, l.y, l.w, l.h, { pageNumber: l.page });
  // outline / bookmarks
  let parent = null;
  for (const [lvl, text, pg] of entries) {
    if (lvl === 0) parent = doc.outline.add(null, sig(text), { pageNumber: pg });
    else doc.outline.add(parent, sig(text), { pageNumber: pg });
  }
  return { doc, entries };
}

/** Build the PDF. Resolves to {bytes, toc:[[level,text,page],...]} and sets rd.pdf_toc. */
export async function buildPdf(rd, { logo = null, fonts = null, appVersion = "1.0.0" } = {}) {
  const opts = { logo, fonts, appVersion };
  const pass1 = render(rd, opts, null);          // pass 1 collects heading pages
  const pass2 = render(rd, opts, pass1.entries); // pass 2 prints the contents with real page numbers
  const toc = pass2.entries.map(([l, t, p]) => [l, t, p]);
  rd.pdf_toc = toc;
  const bytes = new Uint8Array(pass2.doc.output("arraybuffer"));
  return { bytes, toc };
}
