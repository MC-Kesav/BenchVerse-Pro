import { C, iconSvg } from "./theme.js";

/** hyperscript: h("div.card#id", {onclick, class, style:{}, html}, ...children) */
export function h(tag, attrs, ...kids) {
  const m = /^([a-z0-9]+)((?:[.#][\w-]+)*)$/i.exec(tag);
  const el = document.createElement(m ? m[1] : tag);
  if (m && m[2]) for (const t of m[2].match(/[.#][\w-]+/g)) t[0] === "." ? el.classList.add(t.slice(1)) : (el.id = t.slice(1));
  if (attrs && (typeof attrs !== "object" || attrs instanceof Node || Array.isArray(attrs))) { kids.unshift(attrs); attrs = null; }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") v.split(" ").filter(Boolean).forEach((c) => el.classList.add(c));
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (k === "html") el.innerHTML = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== "list") { try { el[k] = v; } catch { el.setAttribute(k, v); } }
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat(Infinity)) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}
export const icon = (name, color = "#fff", size = 22) => { const t = document.createElement("span"); t.style.display = "inline-flex"; t.innerHTML = iconSvg(name, color, size); return t.firstChild; };

export function btn(text, kind = "", iconName = null, iconColor = "#FFFFFF", onclick = null) {
  const b = h("button.btn" + (kind ? "." + kind : ""), { type: "button" });
  if (iconName) b.append(icon(iconName, kind === "accent" ? "#1A1400" : iconColor, 18));
  if (text) b.append(document.createTextNode(text));
  if (onclick) b.addEventListener("click", onclick);
  return b;
}
export function card(title = "", accent = false) {
  const c = h("div.card" + (accent ? ".accent" : ""));
  if (title) c.append(h("div.h2", title));
  return c;
}
export function kpi(title, color) {
  const t = h("div.t", title), v = h("div.v", "0"), s = h("div.s", "");
  const el = h("div.kpi", h("div.bar", { style: { background: color } }), t, v, s);
  el.set = (val, sub = "") => { v.textContent = String(val); s.textContent = sub; };
  return el;
}
export function pageHeader(title, subtitle) {
  return h("div.pageHeader", h("div.h1", title), h("div.sub", subtitle));
}
export function check(label, checked = false, onchange = null) {
  const i = h("input", { type: "checkbox", checked });
  if (onchange) i.addEventListener("change", () => onchange(i.checked));
  const el = h("label.chk", i, h("span", label));
  el.input = i; return el;
}
/** numeric field with suffix (QDoubleSpinBox look). special = text when value is the minimum (0) */
export function numField(val, { min = 0, max = 1e9, step = "any", suffix = "", special = "", decimals = 2 } = {}) {
  const i = h("input", { type: "number", min, max, step, value: (special && val === 0) ? "" : val });
  i.addEventListener("blur", () => { if (i.value === "" && !special) i.value = min; });
  const w = h("div.numwrap", i);
  if (suffix) w.append(h("span.suf", suffix.trim()));
  if (special) { i.placeholder = special; i.addEventListener("input", () => {}); }
  w.input = i; w.special = special;
  Object.defineProperty(w, "value", { get: () => { const v = parseFloat(i.value); return Number.isFinite(v) ? Math.min(Math.max(v, min), max) : 0; }, set: (v) => { i.value = (special && v === 0) ? "" : v; } });
  return w;
}
export function select(options, value) {
  const s = h("select", options.map(([v, l]) => h("option", { value: v }, l)));
  if (value !== undefined) s.value = value;
  return s;
}
export function formRow(form, label, field) { form.append(h("label", label), field); }

// ------------------------------------------------------------------ modal dialog (ask)
export function ask({ title = "", heading, body = "", bullets = [], yes = "Continue", no = "Cancel", icon: ic = "check", danger = false, info = false }) {
  return new Promise((resolve) => {
    const col = danger ? C.red : C.blue;
    const done = (v) => { ov.remove(); document.removeEventListener("keydown", key); resolve(v); };
    const key = (e) => { if (e.key === "Escape") done(false); if (e.key === "Enter") done(true); };
    const bY = btn(yes, danger ? "bad" : "primary", null, "#fff", () => done(true));
    const btns = h("div.btns", info ? null : btn(no, "", null, "#fff", () => done(false)), bY);
    const ov = h("div.overlay", { onmousedown: (e) => { if (e.target === ov) done(false); } },
      h("div.dialog", { role: "dialog", "aria-label": title },
        h("div.top",
          h("div.ic", { style: { border: `1px solid ${col}` } }, icon(danger ? "x" : ic, col, 30)),
          h("div.body", { style: { flex: 1 } }, h("div.h2", heading), body ? h("div.muted", body) : null, ...bullets.map((t) => h("div", "•  " + t)))),
        btns));
    document.body.append(ov); document.addEventListener("keydown", key); bY.focus();
  });
}

// ------------------------------------------------------------------ tooltips (title attr replacement, same look as QToolTip)
let tipEl = null;
export function setTip(el, text) { el.addEventListener("mouseenter", (e) => { tipEl?.remove(); tipEl = h("div.tip", text); document.body.append(tipEl); pos(e); }); el.addEventListener("mousemove", pos); el.addEventListener("mouseleave", () => { tipEl?.remove(); tipEl = null; }); function pos(e) { if (tipEl) { tipEl.style.left = Math.min(e.clientX + 14, innerWidth - 540) + "px"; tipEl.style.top = e.clientY + 16 + "px"; } } }

// ------------------------------------------------------------------ canvas widgets
function fitCanvas(cv, minH) {
  const dpr = window.devicePixelRatio || 1;
  const w = cv.clientWidth, hgt = cv.clientHeight || minH;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(hgt * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(hgt * dpr); }
  const g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, hgt);
  return [g, w, hgt];
}
const FONT = (px) => `${px}px 'Segoe UI','Segoe UI Variable','Inter',Arial,sans-serif`;
function rr(g, x, y, w, hh, r) { r = Math.min(r, w / 2, hh / 2); g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + hh, r); g.arcTo(x + w, y + hh, x, y + hh, r); g.arcTo(x, y + hh, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

export class RangeChart {
  constructor(minH = 300) { this.el = h("canvas", { style: { width: "100%", height: minH + "px", flex: "1", minHeight: minH + "px" } }); this.data = null; this.minH = minH; new ResizeObserver(() => this.draw()).observe(this.el); }
  setData(d) { this.data = d; this.draw(); }
  draw() {
    const cv = this.el; if (!cv.clientWidth) return;
    const [g, w, hgt] = fitCanvas(cv, this.minH), d = this.data;
    g.font = FONT(12);
    if (!d || !d.values || !d.values.length) { g.fillStyle = C.muted; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("Accept comparables in the Review tab to see the arm's length range here", w / 2, hgt / 2); return; }
    const vals = [...d.values].sort((a, b) => a - b), n = vals.length;
    const cap = n > 5 ? vals[Math.floor(0.95 * (n - 1))] : Math.max(...vals);
    const vmax = (Math.max(cap, d.tested || 0, d.hi) * 1.15) || 1, vmin = Math.min(0, vals[0], d.lo);
    const left = 52, right = 14, top = 14, bottom = 26, pw = w - left - right, ph = hgt - top - bottom;
    const y = (v) => { v = Math.max(Math.min(v, vmax), vmin); return top + ph * (1 - (v - vmin) / (vmax - vmin)); };
    const fmt = d.ratio ? (v) => v.toFixed(2) : (v) => `${(v * 100).toFixed(0)}%`;
    g.lineWidth = 1;
    for (let i = 0; i < 5; i++) {
      const v = vmin + (vmax - vmin) * i / 4, yy = Math.round(y(v)) + 0.5;
      g.strokeStyle = "#1B2740"; g.beginPath(); g.moveTo(left, yy); g.lineTo(w - right, yy); g.stroke();
      g.fillStyle = C.muted; g.textAlign = "right"; g.textBaseline = "middle"; g.fillText(fmt(v), left - 6, yy);
    }
    g.fillStyle = "rgba(255,193,7,0.176)"; g.fillRect(left, y(d.hi), pw, Math.max(2, y(d.lo) - y(d.hi)));
    const bw = pw / n, zero = y(0);
    vals.forEach((v, i) => {
      g.fillStyle = d.lo <= v && v <= d.hi ? C.yellow : C.blue;
      const yy = y(v); rr(g, left + i * bw + bw * 0.12, Math.min(yy, zero), Math.max(1.5, bw * 0.76), Math.abs(zero - yy), 2); g.fill();
    });
    g.strokeStyle = "#fff"; g.lineWidth = 1.4; g.setLineDash([6, 4]); g.beginPath(); g.moveTo(left, y(d.median)); g.lineTo(w - right, y(d.median)); g.stroke(); g.setLineDash([]);
    g.fillStyle = "#fff"; g.textAlign = "left"; g.textBaseline = "alphabetic"; g.fillText(`median ${fmt(d.median)}`, left + 6, y(d.median) - 5);
    if (d.tested !== null && d.tested !== undefined) {
      g.strokeStyle = d.within ? C.green : C.red; g.lineWidth = 2.4; g.beginPath(); g.moveTo(left, y(d.tested)); g.lineTo(w - right, y(d.tested)); g.stroke();
      g.fillStyle = "#fff"; g.textAlign = "right"; g.fillText(`tested party ${fmt(d.tested)}`, w - right, y(d.tested) - 5);
    }
    g.fillStyle = C.muted; g.textAlign = "left"; g.fillText(`Yellow = inside ${fmt(d.lo)} - ${fmt(d.hi)} range   |   bars capped at the 95th percentile for readability`, left, hgt - 7);
  }
}

export class FunnelChart {
  constructor(onClick = null) {
    this.rows = []; this.sel = -1; this.onClick = onClick;
    this.el = h("canvas", { style: { width: "100%", height: "260px", flex: "1", minHeight: "260px", cursor: "pointer" } });
    this.el.addEventListener("mousedown", (e) => { if (!this.rows.length || !this.onClick) return; const r = this.el.getBoundingClientRect(); const i = Math.floor((e.clientY - r.top) / (r.height / this.rows.length)); if (i >= 0 && i < this.rows.length) this.onClick(i); });
    new ResizeObserver(() => this.draw()).observe(this.el);
  }
  setRows(rows, sel = -1) { this.rows = rows; this.sel = sel; this.el.style.minHeight = Math.max(260, 44 * rows.length + 20) + "px"; this.draw(); }
  draw() {
    const cv = this.el; if (!cv.clientWidth) return;
    const [g, w, hgt] = fitCanvas(cv, 260); g.font = FONT(12);
    if (!this.rows.length) {
      g.fillStyle = C.muted; g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText("Run the filters on the Process tab", w / 2, hgt / 2 - 9); g.fillText("to see the search funnel", w / 2, hgt / 2 + 9); return;
    }
    const n = this.rows.length, rh = hgt / n, top = Math.max(...this.rows.map((r) => r.evaluated), this.rows[0].evaluated) || 1;
    const labW = 38, numW = 150, bw = w - labW - numW - 8;
    this.rows.forEach((r, i) => {
      const y = i * rh + rh * 0.2, bh = rh * 0.6;
      if (i === this.sel) { g.fillStyle = "rgba(47,155,255,0.11)"; rr(g, 0, i * rh + 2, w, rh - 4, 10); g.fill(); }
      g.fillStyle = C.muted; g.textAlign = "left"; g.textBaseline = "middle"; g.fillText(`C${r.no}`, 8, y + bh / 2);
      g.fillStyle = "#0C172A"; rr(g, labW, y, bw, bh, bh / 2); g.fill();
      const aw = r.accepted ? Math.max(bh, bw * r.accepted / top) : 0;
      if (aw) {
        const gr = g.createLinearGradient(labW, 0, labW + aw, 0);
        gr.addColorStop(0, r.key === "qual" ? "#FFE082" : C.cyan); gr.addColorStop(1, r.key === "qual" ? C.yellow : C.blue);
        g.fillStyle = gr; rr(g, labW, y, aw, bh, bh / 2); g.fill();
      }
      g.fillStyle = C.text; g.fillText(`${r.accepted.toLocaleString("en-US")}  of ${r.evaluated.toLocaleString("en-US")}`, labW + bw + 12, y + bh / 2);
    });
  }
}

/** Build a <table> from headers + rows; opts: {align:[..'r'|'c'|''], cls} -> {wrap, table, tbody} */
export function table(headers, { cls = "" } = {}) {
  const tbody = h("tbody"), thead = h("thead", h("tr", headers.map((t, i) => h("th", t))));
  const t = h("table.tbl" + (cls ? "." + cls : ""), thead, tbody);
  return { wrap: h("div.tblwrap", t), table: t, tbody, thead };
}
export function listBox(cls = "") { return h("div.list" + (cls ? "." + cls : "")); }
export function fmtN(n) { return Number(n).toLocaleString("en-US"); }
