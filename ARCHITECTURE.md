# Krikbuzz Live — Architecture Guide

**Krikbuzz Live** is a real-time cricket match center where fans can watch live ball-by-ball updates, predict over outcomes, climb a live leaderboard, chat safely, and ask an AI questions about the match.

This document explains how every important piece fits together in simple terms.

---

## 1. The Big Picture

```text
                       ┌──────────────────────────────────────┐
                       │         User (Browser / Phone)       │
                       │       src/app/live/page.tsx          │
                       └───────────┬──────────────┬───────────┘
                                   │              │
            Option A: WebSocket    │              │ Option B: REST Polling
            (Local / Render /      │              │ (Vercel Serverless:
             Railway / Fly.io)     │              │  every 2.5 seconds)
                                   ▼              ▼
                     ┌──────────────────┐   ┌─────────────────────────┐
                     │    server.js     │   │   Next.js API Routes    │
                     │ Custom WS Server │   │   /api/matches/[id]/*   │
                     └────────┬─────────┘   └───────┬─────────┬───────┘
                              │                     │         │
                              ▼                     ▼         ▼
                     ┌──────────────────────────────┐  ┌──────────────────┐
                     │  PostgreSQL (Prisma 6.19.3)  │  │ Google Gemini AI │
                     │  Users, Matches, Balls,      │  │ Multi-model      │
                     │  Predictions, ChatMessages   │  │ fallback chain   │
                     └──────────────────────────────┘  └──────────────────┘
                                    ▲
                                    │
                       ┌────────────┴───────────┐
                       │  Clerk Webhook Sync    │
                       │  /api/webhook/register │
                       │  (Svix verified)       │
                       └────────────────────────┘
```

---

## 2. How Real-Time Updates Work (WebSocket + Vercel Fallback)

The app supports **two hosting environments** without changing your code:

* **On a Node.js server (Local / Render / Railway / Fly.io):** `server.js` runs Next.js and a persistent WebSocket server (`/ws`) together. New balls and AI commentary are pushed instantly.
* **On Vercel (Serverless):** Vercel cannot keep a persistent `node server.js` process running. So the frontend automatically detects that the WebSocket failed and switches to **incremental REST polling** every 2.5 seconds.

```text
Page loads (/live)
  │
  ├── 1. Immediately calls GET /api/matches/demo/balls?since=0
  │      (Shows existing balls right away instead of 0/0)
  │
  ├── 2. Tries to open WebSocket: wss://<host>/ws?matchId=demo&since=<lastSeq>
  │      ├── If OPEN  ──► Stops polling, receives live pushes instantly
  │      └── If FAIL  ──► Starts polling GET /api/matches/demo/balls?since=<lastSeq>
  │                       every 2.5 seconds (with Cache-Control: no-store)
  │
  └── 3. Every new ball is checked against seenSeqsRef (prevents duplicates)
         and computeScoreboard() updates runs, wickets, overs, and run rate.
```

* **Why `?since=<lastSeq>` matters:** Instead of re-downloading the whole match every 2.5 seconds, the server only returns balls with `seq > since`.
* **Why `Cache-Control: no-store` matters:** It tells Vercel and the browser never to return an old cached response during polling.
* **Next.js 16 note:** `export const dynamic = "force-dynamic"` is intentionally omitted from `/api/matches/[id]/balls/route.ts` because it conflicts with `cacheComponents` in Next.js `16.5.3`.

---

## 3. Clerk Webhook Flow (User Syncing)

When a user signs up through **Clerk**, Clerk stores their account on Clerk's servers. Our app needs a matching `User` row in PostgreSQL so predictions, leaderboard ranks, and chat messages can link to them.

This happens automatically via the **webhook** at `POST /api/webhook/register`:

```text
1. User signs up on /sign-in or /sign-up (Clerk UI)
                  │
                  ▼
2. Clerk creates the user and fires a `user.created` event
                  │
                  ▼  HTTP POST + Svix signature headers
                     (svix-id, svix-timestamp, svix-signature)
3. POST /api/webhook/register
                  │
                  ├── Verifies the webhook signature using
                  │   CLERK_WEBHOOK_SIGNING_SECRET (rejects fake requests)
                  │
                  ▼
4. Inserts/syncs the user record into PostgreSQL via Prisma
```

* **Why signature verification is important:** Anyone on the internet could send a fake `POST` request to `/api/webhook/register`. Verifying the Svix headers proves the event genuinely came from Clerk.
* **Local testing tip:** Because Clerk's servers cannot reach `localhost:3000` directly, use a tunnel (like `ngrok`, `LocalTunnel`, or `Cloudflare Tunnel`) when testing webhooks locally.

---

## 4. Dual Authentication & Role-Based Access Control (RBAC)

`src/lib/auth.ts` supports **two ways** to prove who is making a request:

