// Matcha Desk core agent logic. Deterministic, dependency-free, no LLM bill.
// Built for Fly.io Hack-mas 2026: runs on a Sprite, calls GitHub/Box only
// through Sprites Connectors (zero raw keys inside the Sprite).

const RULES = [
  {
    category: "outage",
    label: "Outage / mati total",
    weight: 50,
    keywords: ["mati total", "putus", "tidak ada internet", "ngg ada internet", "offline", "los merah", "lampu merah", "down", "no connection"],
    action: "Cek PPPoE session + port OLT/switch jalur pelanggan dulu, jangan edit queue dynamic. Kalau satu jalur kena semua, eskalasi ke uplink.",
    reply: "Mohon maaf nggih, internetnya sedang kami cek dari pusat. Mohon ditunggu sebentar, nanti kami kabari lagi begitu normal.",
  },
  {
    category: "lag",
    label: "Lag / lemot",
    weight: 30,
    keywords: ["lag", "lemot", "lambat", "ping", "ngelag", "buffering", "putus-putus", "jumping"],
    action: "Ping gateway pelanggan + cek utilisasi uplink dan antrean PPPoE 6M/6M. Tanya topologi dulu: langsung PPPoE atau di belakang router bridge?",
    reply: "Mohon maaf nggih, koneksinya terasa lambat. Sedang kami cek ping dan jalurnya dari pusat, mohon ditunggu sebentar nggih.",
  },
  {
    category: "router",
    label: "Router / WiFi rumah",
    weight: 20,
    keywords: ["wifi", "router", "password wifi", "sinyal", "tidak bisa connect", "ngg bisa connect"],
    action: "Minta pelanggan restart router 30 detik, cek mode bridge/PPPoE dan posisi router. Jangan minta password apa pun lewat chat.",
    reply: "Coba routernya dicabut 30 detik lalu dicolok lagi nggih. Kalau masih belum bisa, kabari kami, nanti kami bantu cek.",
  },
  {
    category: "billing",
    label: "Tagihan / pembayaran",
    weight: 15,
    keywords: ["tagihan", "bayar", "pembayaran", "isolir", "denda", "kwitansi"],
    action: "Cek status pembayaran dan masa isolir. Konfirmasi nominal dari catatan resmi sebelum menjawab angka apa pun.",
    reply: "Mohon maaf nggih, tagihannya kami cek dulu di catatan. Nanti kami kabari nominal dan statusnya.",
  },
  {
    category: "hardware",
    label: "Perangkat rusak",
    weight: 35,
    keywords: ["rusak", "terbakar", "bau gosong", "panas", "kabel putus", "adaptor"],
    action: "Utamakan keselamatan: cabut adaptor kalau bau gosong/panas. Jadwalkan kunjungan teknisi, jangan suruh pelanggan bongkar perangkat.",
    reply: "Mohon adaptornya dicabut dulu nggih demi keamanan. Nanti teknisi kami jadwalkan untuk cek langsung ke rumah.",
  },
];

export function classifyComplaint(text = "") {
  const t = String(text).toLowerCase();
  let best = null;
  for (const rule of RULES) {
    const hits = rule.keywords.filter((k) => t.includes(k));
    if (!hits.length) continue;
    const score = rule.weight + hits.length * 5;
    if (!best || score > best.score) best = { ...rule, hits, score };
  }
  const urgentBoost = /(sekarang|urgent|darurat|semua|se rt|se desa|banyak yang)/.test(t) ? 15 : 0;
  if (!best) {
    return {
      category: "other",
      label: "Lainnya — perlu tanya topologi",
      priority: urgentBoost ? "P2" : "P3",
      score: 10 + urgentBoost,
      hits: [],
      action: "Tanya dulu: pelanggan PPPoE langsung atau di belakang router lain? Sejak kapan, dan apakah tetangga satu jalur ikut kena?",
      reply: "Mohon maaf nggih, boleh diceritakan sejak kapan dan gejalanya seperti apa? Nanti kami cek dari pusat.",
    };
  }
  const score = best.score + urgentBoost;
  return {
    category: best.category,
    label: best.label,
    priority: score >= 55 ? "P1" : score >= 35 ? "P2" : "P3",
    score,
    hits: best.hits,
    action: best.action,
    reply: best.reply,
  };
}

