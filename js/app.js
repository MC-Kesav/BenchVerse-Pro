import { AppState } from "./state.js";
import { AppConfig } from "./config.js";
import { h, icon, setTip } from "./ui/widgets.js";
import { DashboardPage } from "./ui/page_dashboard.js";
import { UploadPage } from "./ui/page_upload.js";
import { ProcessPage } from "./ui/page_process.js";
import { ReviewPage } from "./ui/page_review.js";
import { TrailPage } from "./ui/page_trail.js";
import { PreviewPage } from "./ui/page_preview.js";
import { ExportPage } from "./ui/page_export.js";

import { AdminPage } from "./ui/page_admin.js";
import { requireAuth, signOut, watchAccess, logEvent } from "./auth/auth.js";

export const APP_NAME = "BenchVerse", VERSION = "1.0.0";
const NAV = [["Dashboard", "dashboard"], ["Upload", "upload"], ["Process", "process"], ["Review", "review"], ["Search Trail", "trail"], ["Preview", "preview"], ["Export", "export"]];

async function main() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
  const { profile, offline } = await requireAuth();
  const admin = profile.role === "admin" && !offline;
  watchAccess(profile.email);
  const cfg = AppConfig.load(); await cfg.restoreDir();
  const s = new AppState(cfg); window.bv = s;
  const dash = new DashboardPage(s, (i) => go(i)), upload = new UploadPage(s), proc = new ProcessPage(s), review = new ReviewPage(s), trail = new TrailPage(s), preview = new PreviewPage(s, VERSION), exp = new ExportPage(s, VERSION);
  const pages = [dash, upload, proc, review, trail, preview, exp];
  const nav = [...NAV]; if (admin) { pages.push(new AdminPage(profile)); nav.push(["Admin", "review"]); }
  const side = document.getElementById("sidebar"), stack = document.getElementById("stack"), status = document.getElementById("status");
  side.append(h("img.logo", { src: "assets/logo.png", alt: "BenchVerse" }), h("div.navSection", "WORKSPACE"));
  const btns = nav.map(([t, ic], i) => { const b = h("button.nav", { type: "button", onclick: () => go(i) }, icon(ic, "#FFFFFF", 22), h("span", t)); side.append(b); return b; });
  side.append(h("div.user", h("span", (profile.full_name || profile.email) + (offline ? " (offline)" : "")), h("button.btn", { type: "button", onclick: signOut }, "Sign out")), h("div.ver", `v${VERSION}`));
  let logged = 0; s.listeners.push(() => { for (const x of s.activity.slice(logged)) if (x.includes("Exported ")) logEvent("export", x.slice(7)); logged = s.activity.length; });
  pages.forEach((p) => stack.append(p.el));
  let cur = 0;
  function go(i) {
    cur = i; btns.forEach((b, k) => b.classList.toggle("checked", k === i)); pages.forEach((p, k) => p.el.classList.toggle("active", k === i));
    refreshAll(); if (pages[i].onShow) pages[i].onShow(); if (pages[i] === preview) preview.rebuild(false);
  }
  function refreshAll() {
    pages.forEach((p, k) => { if (k === cur || k === 0) p.refresh(); });
    const c = s.counts(); status.textContent = `${s.files.length} files  |  ${Object.keys(s.companies).length.toLocaleString("en-US")} companies  |  ${c.accepted} accepted comparables`;
  }
  let t = null; s.listeners.push(() => { clearTimeout(t); t = setTimeout(refreshAll, 0); });
  status.textContent = "Ready"; go(0);
  window.addEventListener("beforeunload", (e) => { if (s.files.length) { e.preventDefault(); e.returnValue = ""; } });
  window.__go = go;
}
main();
