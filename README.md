# 🏏 Krikbuzz Live

**Krikbuzz Live** is a real-time, mobile-first cricket match center where fans can follow live ball-by-ball updates, predict over outcomes, climb a live leaderboard, chat with other fans, and ask an AI assistant grounded questions about the match.

It combines a custom Node.js WebSocket server for instant updates with Next.js, PostgreSQL (via Prisma), Clerk + JWT authentication, role-based access control (RBAC), rate limiting, and Google Gemini AI with automatic multi-model fallback.

---

## ✨ Key Features

- **Live Ball-by-Ball Streaming (`WebSocket`):** Instant match updates pushed directly from a custom Node.js server (`server.js`) so the scoreboard, commentary, and over feed update without refreshing the page.
- **Over Predictions & Live Leaderboard:** Signed-in fans can predict the outcome of upcoming overs (`bucket` predictions), earn points as balls are bowled, and compete on a real-time leaderboard.
- **Moderated, Rate-Limited Fan Chat:**
  - **Sliding-window rate limiter** (`max 5 messages per 60s`) persisted on `globalThis` to stop spam (`429 Too Many Requests`).
  - **AI + keyword moderation** blocks toxic or abusive messages (`422 Unprocessable Entity`).
- **AI Commentary & Strictly Grounded Match Q&A (`Gemini API`):**
  - Generates exciting one-line commentary for wickets and boundaries (saving API quota on dot balls and singles).
  - Answers user questions strictly from live match data (`POST /api/matches/:id/ask`). If the answer isn't in the match data, it refuses instead of hallucinating.
  - Built-in **multi-model fallback** (`gemini-2.5-flash-lite` → `gemini-2.5-flash` → `gemini-flash-lite-latest` → `gemini-flash-latest`) with per-model cooldowns so `429` or `503` errors on one model automatically roll over to the next.
- **Authentication & Role-Based Access Control (RBAC):**
  - **Clerk** for UI authentication (`/sign-in`, `/sign-up`, and webhook user syncing via `/api/webhook/register`).
  - **Signed JWT Bearer tokens** (`/api/auth/signup`, `/api/auth/login`) for programmatic API access.
  - **Role enforcement:** Fans can predict and chat, while only admins can trigger match simulations (`403 Forbidden` for fan tokens on `/simulate`).

---

## 🛠️ Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Framework** | Next.js 16 (App Router, Turbopack), React, TypeScript |
| **Styling & UI** | Tailwind CSS, shadcn/ui, `lucide-react` |
| **Real-Time** | Custom Node.js HTTP + WebSocket Server (`server.js`) |
| **Database & ORM** | PostgreSQL + Prisma (`v6.19.3`) |
| **Authentication** | Clerk (`@clerk/nextjs`) + JWT Bearer Auth |
| **AI & Moderation** | Google Gemini API (Multi-model fallback) |

---

## 📡 API Reference

| Method | Endpoint | Auth / Role | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Health check (`{"status":"ok"}`) |
| `POST` | `/api/auth/signup` | Public | Creates a user and returns a signed JWT `{ token, user }` |
| `POST` | `/api/auth/login` | Public | Authenticates a user and returns a signed JWT `{ token, user }` |
| `POST` | `/api/webhook/register` | Clerk Webhook | Syncs Clerk user events to PostgreSQL |
| `GET` | `/api/matches` | Public | Lists available matches |
| `GET` | `/api/matches/[id]/balls` | Public | Fetches ball-by-ball history |
| `GET` | `/api/matches/[id]/leaderboard` | Public | Returns the live prediction leaderboard |
| `POST` | `/api/matches/[id]/predictions` | `FAN` / Bearer JWT | Submits an over outcome prediction |
| `POST` | `/api/matches/[id]/simulate` | `ADMIN` only | Simulates live match deliveries (`403` for `FAN`) |
| `GET` | `/api/matches/[id]/chat` | Public | Fetches the latest 50 chat messages |
| `POST` | `/api/matches/[id]/chat` | `FAN` / Bearer JWT | Posts a chat message (`422` if abusive, `429` if rate-limited) |
| `POST` | `/api/matches/[id]/ask` | Public | Strictly grounded AI Q&A over live match data |

---

## 📂 Important Files

- **`server.js`** — Custom Node.js server that runs both Next.js and the WebSocket endpoint (`ws://localhost:3000/ws?matchId=demo&since=0`).
- **`prisma/schema.prisma`** — PostgreSQL schema defining users, matches, balls, predictions, and chat messages.
- **`src/lib/ai.ts`** — Gemini API client with per-model cooldowns, multi-model fallback, chat moderation, ball commentary, and grounded Q&A.
- **`src/lib/auth.ts`** — JWT verification and user extraction helper (`getAuthUser`).
- **`src/app/api/matches/[id]/chat/route.ts`** — Sliding-window rate limiter (`globalThis`-persisted) and moderated chat handler.
- **`src/app/live`** — Main live match center UI.

---

## ⚙️ Environment Variables

Create a `.env` file in the root directory:

```env
# Database
DATABASE_URL="postgresql://USER:PASSWORD@HOST:PORT/DATABASE?sslmode=require"

# JWT Auth
JWT_SECRET="your-super-secret-jwt-key"

# Google Gemini AI
GEMINI_API_KEY="your-gemini-api-key"

# Clerk Authentication
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY="pk_test_..."
CLERK_SECRET_KEY="sk_test_..."
CLERK_WEBHOOK_SIGNING_SECRET="whsec_..."