// Free-first bounty gate: a paid entry is never ranked, it is blocked.
// This mirrors the operator's standing rule: free first, slowly, and no
// paid step without explicit confirmation for that exact step.
export function rankBounty(b, now = new Date()) {
  const prize = Number(b.prizeUsd) || 0;
  const winners = Math.max(1, Number(b.winners) || 1);
  const fee = Number(b.entryFeeUsd) || 0;
  const effort = Math.max(0.5, Number(b.effortHours) || 4);
  const deadline = b.deadline ? new Date(b.deadline) : null;
  const daysLeft = deadline ? (deadline - now) / 86400000 : null;
  if (fee > 0) {
    return { ...b, verdict: "BLOCKED-PAID", score: -1, daysLeft, reason: `Entry fee $${fee} — blocked by the free-first gate. Needs explicit owner confirmation.` };
  }
  if (daysLeft !== null && daysLeft < 0) {
    return { ...b, verdict: "EXPIRED", score: -1, daysLeft, reason: "Deadline already passed." };
  }
  const expected = prize / winners;
  const urgency = daysLeft === null ? 1 : daysLeft <= 3 ? 1.6 : daysLeft <= 7 ? 1.3 : daysLeft <= 14 ? 1.1 : 0.9;
  const score = Math.round(((expected / effort) * urgency) * 100) / 100;
  return {
    ...b,
    verdict: score >= 25 ? "GAS" : score >= 8 ? "WORTH-IT" : "FILLER",
    score,
    daysLeft: daysLeft === null ? null : Math.round(daysLeft * 10) / 10,
    reason: `Free entry. $${prize} across ${winners} winner(s), ~${effort}h effort${daysLeft === null ? "" : `, ${Math.round(daysLeft * 10) / 10} day(s) left`}.`,
  };
}

export function rankBounties(list, now = new Date()) {
  return list.map((b) => rankBounty(b, now)).sort((a, b) => b.score - a.score);
}

// Normalize the Sprites gateway discovery payload. Shapes vary between
// Sprites 1 and 2, so accept connections/restricted/available arrays and
// plain arrays, and only ever surface provider + gateway base URL —
// never a credential (the gateway never returns one anyway).
export function normalizeGatewayList(payload) {
  const rows = [];
  const push = (arr, status) => {
    if (!Array.isArray(arr)) return;
    for (const c of arr) {
      if (!c || typeof c !== "object") continue;
      const provider = String(c.provider || c.name || c.type || "unknown").toLowerCase();
      rows.push({
        provider,
        status: c.status || status,
        gatewayBaseUrl: c.gateway_base_url || c.gatewayBaseUrl || c.base_url || null,
        connectionId: c.connection_id || c.id || null,
      });
    }
  };
  if (Array.isArray(payload)) push(payload, "connected");
  else if (payload && typeof payload === "object") {
    push(payload.connections, "connected");
    push(payload.connected, "connected");
    push(payload.restricted, "restricted");
    push(payload.available, "available");
  }
  return rows;
}

export function findConnector(rows, provider) {
  return rows.find((r) => r.provider.includes(provider) && r.gatewayBaseUrl) || null;
}

// Zero-key audit: report only the *names* of env vars that look like
// secrets, never values. A healthy Sprite running Matcha Desk holds none.
export function zeroKeyAudit(env = process.env) {
  const suspicious = Object.keys(env).filter((k) => /(API_?KEY|TOKEN|SECRET|PASSWORD|PRIVATE_?KEY)/i.test(k));
  return { secretLikeEnvNames: suspicious, count: suspicious.length, zeroKey: suspicious.length === 0 };
}

export function buildDigest(state, now = new Date()) {
  const open = (state.complaints || []).filter((c) => c.status !== "done");
  const ranked = rankBounties(state.bounties || [], now);
  const lines = [
    `# Matcha Desk digest — ${now.toISOString().slice(0, 10)}`,
    "",
    `Open customer tickets: ${open.length} (P1: ${open.filter((c) => c.priority === "P1").length})`,
    ...open.slice(0, 10).map((c) => `- [${c.priority}] ${c.label}: ${c.text}`),
    "",
    "Free-first bounty queue:",
    ...ranked.slice(0, 10).map((b) => `- [${b.verdict}] ${b.title} — ${b.reason}`),
    "",
    "Generated on a Fly.io Sprite. GitHub/Box are reached only through Sprites Connectors; no raw keys live in this box.",
  ];
  return lines.join("\n");
}

export const SEED = {
  complaints: [
    { text: "Bu Vero: internet ngelag, ping jumping, di belakang router Pakman mode bridge", customer: "Bu Vero (demo)" },
    { text: "Lampu LOS merah, internet mati total sejak maghrib", customer: "Demo pelanggan A" },
    { text: "Wifi tidak bisa connect, sinyal hilang-hilangan", customer: "Demo pelanggan B" },
  ],
  bounties: [
    { title: "Fly.io Hack-mas — personal agent on a Sprite", prizeUsd: 2500, winners: 1, entryFeeUsd: 0, effortHours: 6, deadline: "2027-01-02T07:59:00Z" },
    { title: "Example paid contest (gate demo)", prizeUsd: 5000, winners: 3, entryFeeUsd: 25, effortHours: 4, deadline: "2027-01-20T00:00:00Z" },
    { title: "Example creator bounty", prizeUsd: 500, winners: 9, entryFeeUsd: 0, effortHours: 3, deadline: "2027-01-08T00:00:00Z" },
  ],
};
