# Hearth & Crown — Family Chess (`chess-fun`)

A warm, playful, hardened family chess website with live **2D ↔ Layered 2.5D/3D** animated perspective transitions, **per-player piece themes** generated with Nano Banana 3, **30 unique per-piece animations** (6 pieces × Move, Capture, Promote, Castle, Die), customizable game modes (**Bullet, Blitz, Regular, Multi-Day Correspondence, Casual, Handicap Odds**), and a **zero-trust Firebase backend** with **strictly zero LLM/AI features**.

---

## Highlights

- **Live 2D ↔ Layered 2.5D/3D Switcher**: Toggle mid-game at any moment with a smooth GPU-composited board tilt (`0° ↔ 46°`), emerging 3D wooden bevel lip, and 3-layer `translateZ` parallax figurines (`base` plinth + `body` sculpture + `crest` highlight).
- **Per-Player Themes with Unmistakable Side Contrast**:
  - **Royal Atelier** (sculpted alabaster/obsidian & champagne filigree)
  - **Storybook Woodcraft** (hand-carved Scandinavian folk figurines)
  - **Origami Garden** (folded cream/obsidian washi paper with botanical motifs)
  - Each player picks their own theme independently while programmatic White/Black grading + team plinth rings guarantee clarity in mixed-theme matches across both **Light** and **Dark** modes.
- **Per-Piece Animations (6 × 5)**: Every piece (`King`, `Queen`, `Rook`, `Bishop`, `Knight`, `Pawn`) has its own choreographed animation and particle FX for **Move**, **Capture**, **Promote**, **Castle**, and **Die** (previewable anytime in *Themes & Animations*). Auto-scales to `0.4×` speed under Bullet time pressure (`< 30s`).
- **Zero-Trust Security Against DevTools / LLM-Assisted Cheating**:
  - `firestore.rules` permanently sets `allow write: if false;` on all match, user, rating, invite, and history collections.
  - All moves, server timestamps, clocks, timeouts, draws, takebacks (`offerer !== accepter`), and atomic Elo updates execute inside transactional Firebase Cloud Functions (`functions/src/index.ts`) using the exact same pinned `chess.js` version and pure `MatchEngine` (`shared/matchEngine.ts`).
  - 128-bit single-use expiring invite URLs + QR codes, plus strictly rate-limited 6-char living-room codes.
- **Zero-Config Couch Mode**: Works immediately with `npm run dev` (pass-and-play on one device + local family scoreboard) with zero Firebase setup required, cleanly isolated from Firebase online mode.

---

## Quickstart (Couch Mode — Instant Play)

```bash
npm install
npm run dev
```

Open the local URL printed by Vite. You can immediately play, switch 2D ↔ 2.5D/3D live, mix themes, tweak game modes, and test all 30 piece animations in **Themes & Animations**.

---

## 15-Minute Firebase Online Setup Checklist

> **Firebase Plan Note**: Hardened server-side move validation runs in Firebase Cloud Functions (`functions/src/index.ts`), which requires the Firebase **Blaze (pay-as-you-go)** plan. For a family site, usage stays well inside the free monthly tier — set a \$5 monthly billing budget alert in Google Cloud Console right after upgrading.

1. **Create a Firebase Project** in [Firebase Console](https://console.firebase.google.com/).
2. **Enable Authentication**: Turn on **Google**, **Email link (passwordless)**, and **Anonymous (Guest)** providers.
3. **Create Cloud Firestore** in production mode.
4. **Configure Frontend Environment**:
   ```bash
   cp .env.example .env
   ```
   Paste your Firebase Web App public config keys into `.env` (never place service-account keys in `.env`).
5. **Install Cloud Functions Dependencies & Build**:
   ```bash
   cd functions && npm install && npm run build && cd ..
   ```
6. **Test Locally with Firebase Emulators** (free, no Blaze needed):
   Set `VITE_USE_FIREBASE_EMULATORS=true` in `.env`, then run:
   ```bash
   npm run emulators
   npm run dev
   ```
7. **Deploy to Production**:
   ```bash
   npm run build
   npm run verify:security
   firebase deploy
   ```
8. *(Optional)* Enable **Firebase App Check** (reCAPTCHA Enterprise) and set `ENFORCE_APP_CHECK=true` on your Cloud Functions for extra abuse hardening.

---

## Rebuilding Generated Piece Art Assets

Raw 3×2 Nano Banana 3 sprite sheets live in `assets-src/`. To re-slice, despill, re-grade White/Black palettes, generate the 3-layer 2.5D WebP slices, and re-run the WCAG contrast audit (`public/assets/pieces/manifest.json`):

```bash
npm run build:assets
```

---

## Scripts & Verification

```bash
npm test                 # Run MatchEngine, security, and choreography tests
npm run build            # Type-check & build production frontend bundle
npm run verify:security  # Verify Firestore rules, pinned chess.js parity & zero-LLM invariants
```