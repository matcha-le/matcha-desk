// Matcha Desk — a personal agent for a small ISP operator who also hunts
// free bounties. Runs on one Fly.io Sprite, Node stdlib only, $0 idle.
// GitHub (and optionally Box) are called ONLY through Sprites Connectors:
// the gateway attaches the credential, this process never holds a key.
import http from "node:http";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { classifyComplaint, rankBounties, normalizeGatewayList, findConnector, zeroKeyAudit, buildDigest, SEED } from "./lib/agent.mjs";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.MATCHA_DATA_DIR || path.join(ROOT, "data");
const STATE_FILE = path.join(DATA_DIR, "state.json");
const PORT = Number(process.env.PORT) || 8080;
const PIN = process.env.MATCHA_PIN || ""; // optional write gate for the public Sprite URL

// Sprites 2 gateway first, Sprites 1 as fallback (per Fly docs).
const GATEWAY_LIST_URLS = process.env.SPRITES_GATEWAY_LIST_URL
  ? [process.env.SPRITES_GATEWAY_LIST_URL]
  : ["http://sprite.internal/v1/gateway/list", "https://api.sprites.dev/v1/gateway/list"];

let state = { complaints: [], bounties: [], github: null, seeded: false };

async function loadState() {
  try {
    if (existsSync(STATE_FILE)) state = { ...state, ...JSON.parse(await readFile(STATE_FILE, "utf8")) };
  } catch { /* start fresh rather than crash the agent */ }
  if (!state.seeded) seed();
}
function seed() {
  state.complaints = SEED.complaints.map((c, i) => ({ id: `c${i + 1}`, ...c, ...classifyComplaint(c.text), status: "open", at: new Date().toISOString() }));
  state.bounties = SEED.bounties.map((b, i) => ({ id: `b${i + 1}`, ...b }));
  state.seeded = true;
}
async function saveState() {
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(STATE_FILE, JSON.stringify(state, null, 2));
}

async function fetchJson(url, opts = {}, timeoutMs = 4000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...opts, signal: ctrl.signal, headers: { Accept: "application/json", "User-Agent": "matcha-desk-hackmas", ...(opts.headers || {}) } });
    const text = await res.text();
    let body = null;
    try { body = JSON.parse(text); } catch { body = { raw: text.slice(0, 500) }; }
    return { ok: res.ok, status: res.status, body };
  } finally { clearTimeout(t); }
}

// Discover connectors from inside the Sprite. Outside a Sprite this fails
// honestly and we say so — we never fake a "connected" state.
async function discoverConnectors() {
  for (const url of GATEWAY_LIST_URLS) {
    try {
      const r = await fetchJson(url, {}, 1800);
      if (r.ok) return { source: url, rows: normalizeGatewayList(r.body) };
    } catch { /* try next gateway */ }
  }
  return { source: null, rows: [] };
}

async function githubSync(repo) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo || "")) return { ok: false, error: "Repo must look like owner/name." };
  const { source, rows } = await discoverConnectors();
  const gh = findConnector(rows, "github");
  if (!gh) {
    return {
      ok: false, connected: false, gatewaySource: source, connectorsSeen: rows.map((r) => `${r.provider}:${r.status}`),
      error: "No GitHub connector reachable from this process. Inside the Sprite: Fly dashboard → org → Sprites → Connectors → Add connector → GitHub (OAuth), grant this Sprite access, then sync again. No token is ever pasted into the Sprite.",
    };
  }
  // No Authorization header by design — the gateway adds the credential.
  const url = `${gh.gatewayBaseUrl.replace(/\/$/, "")}/repos/${repo}/issues?state=open&per_page=20`;
  const r = await fetchJson(url);
  if (!r.ok) return { ok: false, connected: true, status: r.status, error: `GitHub via connector returned ${r.status}. Check connector scopes / endpoint policy.` };
  const issues = (Array.isArray(r.body) ? r.body : []).map((i) => ({ number: i.number, title: i.title, url: i.html_url, labels: (i.labels || []).map((l) => l.name) }));
  state.github = { repo, issues, syncedAt: new Date().toISOString(), via: "sprites-connector" };
  await saveState();
  return { ok: true, connected: true, repo, count: issues.length, issues };
}

async function githubDigestIssue(repo) {
  const { rows } = await discoverConnectors();
  const gh = findConnector(rows, "github");
  if (!gh) return { ok: false, connected: false, error: "GitHub connector not reachable; digest not filed." };
  const url = `${gh.gatewayBaseUrl.replace(/\/$/, "")}/repos/${repo}/issues`;
  const r = await fetchJson(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: `Matcha Desk digest ${new Date().toISOString().slice(0, 10)}`, body: buildDigest(state) }) });
  if (!r.ok) return { ok: false, connected: true, status: r.status, error: `Filing digest issue returned ${r.status} (connector may be read-only scoped).` };
  return { ok: true, connected: true, issueUrl: r.body.html_url, number: r.body.number };
}

