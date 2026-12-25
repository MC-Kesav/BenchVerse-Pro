// Small helpers that reproduce Python formatting semantics used throughout the original BenchVerse code.

/** Python f"{x:,.{d}f}" */
export function fnum(x, d = 2) {
  if (x === null || x === undefined || Number.isNaN(x)) return "";
  const neg = x < 0 || Object.is(x, -0) && false;
  let s = Math.abs(x).toFixed(d);
  let [i, f] = s.split(".");
  i = i.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const out = f !== undefined ? `${i}.${f}` : i;
  // python prints "-0.00" for tiny negatives; mimic (toFixed of abs loses sign so re-add when original rounds to a negative zero)
  return (x < 0) ? "-" + out : out;
}

/** Python f"{x:g}" (general format, 6 significant digits, trailing zeros stripped). */
export function fg(x) {
  if (x === null || x === undefined) return "";
  if (x === 0) return "0";
  let s = Number(x).toPrecision(6);
  if (s.includes("e")) {
    let [m, e] = s.split("e");
    if (m.includes(".")) m = m.replace(/0+$/, "").replace(/\.$/, "");
    const sign = e[0] === "-" ? "-" : "+";
    let digits = e.replace(/^[+-]/, "");
    if (digits.length < 2) digits = "0" + digits;
    return `${m}e${sign}${digits}`;
  }
  if (s.includes(".")) s = s.replace(/0+$/, "").replace(/\.$/, "");
  return s;
}

/** Spreadsheet column letter, 1-based (openpyxl get_column_letter). */
export function L(n) {
  let s = "";
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

export const MONTHS_ABBR = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const MONTHS_FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const p2 = (n) => String(n).padStart(2, "0");
/** strftime("%d %b %Y %H:%M") */
export function nowStamp(d = new Date()) {
  return `${p2(d.getDate())} ${MONTHS_ABBR[d.getMonth()]} ${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}
/** ISO date (yyyy-mm-dd) -> "13 Dec 2026" (abbr) or "13 December 2026" (full); returns the input if it cannot be parsed. */
export function fmtIsoDate(iso, full = false) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  if (!m) return iso || "";
  const mo = parseInt(m[2], 10) - 1;
  return `${m[3]} ${(full ? MONTHS_FULL : MONTHS_ABBR)[mo]} ${m[1]}`;
}
export function todayISO(d = new Date()) {
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
}
/** Python's sorted(set) / Counter helpers */
export function counter(arr) {
  const m = new Map();
  for (const x of arr) m.set(x, (m.get(x) || 0) + 1);
  return m;
}
/** Counter.most_common(n): stable by first-insertion order for ties (like CPython). */
export function mostCommon(map, n) {
  return [...map.entries()].map((e, i) => [e, i]).sort((a, b) => b[0][1] - a[0][1] || a[1] - b[1]).slice(0, n).map((x) => x[0]);
}
/** Python round-half-even to d decimals (used where Python's round() matters). */
export function pyRound(x, d = 0) {
  const f = 10 ** d; const y = x * f; const r = Math.round(y);
  if (Math.abs(y % 1) === 0.5) return (r % 2 === 0 ? r : r - 1) / f;
  return r / f;
}
