# 🧶 Matcha Desk

**A personal agent that lives on a Fly.io Sprite — for a small ISP operator who also hunts free bounties, and whose standing rule is: _free first, slowly, never pay without asking._**

Built during **Fly.io Hack-mas 2026** (26 Dec 2026 – 1 Jan 2027).

![stack](https://img.shields.io/badge/stack-Node%20stdlib%20only-green) ![keys](https://img.shields.io/badge/raw%20keys%20in%20Sprite-0-red) ![idle](https://img.shields.io/badge/idle%20cost-%E2%89%88%240-blue)

## Why this agent exists

One operator, one MikroTik, a small PPPoE customer base, one uplink. Complaints arrive in Indonesian, at night, with half the topology missing ("lag behind someone else's bridge router"). On the side: a queue of free bounties and hackathons that must be ranked honestly — and paid entries that must never sneak through.

Matcha Desk is that operator's desk, moved onto a Sprite so it sleeps at ≈$0 and wakes with its memory intact:

- **📞 Ticket triage (ID/EN)** — classifies outage / lag / router / billing / hardware, sets P1–P3, drafts a polite Indonesian reply, and encodes hard-won lessons: *ask topology first, never edit dynamic queues, never ask a customer for a password.*
- **🎁 Free-first bounty queue** — ranks by expected value per effort-hour and deadline urgency. **Any entry fee = `BLOCKED-PAID`, in code.** Not a setting. A rule.
- **🐙 GitHub via Sprites Connector** — syncs open issues and can file the morning digest as an issue (owner-confirm only). The Sprite sends **no Authorization header**; the gateway attaches the credential after checking the Sprite's identity and policy.
- **📦 Box (optional)** — if a Box connector is attached, `/api/box/proof` lists the root folder through the gateway (partner-prize path).
- **📰 Morning digest** — open P1s first, then the free queue worth chasing.
- **🔐 Zero-key proof** — `GET /connected` shows live connector discovery plus an env audit that reports only secret-*like names* (never values). Healthy = 0.

## Hack-mas requirements

| Requirement | How Matcha Desk meets it |
|---|---|
| Runs on a Sprite | Single Node process on port 8080, registered as the Sprite `http` service; disk-persistent state in `data/state.json` |
| Uses ≥1 Sprites connector | **GitHub connector (OAuth)** discovered at runtime via the gateway list (`http://sprite.internal/v1/gateway/list` on Sprites 2, `https://api.sprites.dev/v1/gateway/list` on Sprites 1), called with zero raw keys |
| Built during Hack-mas | This repo, 29 Dec 2026 |
| Free to run | Deterministic agent, no LLM bill, no dependencies. Fits the $1 no-card welcome credit; Sprite sleeps when idle |

## Run locally (demo mode)

```sh
node server.mjs          # http://localhost:8080
node --test              # 7 tests
```

Outside a Sprite, `/connected` honestly reports that no gateway answered — it never fakes a connection.

## Deploy to a Sprite

See [DEPLOY.md](DEPLOY.md). Short version: sign up at fly.io (no card needed for the $1 welcome credit — **do not add a card**), create a Sprite, attach the GitHub connector in the dashboard and grant that Sprite access, copy this folder in, register the `http` service on 8080, open the Sprite URL, hit **Sync open issues**, screenshot `/connected`.

## API

| Route | What |
|---|---|
| `GET /` | Desk UI (gloriously tacky sweater header included) |
| `GET /connected` / `?format=json` | Connector discovery + zero-key audit proof |
| `GET /api/state` | Tickets, ranked bounties, GitHub sync, digest |
| `POST /api/complaints` | `{customer, text}` → triaged ticket |
| `POST /api/bounties` | `{title, prizeUsd, winners, entryFeeUsd, effortHours, deadline}` |
| `POST /api/github/sync` | `{repo:"owner/name"}` → open issues via connector |
| `POST /api/github/digest-issue` | `{repo, confirm:true}` → files digest issue via connector |
| `POST /api/box/proof` | Box root listing via connector, if attached |

Write gate: set `MATCHA_PIN` in the Sprite service env to require an `x-admin-pin` header for POSTs on the public URL.

## Design choices

- **Deterministic over LLM** — triage and ranking are rules the operator actually trusts; no model subscription, no per-call bill, works inside the free credit. An LLM connector can be added later without changing the safety gates.
- **Safety gates in code** — paid entries blocked, digest filing needs explicit owner confirm, connector credentials never enter the box, customer passwords never requested.
- **Honest states** — local demo says so; missing connector returns setup instructions, not fake success.
