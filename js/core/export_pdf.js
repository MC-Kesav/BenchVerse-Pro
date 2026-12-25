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
  heading("Contents", 0, 0); entries.pop();            // 'Contents' is a plain heading style (hc), not a TOC entry
  para("Click an entry to jump to that page. Every page has a 'Back to contents' link in its footer.", ST.small);
  spacer(6);
  const tocLinks = [];
  {
    let y = S.y;
    const rows = prevToc && prevToc.length ? prevToc : entries.slice(0, 0);
    for (const [lvl, text, pg, ey] of rows) {
      const h = lvl === 0 ? 33 : 20, off = lvl === 0 ? 27 : 15;
      const fs = lvl === 0 ? 14 : 12;
      const st = { fs, bold: lvl === 0, color: lvl === 0 ? NAVY : hex("#333333") };
      doc.setFont(F, st.bold ? "bold" : "normal"); doc.setFontSize(fs); doc.setTextColor(...st.color);
      const x = X0 + (lvl === 0 ? 8 : 30);
      doc.text(sig(text), x, y + off);
      doc.text(String(pg), X0 + XW, y + off, { align: "right" });
      tocLinks.push({ x: X0, y, w: XW, h, page: pg, top: ey });
      y += h;
    }
    S.y = y; S.atTop = false; S.prevAfter = 0;
  }
  pageBreak();

  // =========================================================================================== 1. Conclusion
  const st = rd.stats, res = rd.result;
  heading("1. Conclusion", 0, ST.body.ld * 2 + ST.body.sb);
  if (truthy(st) && truthy(res)) {
    const verdict = res.within ? "WITHIN" : "OUTSIDE";
    let txt = `The tested party's ${PLIS[rd.pli]} for the test period is <b>${pct(res.pli, rd.pli)}</b> against an arm's length range of ` +
      `<b>${pct(st.lo, rd.pli)} - ${pct(st.hi, rd.pli)}</b> (median ${pct(st.median, rd.pli)}, n = ${st.n}). ` +
      `The result is <b>${verdict}</b> the range.`;
    if (!res.within && MARGIN_PLIS.has(rd.pli)) {
      txt += ` Indicative adjustment to the median: ${fnum(res.adjustment, 2)} (${rd.tested_unit}) = Rs ${fnum(res.adjustment * rd.unit_factor, 2)} crore.`;
    }
    para(txt, ST.body);
    spacer(4);
    tbl([["Statistic", "Value"], ["Number of comparables", st.n], ["Minimum", pct(st.min, rd.pli)],
      ["Lower bound", pct(st.lo, rd.pli)], ["Median", pct(st.median, rd.pli)],
      ["Mean", pct(st.mean, rd.pli)], ["Upper bound", pct(st.hi, rd.pli)], ["Maximum", pct(st.max, rd.pli)],
      ["Tested party", pct(res.pli, rd.pli)]], colw(70, 40), { font: 8.5 });
    para(st.note, ST.small);
    if (truthy(rd.matrix)) {
      spacer(6);
      heading("Conclusion under other profit level indicators and arm's length ranges", 1, ST.small.ld + ST.small.sb + 60);
      para("The headline conclusion above uses the PLI and range selected for the study.", ST.small);
      const rows = [["PLI", "Tested party", "Arm's length range", "Lower", "Median", "Upper", "Result", "Adjustment (Rs cr)"]];
      for (const m of rd.matrix) {
        for (const rg of m.ranges) {
          const adj = rg.adjustment;
          rows.push([m.pli, pct(m.tested, m.pli), { p: rg.label }, pct(rg.lo, m.pli), pct(rg.median, m.pli), pct(rg.hi, m.pli),
            rg.within === null || rg.within === undefined ? "n/a" : (rg.within ? "WITHIN" : "OUTSIDE"),
            adj === null || adj === undefined || !MARGIN_PLIS.has(m.pli) ? "-" : fnum(adj * rd.unit_factor, 2)]);
        }
      }
      tbl(rows, colw(22, 26, 80, 22, 22, 22, 24, 36), { font: 7.5, arf: 1 });
    }
  } else {
    para("Insufficient data to compute a range (no accepted comparables or tested-party figures).", ST.body);
  }

  // =========================================================================================== 2. Search methodology
  if (truthy(rd.stages)) {
    const stg = rd.stages;
    const quant = stg.filter((x) => x.key !== "qual");
    const qst = stg.find((x) => x.key === "qual");
    const start = stg[0].n_in;
    heading("2. Search methodology - filters applied and companies selected", 0, ST.body.ld * 2 + ST.body.sb);
    const passedQ = quant.length ? quant[quant.length - 1].n_acc : 0;
    let txt = `The comparable search applied <b>${stg.length} criteria in sequence</b>: <b>${quant.length} quantitative filters</b> and ` +
      `<b>${qst ? 1 : 0} qualitative review</b>. Starting from <b>${fnum(start, 0)}</b> companies in the CMIE database, ` +
      `<b>${fnum(passedQ, 0)}</b> companies passed all quantitative filters`;
    if (qst) txt += `. On the qualitative review of business profiles, <b>${qst.n_acc}</b> were accepted, <b>${qst.n_rej}</b> rejected and <b>${qst.n_pend}</b> were pending`;
    txt += `. The final set used for the benchmarking therefore contains <b>${rd.comps.length}</b> comparable companies.`;
    para(txt, ST.body);
    if (truthy(rd.skipped)) para("Filters available but <b>not applied</b> in this study: " + rd.skipped.join(", ") + ".", ST.body);
    spacer(4);
    const rows = [["#", "Criteria", "Parameter", "Evaluated", "Accepted", "Rejected"]];
    stg.forEach((x, i) => {
      const rj = fnum(x.n_rej, 0) + (x.n_pend ? ` (+${x.n_pend} pending)` : "");
      rows.push([i + 1, { p: x.title }, { p: x.param }, fnum(x.n_in, 0), fnum(x.n_acc, 0), rj]);
    });
    tbl(rows, colw(8, 100, 80, 22, 22, 30), { font: 7.5, arf: 3 });
    spacer(8);
    // funnel bars (ReportLab Drawing 262mm wide)
    const bh = mm(6), gap = mm(2.4), H = stg.length * (bh + gap) + 4;
    const dtop = place(H, 0, 0);
    const top = Math.max(start, 1);
    stg.forEach((x, i) => {
      const ry = dtop + gap + i * (bh + gap);
      const w = Math.max(mm(1.2), mm(150) * x.n_acc / top);
      setF(9, false, hex("#333333"));
      doc.text(`Criteria ${i + 1}`, X0, ry + bh - mm(1.6));
      doc.setFillColor(...hex("#EEF3FA")); doc.rect(X0 + mm(26), ry, mm(150), bh, "F");
      doc.setFillColor(...(x.key === "qual" ? YEL : BLUE)); doc.rect(X0 + mm(26), ry, w, bh, "F");
      setF(9, false, BLACK);
      doc.text(`${fnum(x.n_acc, 0)} accepted of ${fnum(x.n_in, 0)}`, X0 + mm(26) + mm(152), ry + bh - mm(1.6));
    });
    const rr = [["Criteria", "Most common rejection reasons (companies)"]];
    stg.forEach((x, i) => {
      const c = counter(x.rows.filter((r) => r.status === "Rejected" && r.reason).map((r) =>
        r.reason.replace(/\d[\d,]*\.\d+/g, "#").replace(/\b\d+ of \d+\b/g, "N of M")));
      if (c.size) rr.push([`Criteria ${i + 1}`, { p: mostCommon(c, 2).map(([k, v]) => `${k} (${fnum(v, 0)})`).join("; ").slice(0, 260) }]);
    });
    if (rr.length > 1) { spacer(6); tbl(rr, colw(26, 230), { font: 7.5, arf: 9 }); }
    para("The complete company-by-company workings for every criterion are in the Excel workbook (sheets 'Search Criteria', " +
      "'Control Sheet' and annexures A1 onwards).", ST.small);
  }

  // =========================================================================================== 3. Tested party
  pageBreak();
  heading("3. Tested party - approved Schedule III figures", 0, 60);
  const P = (rd.period_labels || []).slice(0, 2);
  for (const [stmt, data, title] of [["PL", rd.tested_pl, "Statement of Profit and Loss"], ["BS", rd.tested_bs, "Balance Sheet"]]) {
    const rows = [[`${title} (${rd.tested_unit})`, ...P.map((p) => `FY ${p}`)]];
    for (const k of ORDER[stmt]) if (data && data[k] !== undefined) rows.push([LABELS[stmt][k], ...P.map((p) => num((data[k] || {})[p]))]);
    if (rows.length > 1) { tbl(rows, [mm(130), ...P.map(() => mm(38))], { font: 7.5 }); spacer(6); }
  }
  const ops = [["Benchmarking field", ...P.map((p) => `FY ${p}`)]];
  for (const [lab, key] of [["Operating revenue", "orv"], ["Operating cost", "oc"], ["Operating profit", "op"]]) {
    ops.push([lab, ...P.map((p) => num((((rd.tested_pli || {})[p] || {}).m || {})[key]))]);
  }
  ops.push([PLIS[rd.pli], ...P.map((p) => pct(((rd.tested_pli || {})[p] || {}).pli, rd.pli))]);
  tbl(ops, [mm(130), ...P.map(() => mm(38))], { font: 8 });

  // =========================================================================================== 4. Comparables
  pageBreak();
  heading(`4. Accepted comparables (${rd.comps.length}) - Rs crore, aggregate of ${rd.years.join(", ")}`, 0, 60);
  {
    const rows = [["#", "Company", sig("Σ Op. revenue"), sig("Σ Op. cost"), sig("Σ Op. profit"), rd.pli]];
    const sorted = [...rd.comps].sort((a, b) => ((a.pli === null) - (b.pli === null)) || ((a.pli || 0) - (b.pli || 0)));
    sorted.forEach((c, i) => {
      const s = c.sums;
      rows.push([i + 1, c.name.slice(0, 60), num(s.orv), num(s.oc), num(s.orv - s.oc), pct(c.pli, rd.pli)]);
    });
    tbl(rows, colw(10, 110, 36, 36, 36, 30), { font: 7.5, arf: 2 });
  }

  // =========================================================================================== 5. Company status
  pageBreak();
  heading("5. Company status summary", 0, 60);
  const cnt = counter((rd.screen_log || []).map((e) => e.status));
  const cg = (k) => cnt.get(k) || 0;
  tbl([["Stage", "Companies"], ["Companies in database", (rd.screen_log || []).length],
    ["Rejected - quantitative filters", cg("Rejected - Quantitative")], ["Rejected - qualitative review", cg("Rejected - Qualitative")],
    ["Pending qualitative review", cg("Pending review")], ["Accepted", cg("Accepted")]], colw(90, 30), { font: 8.5 });
  const reasons = new Map();
  for (const e of rd.screen_log || []) {
    if (e.status === "Rejected - Quantitative" && e.reason) {
      const k = e.reason.split(";")[0].split(" (")[0].slice(0, 70);
      reasons.set(k, (reasons.get(k) || 0) + 1);
    }
  }
  if (reasons.size) {
    heading("Most frequent first-listed quantitative rejection reasons", 1, 60);
    tbl([["Reason", "Companies"], ...mostCommon(reasons, 12).map(([k, v]) => [k, v])], colw(150, 30), { font: 8 });
  }
  const qual = (rd.screen_log || []).filter((e) => (e.status === "Accepted" || e.status === "Rejected - Qualitative") && (e.profile || e.reason));
  if (qual.length) {
    heading("Qualitative review decisions", 1, 60);
    const rows = [["Company", "Decision", "Business profile / remarks"]];
    for (const e of qual.slice(0, 150)) {
      const txt = (e.profile || "").slice(0, 400) + (e.reason ? "  [Remarks: " + e.reason + "]" : "");
      rows.push([{ p: e.name }, e.status, { p: txt }]);
    }
    tbl(rows, colw(70, 38, 150), { font: 7.5, arf: 9 });
  }

  // =========================================================================================== 6. Method
  heading("6. Method and assumptions", 0, ST.body.ld + ST.body.sb);
  const s = rd.settings;
  for (const t of [
    `Comparable data: CMIE standardised annual financials (standalone), Rs crore; years analysed: ${s.years.join(", ")}.`,
    "Operating revenue = income from non-financial operations; operating cost = CMIE total expenses less tax provision less financial-services expenses.",
    "Tested party: operating revenue = revenue from operations; operating cost = total expenses less finance costs (Schedule III).",
    `Filters: min avg. revenue Rs ${fg(s.min_turnover)} cr; RPT cap ${fg(s.max_rpt_pct)}%; operating loss in ${s.loss_years_n || "n/a"}+ years rejected; ` +
      `financial income cap ${fg(s.max_fin_income_pct)}%; excluded name keywords: ${s.name_exclude || "-"}.`,
    `Range: ${rangeLabel(rd.method, rd.custom)}.`,
    "This is a draft analysis; it must be reviewed by a qualified professional before being relied upon.",
  ]) para("• " + t, ST.body);

  // =========================================================================================== 7. Sign-off
  if (rd.reviewer) {
    const dtxt = rd.review_date ? fmtIsoDate(rd.review_date, true) : "";
    heading("7. Review sign-off", 0, 60);
    const rows = [["Reviewed by", rd.reviewer]];
    if (dtxt) rows.push(["Date of review", dtxt]);
    const widths = colw(55, 120);
    const total = widths[0] + widths[1];
    const left = X0 + (XW - total) / 2;
    const sy = S.y + gapFor(0);
    doc.setLineHeightFactor(12 / 12.5);
    autoTable({
      body: rows.map((r) => r.map((c) => ({ content: c }))), startY: sy, tableWidth: total,
      margin: { top: TOP, bottom: PH - BOT, left, right: PW - left - total }, theme: "plain",
      styles: { font: F, fontSize: 12.5, cellPadding: { top: 7, bottom: 7, left: 6, right: 6 }, lineColor: GRID, lineWidth: 0.25, valign: "middle", textColor: BLACK },
      columnStyles: { 0: { cellWidth: widths[0], fontStyle: "bold", fillColor: ZEBRA }, 1: { cellWidth: widths[1] } },
    });
    const fy = doc.lastAutoTable.finalY;
    doc.setLineHeightFactor(1.2);
    doc.setDrawColor(...NAVY); doc.setLineWidth(0.6);          // outer box 0.6pt NAVY
    doc.rect(left, sy, total, fy - sy);
    S.y = fy;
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
