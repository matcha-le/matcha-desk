# Deploy Matcha Desk to a Fly.io Sprite (free, no card)

Goal: live Sprite URL + GitHub connector proof before **1 Jan 2027, midnight PST**
(= 2 Jan 2027 15:00 WIB; submit safely on 1 Jan WIB).
Budget guardrail: **$1 welcome credit, no credit card. If any screen asks for a
card to continue, STOP — that step is not part of this plan.**

## 1. Fly.io account (owner's hand, ~3 min)
1. https://fly.io → Sign up (GitHub login with `matcha-le` is easiest).
2. Skip / decline every card prompt. You get $1 welcome credit without one.
   (The monthly $5 Free plan needs a card — we do not need it; this agent
   sleeps at ≈$0 and a demo session costs cents.)

## 2. Install flyctl + log in
```sh
# macOS/Linux
curl -L https://fly.io/install.sh | sh
fly auth login
fly version   # need v0.5.34+ for `fly sprites`
```
Windows (PowerShell): `iwr https://fly.io/install.ps1 -useb | iex`

## 3. Create the Sprite
```sh
fly sprites create matcha-desk --skip-console
fly sprites info -s matcha-desk
```

## 4. Attach the GitHub connector (dashboard, owner's hand)
1. Fly dashboard → your organization → **Sprites → Connectors → Add connector**.
2. Choose **GitHub**, approve the OAuth consent (review scopes; read + issue
   write is enough for digest filing).
3. Open the connector → **Access Configuration** → grant access to the
   `matcha-desk` Sprite (name prefix `matcha-desk`, or allow-all if it's your
   only Sprite) → **Save**. New connectors deny every Sprite until granted.
4. Optional partner path: also add **Box** the same way.

## 5. Copy the code in and register the service
From the folder containing this repo (after pushing it to GitHub, the Sprite
can also `git clone` it — simplest and gives the submission its code link):
```sh
fly sprites console -s matcha-desk
# inside the Sprite:
git clone https://github.com/matcha-le/matcha-desk.git
cd matcha-desk
node --test
sprite-env connectors find github     # expect match: connected
sprite-env services create http --port 8080 --cwd "$PWD" --env MATCHA_PIN=pick-a-pin -- node server.mjs
```
If `sprite-env services create` flags differ on your image, check
`sprite-env services create --help`; equivalent flyctl form from your laptop:
```sh
fly sprites services register matcha-desk http --port 8080 -- node server.mjs
```
(then set cwd/env per `fly sprites services register --help`.)

## 6. Verify live (the demo evidence)
1. Open the Sprite URL from `fly sprites info` — desk UI loads, sweater and all.
2. Badge should read **"GitHub connector: LIVE (zero-key)"**.
3. Open `/connected` — gateway source + github connector + `zeroKey: true`.
4. Click **Sync open issues** for `matcha-le/matcha-desk` — real issues, no token in the box.
5. Add a lag complaint + a paid bounty; watch triage + `BLOCKED-PAID`.
6. Screenshot / record 60–90s for the X demo post (script in DEMO.md).

## 7. Cost check before submit
Fly dashboard → Billing: usage should be well under the $1 credit.
Do not add a card, do not upgrade. If credit runs low, the Sprite sleeping
is the fix — not a plan change.
