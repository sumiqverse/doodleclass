# DoodleClass

**A personal visual AI tutor that explains, draws, and explores concepts with you—at your pace.**

DoodleClass helps students learn independently with the feel of a teacher explaining at a whiteboard. Start with a topic or study material, watch diagrams take shape step-by-step on an interactive canvas, ask questions, explore math and physics models, and export study notes.

---

## Key Features

- **Multi-User Web App (Next.js + Neon):** Sign in with Email/Password or Google OAuth via **Neon Auth**, with per-user isolated lessons, notes, and AES-256-GCM encrypted API keys stored in **Neon Lakebase Postgres**.
- **Multiple AI Providers (BYOK):** Connect **NVIDIA NIM (Nemotron)**, **Groq**, or **Gemini** using your own API key in **Settings → Teaching intelligence** (plus ChatGPT sign-in in desktop mode).
- **Interactive Whiteboard:** Editable Rough.js / Konva canvas, KaTeX equations, JSXGraph interactive math plots, and Three.js 3D scenes.
- **Step-by-Step Visual Teaching:** Progressive diagram reveal synced with narration chunks, cues, and animations.
- **Study Notes & Export:** Generate structured revision notes from what you actually studied (or create offline study records without spending AI quota) and open/download printable notes.
- **Student Safety Guardrails:** Backend intent and output safety classification (`SafetyGuardian`) before teaching and note generation.

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Web Frontend & API** | Next.js 16 (App Router), React 19, TypeScript 5 |
| **Auth & Database** | Neon Auth (Managed Better Auth: Email/Password + Google OAuth), Neon Lakebase Postgres (`pg`) |
| **Desktop Runtime (optional)** | Electron 44, `electron-vite`, SQLite (`node:sqlite`), NSIS packaging |
| **Whiteboard & Visuals** | Konva, React Konva, Rough.js, KaTeX, Three.js, JSXGraph, Matter.js |
| **AI Providers** | NVIDIA NIM (Nemotron), Groq, Google Gemini, OpenAI/ChatGPT |
| **Testing** | Vitest, React Testing Library, Playwright |

---

## Run Locally (Web App — Recommended)

### Prerequisites
- **Node.js 24.11.1+** and **npm**
- A **Neon** project with **Neon Auth** enabled (`DATABASE_URL` and `NEON_AUTH_BASE_URL`)

### 1. Install dependencies
```powershell
npm ci
```

### 2. Configure environment (`apps/web/.env.local`)
```env
DATABASE_URL=postgresql://...
NEON_AUTH_BASE_URL=https://...
NEON_AUTH_COOKIE_SECRET=<32+ char random secret>
ENCRYPTION_SECRET=<32+ char random secret>
```

### 3. Start the Next.js Web App
```powershell
npm run dev:next
```
Open **http://localhost:3000**, create an account or sign in with Google, and add your **NVIDIA NIM**, **Groq**, or **Gemini** API key in **Settings → Teaching intelligence**.

---

## Run Locally (Desktop App)

```powershell
npm run dev
```

Build and package for Windows:
```powershell
npm run build
npm run package
npm run dist
```

---

## Verification & Checks

```powershell
npm run typecheck
npm run build --workspace=apps/web
npm run lint
npm test -- --maxWorkers=4
```
