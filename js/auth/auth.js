import { SUPABASE_URL as URL_, SUPABASE_KEY as KEY, OFFLINE_DAYS } from "./config.js";
import { h } from "../ui/widgets.js";
const SS = "bv.session", VAULT = "bv.vault.";
let session = null;
const enc = new TextEncoder();
const b64 = (a) => btoa(String.fromCharCode(...new Uint8Array(a)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const derive = async (pw, salt) => crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" },
  await crypto.subtle.importKey("raw", enc.encode(pw), "PBKDF2", false, ["deriveKey"]), { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);

async function call(path, { method = "GET", body, token } = {}) {
  const r = await fetch(URL_ + path, { method, body: body && JSON.stringify(body), signal: AbortSignal.timeout(10000),
    headers: { apikey: KEY, "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) } });
  const t = await r.text(), d = t ? JSON.parse(t) : null;
  if (!r.ok) { const e = new Error(d?.msg || d?.error_description || d?.message || r.statusText); e.status = r.status; throw e; }
  return d;
}
function keep(s) { session = { access: s.access_token, refresh: s.refresh_token, exp: Date.now() + s.expires_in * 1000, uid: s.user.id }; sessionStorage.setItem(SS, JSON.stringify(session)); }
/** authenticated request; RLS on the server decides what it returns */
export async function api(path, opts = {}) {
  if (!session) throw new Error("Offline session: sign in online first");
  if (Date.now() > session.exp - 60000) keep(await call("/auth/v1/token?grant_type=refresh_token", { method: "POST", body: { refresh_token: session.refresh } }));
  return call(path, { ...opts, token: session.access });
}
const profile = async () => (await api(`/rest/v1/profiles?id=eq.${session.uid}&select=*`))[0];
export const logEvent = (action, detail = "") => session && api("/rest/v1/audit_log", { method: "POST", body: { action, detail } }).catch(() => {});

function blocked(p, email) {
  if (p?.status === "active") return "";
  localStorage.removeItem(VAULT + email); sessionStorage.removeItem(SS); session = null;
  return p?.status === "pending" ? "Your account is waiting for admin approval." : "Your account is disabled. Contact your admin.";
}
async function saveVault(email, pw, p) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await derive(pw, salt), enc.encode(JSON.stringify({ p, at: Date.now() })));
  localStorage.setItem(VAULT + email, JSON.stringify({ salt: b64(salt), iv: b64(iv), data: b64(data), fails: 0 }));
}
async function unlock(email, pw) {
  const v = JSON.parse(localStorage.getItem(VAULT + email) || "null");
  if (!v) throw new Error("No offline access for this email on this device. Connect and sign in once.");
  if (v.fails >= 5) throw new Error("Too many wrong attempts. Sign in online to unlock.");
  let o;
  try { o = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(v.iv) }, await derive(pw, unb64(v.salt)), unb64(v.data)))); }
  catch { v.fails++; localStorage.setItem(VAULT + email, JSON.stringify(v)); throw new Error("Wrong password."); }
  if (Date.now() - o.at > OFFLINE_DAYS * 864e5) throw new Error("Offline access expired. Connect and sign in again.");
  return o.p;
}
export function signOut() { if (session) call("/auth/v1/logout?scope=local", { method: "POST", token: session.access }).catch(() => {}); sessionStorage.removeItem(SS); location.reload(); }

