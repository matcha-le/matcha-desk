const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
let pin = sessionStorage.getItem("matcha-pin") || "";
async function api(path, body) {
  const headers = { "Content-Type": "application/json" };
  if (pin) headers["x-admin-pin"] = pin;
  let res = await fetch(path, body ? { method: "POST", headers, body: JSON.stringify(body) } : { headers });
  if (res.status === 401) {
    pin = prompt("This Sprite has a write PIN (MATCHA_PIN). Enter it:") || "";
    sessionStorage.setItem("matcha-pin", pin);
    headers["x-admin-pin"] = pin;
    res = await fetch(path, { method: "POST", headers, body: JSON.stringify(body) });
  }
  return res.json();
}
async function refresh() {
  const s = await api("/api/state");
  $("#complaints").innerHTML = s.complaints.map((c) => `
    <div class="item ${c.status === "done" ? "done" : ""}">
      <span class="tag ${esc(c.priority)}">${esc(c.priority)}</span> <strong>${esc(c.label)}</strong>
      <div>${esc(c.customer)}: ${esc(c.text)}</div>
      <small>Next: ${esc(c.action)}</small>
      <p class="reply">Draft reply: ${esc(c.reply)}</p>
      ${c.status !== "done" ? `<button class="secondary" data-done="${esc(c.id)}">Mark done</button>` : "<small>done</small>"}
    </div>`).join("") || "<p>No tickets. 🎉</p>";
  $("#bounties").innerHTML = s.bounties.map((b) => `
    <div class="item"><span class="tag ${esc(b.verdict)}">${esc(b.verdict)}</span> <strong>${esc(b.title)}</strong>
    <div><small>${esc(b.reason)} Score ${esc(b.score)}</small></div></div>`).join("");
  $("#digest").textContent = s.digest;
  if (s.github) $("#github-out").textContent = `Synced ${s.github.repo} via ${s.github.via} at ${s.github.syncedAt}\n` + s.github.issues.map((i) => `#${i.number} ${i.title}`).join("\n");
  document.querySelectorAll("[data-done]").forEach((btn) => btn.onclick = async () => { await api("/api/complaints/done", { id: btn.dataset.done }); refresh(); });
}
async function connectorBadge() {
  try {
    const c = await (await fetch("/connected?format=json")).json();
    const el = $("#conn-badge");
    if (c.githubReady) { el.textContent = "🐙 GitHub connector: LIVE (zero-key)"; el.classList.add("ok"); }
    else el.textContent = c.gatewaySource ? "Sprite gateway found — attach GitHub connector" : "local demo — deploy to a Sprite to go live";
  } catch { $("#conn-badge").textContent = "connector check failed"; }
}
$("#complaint-form").onsubmit = async (e) => { e.preventDefault(); const f = new FormData(e.target); await api("/api/complaints", { customer: f.get("customer"), text: f.get("text") }); e.target.reset(); refresh(); };
$("#bounty-form").onsubmit = async (e) => { e.preventDefault(); const f = new FormData(e.target); const dl = f.get("deadline"); await api("/api/bounties", { title: f.get("title"), prizeUsd: f.get("prizeUsd"), winners: f.get("winners"), entryFeeUsd: f.get("entryFeeUsd"), effortHours: f.get("effortHours"), deadline: dl ? new Date(dl).toISOString() : null }); e.target.reset(); refresh(); };
$("#github-form").onsubmit = async (e) => { e.preventDefault(); const repo = new FormData(e.target).get("repo"); $("#github-out").textContent = "Syncing through the Sprites Connector gateway…"; const r = await api("/api/github/sync", { repo }); $("#github-out").textContent = JSON.stringify(r, null, 2); refresh(); };
$("#digest-btn").onclick = async () => {
  const repo = document.querySelector("[name=repo]").value;
  if (!confirm(`File today's digest as a new GitHub issue in ${repo}?`)) return;
  const r = await api("/api/github/digest-issue", { repo, confirm: true });
  $("#github-out").textContent = JSON.stringify(r, null, 2);
};
$("#copy-digest").onclick = () => navigator.clipboard.writeText($("#digest").textContent);
refresh(); connectorBadge();
