import { api } from "../auth/auth.js";
import { h, btn, pageHeader, table, ask } from "./widgets.js";
export class AdminPage {
  constructor(me) {
    this.me = me; this.el = h("div.page.scrolly#page-admin");
    this.users = table(["Name", "Email", "Role", "Status", "Actions"]); this.logs = table(["When", "User", "Action", "Detail"]); this.msg = h("div.muted");
    this.el.append(pageHeader("Admin", "Approve users, set roles and review activity"), this.msg, this.users.wrap, h("div.h2", "Recent activity"), this.logs.wrap);
  }
  refresh() {}
  async onShow() {
    try {
      const [us, lg] = await Promise.all([api("/rest/v1/profiles?select=*&order=created_at.desc"), api("/rest/v1/audit_log?select=*&order=created_at.desc&limit=100")]);
      const who = Object.fromEntries(us.map((u) => [u.id, u.email]));
      this.users.tbody.replaceChildren(...us.map((u) => h("tr", h("td", u.full_name || ""), h("td", u.email), h("td", u.role), h("td", u.status), h("td", u.id === this.me.id ? "You" : h("div.acts",
        btn(u.status === "active" ? "Disable" : "Approve", u.status === "active" ? "bad" : "good", null, "#fff", () => this.set(u, u.role, u.status === "active" ? "disabled" : "active")),
        btn(u.role === "admin" ? "Remove admin" : "Make admin", "", null, "#fff", () => this.set(u, u.role === "admin" ? "user" : "admin", u.status)))))));
      this.logs.tbody.replaceChildren(...lg.map((l) => h("tr", h("td", new Date(l.created_at).toLocaleString()), h("td", who[l.user_id] || l.user_id), h("td", l.action), h("td", l.detail))));
      this.msg.textContent = "";
    } catch (e) { this.msg.textContent = e.message; }
  }
  async set(u, role, status) {
    if (!(await ask({ heading: `Set ${u.email} to ${role}, ${status}?`, yes: "Save" }))) return;
    try { await api("/rest/v1/rpc/admin_set_user", { method: "POST", body: { target: u.id, new_role: role, new_status: status } }); await this.onShow(); } catch (e) { this.msg.textContent = e.message; }
  }
}