/** Handles Supabase email recovery links and securely sets a new password. */
async function handleRecovery() {
  const params = new URLSearchParams(location.hash.replace(/^#/, ""));
  if (params.get("type") !== "recovery" || !params.get("access_token")) return null;
  const access = params.get("access_token"), refresh = params.get("refresh_token") || "";
  const expires = Number(params.get("expires_in") || 3600);
  history.replaceState(null, "", location.pathname + location.search);
  let user;
  try { user = await call("/auth/v1/user", { token: access }); }
  catch {
    document.body.append(h("div.auth", h("div.authCard", h("div.h2", "Recovery link expired"), h("div.muted", "Request a new password recovery email from the sign-in screen."))));
    return new Promise(() => {});
  }
  session = { access, refresh, exp: Date.now() + expires * 1000, uid: user.id };
  sessionStorage.setItem(SS, JSON.stringify(session));
  return new Promise((resolve) => {
    const pw = h("input", { type: "password", placeholder: "New password (at least 8 characters)", required: true, minLength: 8, autocomplete: "new-password" });
    const confirm = h("input", { type: "password", placeholder: "Confirm new password", required: true, minLength: 8, autocomplete: "new-password" });
    const msg = h("div.muted", { role: "status" });
    const go = h("button.btn.primary.tall", { type: "submit" }, "Update password");
    const form = h("form.authCard", h("img", { src: "assets/logo.png", alt: "BenchVerse Pro" }), h("div.h2", "Reset your password"), h("div.muted", "Choose a new password for your BenchVerse Pro account."), pw, confirm, go, msg);
    const box = h("div.auth", form); document.body.append(box);
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (pw.value !== confirm.value) { msg.textContent = "The passwords do not match."; return; }
      go.disabled = true; msg.textContent = "Updating password…";
      try {
        await call("/auth/v1/user", { method: "PUT", body: { password: pw.value }, token: access });
        const p = await profile();
        if (p?.status !== "active") {
          sessionStorage.removeItem(SS); session = null;
          msg.textContent = p?.status === "pending" ? "Password updated. Your account is awaiting administrator approval." : "Password updated, but your account is disabled. Contact your administrator.";
          go.disabled = true;
          return;
        }
        await saveVault(p.email, pw.value, p);
        await logEvent("password_reset");
        box.remove(); resolve({ profile: p, offline: false });
      } catch (err) { msg.textContent = err.message || "Unable to update password. Request a new recovery link."; }
      finally { go.disabled = false; }
    };
  });
}

/** resolves with {profile, offline} once the user is allowed in */
export async function requireAuth() {
  if (!URL_ || !KEY) { document.body.append(h("div.auth", h("div.authCard", h("div.h2", "Setup needed"), h("div.muted", "Add your Supabase URL and publishable key in js/auth/config.js. See SETUP.md.")))); return new Promise(() => {}); }
  const recovered = await handleRecovery(); if (recovered) return recovered;
  try { session = JSON.parse(sessionStorage.getItem(SS)); if (session) { const p = await profile(); if (p?.status === "active") return { profile: p, offline: false }; session = null; } } catch { session = null; }
  return new Promise((done) => {
    let signup = false, recovering = false;
    const name = h("input", { type: "text", placeholder: "Full name", autocomplete: "name" }), email = h("input", { type: "email", placeholder: "Email", required: true, autocomplete: "username" });
    const pw = h("input", { type: "password", placeholder: "Password", required: true, minLength: 8, autocomplete: "current-password" });
    const msg = h("div.muted", { role: "status" }), go = h("button.btn.primary.tall", { type: "submit" }, "Sign in"), sw = h("button.btn.tall", { type: "button" }, "Create an account"), forgot = h("button.btn.tall", { type: "button" }, "Forgot password?");
    name.style.display = "none";
    sw.onclick = () => { signup = !signup; recovering = false; name.style.display = signup ? "" : "none"; pw.style.display = ""; forgot.style.display = ""; go.textContent = signup ? "Create account" : "Sign in"; sw.textContent = signup ? "Back to sign in" : "Create an account"; msg.textContent = ""; };
    forgot.onclick = () => { recovering = !recovering; signup = false; name.style.display = "none"; pw.style.display = recovering ? "none" : ""; sw.style.display = recovering ? "none" : ""; go.textContent = recovering ? "Send recovery email" : "Sign in"; forgot.textContent = recovering ? "Back to sign in" : "Forgot password?"; msg.textContent = ""; };
    const form = h("form.authCard", h("img", { src: "assets/logo.png", alt: "BenchVerse Pro" }), name, email, pw, go, sw, forgot, msg);
    const box = h("div.auth", form); document.body.append(box);
    const enter = (p, offline) => { box.remove(); done({ profile: p, offline }); };
    form.onsubmit = async (e) => {
      e.preventDefault(); go.disabled = true; msg.textContent = "Checking…";
      const mail = email.value.trim().toLowerCase(), body = { email: mail, password: pw.value };
      try {
        if (recovering) {
          await call("/auth/v1/recover?redirect_to=" + encodeURIComponent(location.origin + location.pathname), { method: "POST", body: { email: mail } });
          msg.textContent = "If an account exists for this email, a password recovery link has been sent. Check your inbox and spam folder.";
        } else if (signup) {
          await call("/auth/v1/signup?redirect_to=" + encodeURIComponent(location.origin + location.pathname), { method: "POST", body: { ...body, data: { full_name: name.value.trim() } } });
          msg.textContent = "Account created. Confirm your email if asked, then wait for admin approval.";
        } else {
          keep(await call("/auth/v1/token?grant_type=password", { method: "POST", body }));
          const p = await profile(), no = blocked(p, mail);
          if (no) msg.textContent = no; else { await saveVault(mail, pw.value, p); logEvent("sign_in"); enter(p, false); }
        }
      } catch (err) {
        if (err.status && err.status < 500) msg.textContent = err.message;
        else try { session = null; sessionStorage.removeItem(SS); enter(await unlock(mail, pw.value), true); } catch (x) { msg.textContent = x.message; }
      } finally { go.disabled = false; }
    };
  });
}
/** re-checks approval while the app is open */
export function watchAccess(email) {
  const check = async () => { if (!session || !navigator.onLine) return; try { if (blocked(await profile(), email)) location.reload(); } catch { /* network */ } };
  setInterval(check, 300000); addEventListener("online", check);
}