async function boxProof() {
  const { source, rows } = await discoverConnectors();
  const box = findConnector(rows, "box");
  if (!box) return { ok: false, connected: false, gatewaySource: source, note: "Box connector not attached (optional partner-prize path). GitHub is the required connector for this entry." };
  const pathSuffix = process.env.BOX_GATEWAY_PATH || "/2.0/folders/0/items?limit=5";
  const r = await fetchJson(`${box.gatewayBaseUrl.replace(/\/$/, "")}${pathSuffix}`);
  return { ok: r.ok, connected: true, status: r.status, entries: Array.isArray(r.body?.entries) ? r.body.entries.map((e) => e.name) : undefined };
}

function send(res, code, body, type = "application/json") {
  const data = type === "application/json" ? JSON.stringify(body, null, 2) : body;
  res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(data);
}
async function readBody(req) {
  let size = 0; const chunks = [];
  for await (const ch of req) { size += ch.length; if (size > 65536) throw new Error("body too large"); chunks.push(ch); }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
}
function writeAllowed(req) {
  return !PIN || req.headers["x-admin-pin"] === PIN;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  try {
    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
      return send(res, 200, await readFile(path.join(ROOT, "public/index.html"), "utf8"), "text/html; charset=utf-8");
    }
    if (req.method === "GET" && url.pathname === "/style.css") return send(res, 200, await readFile(path.join(ROOT, "public/style.css"), "utf8"), "text/css");
    if (req.method === "GET" && url.pathname === "/app.js") return send(res, 200, await readFile(path.join(ROOT, "public/app.js"), "utf8"), "text/javascript");
    if (req.method === "GET" && url.pathname === "/api/health") return send(res, 200, { ok: true, agent: "matcha-desk", runtime: "fly-sprite-ready", zeroKey: zeroKeyAudit() });
    if (req.method === "GET" && url.pathname === "/api/state") {
      return send(res, 200, { complaints: state.complaints, bounties: rankBounties(state.bounties), github: state.github, digest: buildDigest(state) });
    }
    if (req.method === "GET" && url.pathname === "/connected") {
      const disc = await discoverConnectors();
      const payload = {
        agent: "matcha-desk",
        gatewaySource: disc.source,
        connectors: disc.rows,
        githubReady: Boolean(findConnector(disc.rows, "github")),
        boxReady: Boolean(findConnector(disc.rows, "box")),
        zeroKey: zeroKeyAudit(),
        note: disc.source ? "Discovery answered from inside a Sprite gateway." : "No Sprite gateway answered — this copy is running outside a Sprite (local demo). Deploy to a Sprite and attach the GitHub connector to go live.",
      };
      if (url.searchParams.get("format") === "json") return send(res, 200, payload);
      return send(res, 200, `<!doctype html><meta charset=utf-8><title>Matcha Desk — connector proof</title><body style="font-family:system-ui;background:#10231a;color:#f5ead2;padding:2rem"><h1>🧶 Matcha Desk connector proof</h1><pre>${JSON.stringify(payload, null, 2).replace(/</g, "&lt;")}</pre><p><a style="color:#ffd166" href="/">← back to desk</a></p></body>`, "text/html; charset=utf-8");
    }
    if (req.method === "POST") {
      if (!writeAllowed(req)) return send(res, 401, { ok: false, error: "Write gate: send x-admin-pin header (MATCHA_PIN is set on this Sprite)." });
      const body = await readBody(req);
      if (url.pathname === "/api/complaints") {
        const text = String(body.text || "").slice(0, 500);
        if (!text) return send(res, 400, { ok: false, error: "text required" });
        const c = { id: `c${Date.now()}`, customer: String(body.customer || "Pelanggan").slice(0, 80), text, ...classifyComplaint(text), status: "open", at: new Date().toISOString() };
        state.complaints.unshift(c); await saveState();
        return send(res, 201, { ok: true, complaint: c });
      }
      if (url.pathname === "/api/complaints/done") {
        const c = state.complaints.find((x) => x.id === body.id);
        if (c) { c.status = "done"; await saveState(); }
        return send(res, 200, { ok: Boolean(c) });
      }
      if (url.pathname === "/api/bounties") {
        const b = { id: `b${Date.now()}`, title: String(body.title || "Untitled").slice(0, 140), prizeUsd: Number(body.prizeUsd) || 0, winners: Number(body.winners) || 1, entryFeeUsd: Number(body.entryFeeUsd) || 0, effortHours: Number(body.effortHours) || 4, deadline: body.deadline || null };
        state.bounties.unshift(b); await saveState();
        return send(res, 201, { ok: true, bounties: rankBounties(state.bounties) });
      }
      if (url.pathname === "/api/github/sync") return send(res, 200, await githubSync(String(body.repo || "")));
      if (url.pathname === "/api/github/digest-issue") {
        if (body.confirm !== true) return send(res, 400, { ok: false, error: "Filing a GitHub issue needs explicit confirm:true from the owner." });
        return send(res, 200, await githubDigestIssue(String(body.repo || "")));
      }
      if (url.pathname === "/api/box/proof") return send(res, 200, await boxProof());
      if (url.pathname === "/api/seed") { seed(); await saveState(); return send(res, 200, { ok: true }); }
    }
    return send(res, 404, { ok: false, error: "not found" });
  } catch (e) {
    return send(res, 500, { ok: false, error: String(e.message || e) });
  }
});

await loadState();
server.listen(PORT, "0.0.0.0", () => console.log(`matcha-desk listening on ${PORT}`));
