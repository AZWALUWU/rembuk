# Rembuk

Realtime retrospective boards for small teams: sticky notes, dot votes and action items over WebSockets, with no accounts. One Cloudflare Durable Object per board, served by a Hono Worker and a React SPA.

![Rembuk home](docs/home.png)

## What it does

- **Open a board** — type a title on the landing page; no sign-up. The creator becomes the facilitator automatically.
- **Join with a name** — teammates open `/r/<id>`, type a display name once (remembered in `localStorage`), and land on the live wall. A browser-generated member id keeps ownership stable across reloads.
- **Three columns** — Went well, To improve, Action items. Add sticky notes (280-character limit, trimmed and whitespace-collapsed) and everyone's screen updates at once.
- **Voting** — tap the dot on any card to vote, tap again to take it back. One vote per member per card, totals broadcast live.
- **Ownership** — only the author can edit or delete a card; the facilitator can delete anyone's card. Everything except `setLocked` is refused while the board is locked.
- **Facilitator lock** — the admin key arrives once in the creator's URL, is moved out of the address bar into `localStorage` immediately, and is sent on join to prove the role. The server stores only its SHA-256 hash. "Lock board" freezes cards, votes and edits for everyone; "Unlock board" resumes.
- **Presence** — avatar stack of who is connected right now; updates on join and leave.
- **Reconnect** — if the socket drops, the client shows "Reconnecting…", retries with backoff and re-joins with the same identity and key. Actions are disabled until the socket is live again.
- **Self-cleaning** — each board schedules a Durable Object alarm 7 days after creation that wipes all of its storage.

![Live board](docs/board.png)
![Locked board](docs/locked.png)
![Invite gate](docs/join.png)
![Mobile board](docs/mobile.png)

## Stack

- React 19, Vite 8, Tailwind CSS v4, TypeScript (strict)
- Hono on Cloudflare Workers with static assets
- Cloudflare Durable Objects (SQLite-backed, `new_sqlite_classes`) using the WebSocket Hibernation API (`ctx.acceptWebSocket`, `webSocketMessage`, `webSocketClose`, attachments + `serializeAttachment`)

Free-tier only: Workers, static assets and SQLite-backed Durable Objects on the Workers Free plan. No D1, KV or R2 needed.

## How it works

```
Browser (React SPA)
  │  GET  /api/boards/:id              → board state (or 404 when expired)
  │  WS   /api/boards/:id/ws           → Worker forwards the upgrade to the board's Durable Object
  ▼
Cloudflare Worker (Hono)
  ├─ POST /api/boards   creates id + adminToken, hashes the token, asks the DO to initialise
  ├─ GET  /api/boards/:id      → DO
  └─ GET  /api/boards/:id/ws   → DO (WebSocket upgrade)
          │
          ▼
Durable Object "BoardRoom" (one per board id)
  storage: "state" (BoardState), "adminHash" (SHA-256 of "rembuk:<adminToken>")
  alarm:   deleteAll() 7 days after creation
  shared/reducer.ts applyAction(state, actor, action) validates and returns the next state
```

Board ids are 8 characters of `[a-z0-9]` (~2.8 trillion combinations); the facilitator token is 32 characters from the same alphabet.

### WebSocket protocol (`shared/protocol.ts`)

Client → server:

- `{ type: 'join', memberId, name, adminToken? }` — `memberId` 8–64 chars of `[a-z0-9-]`; name up to 40 chars; token optional
- `{ type: 'action', action }` where `action` is one of:
  - `{ type: 'add', columnId, text }`
  - `{ type: 'edit', cardId, text }`
  - `{ type: 'delete', cardId }`
  - `{ type: 'vote', cardId }`
  - `{ type: 'setLocked', locked }` (facilitator only)

Server → client:

- `{ type: 'joined', admin }` — sent to the joining socket
- `{ type: 'state', state }` — sent on join and broadcast after every accepted mutation
- `{ type: 'presence', members: [{ memberId, name }] }` — broadcast on join, close and error
- `{ type: 'error', message }` — sent only to the sender

Rules enforced by the shared reducer: unknown columns/cards and unknown action types fail closed; text must be 1–280 characters after trimming; the board refuses cards beyond 500; locked boards reject add/edit/delete/vote (even the facilitator's own delete) until unlocked; edits keep `createdAt` and stamp `editedAt`.

## API

| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/api/health` | `{ ok: true }` |
| `POST` | `/api/boards` | `{ title }` (1–80 chars) → `201 { id, title, adminToken }`; token is shown once |
| `GET` | `/api/boards/:id` | `{ state }` or `404` for unknown/expired ids |
| `GET` | `/api/boards/:id/ws` | WebSocket upgrade (`426` for a plain GET) |

## Local development

```bash
npm install
npm run build
npm run preview      # Worker + SPA + WebSocket on http://127.0.0.1:8787
```

For hot reload, keep `npm run preview` running and start `npm run dev` (Vite on 5173, `/api` proxied to 8787 including WebSockets). To test with a second person on the same machine, use another browser profile or a private window — `localStorage` holds the display name and member id, so normal tabs share one identity.

## Tests

```bash
npm test
```

- `tests/reducer.test.mjs` — pure reducer checks: add/trim/limits, ownership for edit/delete, admin delete, vote toggling, lock refusing every card action, unlock, unknown actions
- `tests/integration.test.mjs` — spawns `wrangler dev` with a temporary persist directory, then drives real HTTP + three Node `WebSocket` clients through: board creation and validation, facilitator vs wrong-token join, messages before join, malformed JSON, live add/edit/vote/delete broadcasts, ownership errors, lock/unlock behaviour, presence on join/leave, and state surviving disconnect via GET

## Deploy

Deployed at <https://rembuk.app-test2.workers.dev>.

```bash
npx wrangler login
npm run deploy
```

Nothing else to provision: `wrangler deploy` creates the Durable Object namespace and applies the `v1` migration (`new_sqlite_classes: ["BoardRoom"]`) declared in `wrangler.jsonc`.

## Limits and notes

- Trust model: anyone with a board link can join under any display name. Ownership is tied to the browser's random member id (stored in `localStorage`), and the facilitator key is a bearer secret — clearing browser storage loses the facilitator role for that browser. Do not share the URL you land on right after creating a board before the key is stripped; use the in-app "Copy link" button.
- Boards are deleted 7 days after creation (the alarm is set once at creation and is not extended by activity). There is no export; copy the action items before then.
- Presence is per connected socket; multiple tabs with the same member id show as one person.
- WebSocket traffic on hibernatable sockets counts toward Cloudflare's free-plan limits; each board is its own object and idles cheaply once clients disconnect.
- Client uses a per-card rotation derived from the card id; text is rendered as React text nodes (no HTML injection).
- On some Indonesian ISPs (e.g. XL Axiata) `*.workers.dev` is DNS-blocked to a `blockpage.xlaxiata.id` record; switch the resolver or put the Worker on a custom domain to open it from those networks.
