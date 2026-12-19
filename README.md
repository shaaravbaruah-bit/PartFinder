# PartFinder — Full-Stack React + Vite + Express + SQLite App

The industrial PartFinder Workshop (HUD edition) is a complete full-stack application backed by an Express REST API and SQLite persistence (`node:sqlite`).

## Run locally (dev mode: API + Vite)

```bash
npm install
npm run dev
```

This starts:
- **Express + SQLite API server** on `http://localhost:3001`
- **Vite dev server** on `http://localhost:5173` (or next available port), proxying `/api`, `/uploads`, and `/vendor-reply` to the backend

## Production build & run

```bash
npm run build
npm start
```

## Automated tests

```bash
npm test
```

## Backend architecture (`server/`)

- `server/db.js` — SQLite schema (`parts`, `factory_profile`, `vendors`, `favourites`, `requests`, `vendor_quotes`, `orders`, `returns`), WAL mode, transactions, and seed data for 7 industrial parts and 9 MIDC Hingna suppliers.
- `server/index.js` — Express API server (`/api/bootstrap`, `/api/parts`, `/api/profile`, `/api/favourites/:vendorId/toggle`, `/api/uploads/part-photo`, `/api/requests/*`, `/api/returns/*`, `/api/orders`, `/api/metrics`) plus standalone one-tap vendor quote pages at `/vendor-reply/:requestId/:vendorId`.
- `server/dev.js` — Launches both the API server and Vite dev server together.

## Frontend highlights (`public/` & `src/`)

- Dark scientific HUD theme in a teal / caramel / tan / cream palette (`public/pf-jelly.css`).
- Three.js falling gear, holographic 3D part picker with server-backed photo uploads, and Bolt core mascot (`public/pf-jelly.js`).
- Five-station procurement workflow persisted in SQLite (`public/partfinder-workshop.html`).
- Live Vendor Trust & Metrics modal powered by `/api/metrics`.
