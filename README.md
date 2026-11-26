# Bucharest Venue Discovery — Survey & Real-Time Analytics Platform

A mobile-first market validation survey and private real-time analytics dashboard (**Survey Intelligence**) built to research how residents and students discover restaurants, cafés, and nightlife venues in Bucharest.

🔗 **Live Demo:** [https://aplicatie-chestionar.vercel.app](https://aplicatie-chestionar.vercel.app)

---

## Key Results (Initial Validation Run)
* **49 validated responses** collected under schema `v2.0`
* **24.5% email opt-in conversion rate** (12/49 respondents opted in for early beta testing)
* Identified primary discovery channels (e.g., **42.2% TikTok**, **22.2% friend recommendations**) and key decision-making friction points

---

## Architecture & Engineering Highlights

* **Dynamic Survey Flow (`/`):** 10-question mobile-first funnel with conditional branching logic (skipping irrelevant follow-ups based on prior answers) and multi-select constraints.
* **Real-Time Analytics Dashboard (`/admin`):** Live Firestore synchronization (`onSnapshot`), segment and date-range filtering (`Europe/Bucharest` timezone), automatic exclusion of malformed/legacy records, and interactive breakdown charts.
* **Route Splitting & Privacy Headers:** The `/admin` bundle (~66 kB) and styles are lazy-loaded via `src/Root.jsx`, ensuring public users never download admin code. Configured `noindex` and `no-store` HTTP headers on `/admin` via `vercel.json`.
* **Server-Side Security (Firestore Rules):**
  * Public users have **write-only** access (`allow create`) with strict server-side payload validation; `read`, `update`, and `delete` are denied.
  * Admin read access is gated by Firebase Authentication (Email/Password) and enforced at the database level via an explicit owner UID check (`isAdmin()`).
  * Signing out immediately detaches Firestore listeners and clears in-memory state.

---

## Automated Testing

Multi-layer verification suite covering unit logic, UI flows, and database security rules:
* **17 unit tests** for survey routing and analytics aggregation
* **175 browser UI assertions** (140 public survey flow + 35 admin dashboard & route-isolation checks)
* **62 Firebase Emulator integration assertions** validating Auth gating, real-time updates, and Firestore Security Rules against unauthorized reads/writes

---

## Screenshots

### Public Survey Flow (Desktop)
| Landing Page | Single-Choice Question |
| :---: | :---: |
| ![Landing](docs/screenshots/MainPageLook.png) | ![Question](docs/screenshots/QuestionLook.png) |

| Conditional Branching & Multi-Select | Optional Beta Email Opt-In |
| :---: | :---: |
| ![Conditional](docs/screenshots/FunctionalityLook.png) | ![Email Opt-In](docs/screenshots/EmailLook.png) |

### Private Analytics Dashboard (`/admin`)
| Overview & KPIs | Question Breakdown |
| :---: | :---: |
| ![Admin Overview](docs/screenshots/AdminDashboardLook.png) | ![Questions](docs/screenshots/AdminDashboardLook2.png) |

### Mobile View
<p align="center">
  <img src="docs/screenshots/WebMobileLook.png" width="280" alt="Mobile Completion Screen" />
</p>

---

## Tech Stack
* **Frontend:** React, Vite
* **Backend / BaaS:** Firebase (Cloud Firestore, Firebase Authentication)
* **Deployment:** Vercel
* **Testing:** Node test runner, browser automation, Firebase Local Emulator Suite

---

## Local Setup

```bash
npm install
cp .env.example .env.local
# Add your Firebase config and admin UID in .env.local
npm run dev
```