1. **Clerk Session (Browser UI):** Used when a user clicks **Sign in** in the web app (`/sign-in`, `/sign-up`).
2. **Signed JWT Bearer Token (API Clients):** Issued by `POST /api/auth/signup` and `POST /api/auth/login`, sent in the `Authorization: Bearer <token>` header.

```text
Incoming Protected Request
         │
         ▼
   Check Auth (Clerk session OR Bearer JWT)
         │
         ├── Invalid / Missing ──► 401 Unauthorized
         │
         ▼
   Check User Role
         ├── FAN   ──► Allowed: Submit predictions, Post chat messages
         │             Blocked: POST /api/matches/[id]/simulate (403 Forbidden)
         └── ADMIN ──► Allowed: Simulate match deliveries + all FAN actions
```

---

## 5. Fan Chat: Rate Limiting & AI Moderation

Every message sent to `POST /api/matches/[id]/chat` passes through **two safety gates** before it is saved to PostgreSQL:

```text
POST /api/matches/[id]/chat  { "text": "..." }
         │
         ▼
Gate 1: Sliding-Window Rate Limiter (stored on globalThis)
  ├── More than 5 messages in 60 seconds? ──► 429 Too Many Requests
  └── Under the limit? ──► Continue
         │
         ▼
Gate 2: Keyword + Gemini AI Moderation
  ├── Toxic / abusive message? ──► 422 Unprocessable Entity (blocked)
  └── Safe message? ──► Save to PostgreSQL ──► 201 Created
```

* **Why `globalThis` is used:** It keeps the rate limiter's memory alive across Next.js hot reloads in development and warm serverless instances.

---

## 6. AI Layer & Multi-Model Fallback (`src/lib/ai.ts`)

Google Gemini API free/standard tiers can occasionally return `429` (rate limit) or `503` (overloaded). To keep the app running smoothly, `src/lib/ai.ts` uses a **4-model fallback chain with per-model cooldowns**:

```text
AI Request (Q&A / Commentary / Moderation)
         │
         ▼
1. gemini-2.5-flash-lite     ──(429/503)──► Put on cooldown, try next
         │
         ▼
2. gemini-2.5-flash          ──(429/503)──► Put on cooldown, try next
         │
         ▼
3. gemini-flash-lite-latest  ──(429/503)──► Put on cooldown, try next
         │
         ▼
4. gemini-flash-latest       ──► Returns response
```

### What Gemini Does
* **Strictly Grounded Q&A (`POST /api/matches/[id]/ask`):** Only answers using live match data from PostgreSQL. If someone asks an unrelated question (e.g., *"Who won the 1999 Cricket World Cup?"*), it replies:
  > *"I do not have enough data from this match to answer that."*
* **Smart Commentary:** Generates one-line commentary only for exciting events (**wickets** and **boundaries**), skipping dot balls and singles to save API quota.
* **Chat Moderation:** Screens messages for toxicity alongside keyword checks.

---

## 7. API Endpoints Summary

| Method | Endpoint | Auth / Role | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Health check (`{"status":"ok"}`) |
| `POST` | `/api/auth/signup` | Public | Register user & return JWT `{ token, user }` |
| `POST` | `/api/auth/login` | Public | Log in user & return JWT `{ token, user }` |
| `POST` | `/api/webhook/register` | Clerk / Svix | Sync Clerk users to PostgreSQL |
| `GET` | `/api/matches` | Public | List available matches |
| `GET` | `/api/matches/[id]/balls?since=0` | Public | Fetch new balls (`no-store`) for polling |
| `GET` | `/api/matches/[id]/leaderboard` | Public | Get live prediction rankings |
| `POST` | `/api/matches/[id]/predictions` | `FAN` / JWT | Submit an over outcome prediction |
| `POST` | `/api/matches/[id]/simulate` | `ADMIN` only | Simulate deliveries (`403` for `FAN`) |
| `GET` | `/api/matches/[id]/chat` | Public | Load latest 50 chat messages |
| `POST` | `/api/matches/[id]/chat` | `FAN` / JWT | Send chat (`422` toxic, `429` rate limit) |
| `POST` | `/api/matches/[id]/ask` | Public | Strictly grounded AI match Q&A |

---

## 8. Deployment & Build Setup

| Environment | Real-Time Mode | Build Command | Start Command |
| :--- | :--- | :--- | :--- |
| **Local** | WebSocket (`server.js`) | `npm run build` | `npm run dev` |
| **Render / Railway / Fly.io** | WebSocket (`server.js`) | `npm run build` | `npm start` |
| **Vercel** | REST Polling Fallback (`2.5s`) | `prisma generate && next build` | Managed by Vercel |

**Required Environment Variables:**
`DATABASE_URL`, `JWT_SECRET`, `GEMINI_API_KEY`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, and `CLERK_WEBHOOK_SIGNING_SECRET`.