# SolSpend Companion

**Real-World Solana Spending & Bill Split Powered by CoinGecko**

Built for the **Superteam Earn CoinGecko × Solana Long Tail Hackathon** (*Track: Long Tail — Consumer Apps with CoinGecko Data*).

SolSpend Companion turns live CoinGecko multi-currency market data and Solana Pay into an instant, zero-friction consumer checkout, group bill-splitting, and wallet purchasing-power companion—running 100% client-side with zero API keys, zero build tools, and zero external dependencies.

---

## Consumer Experience & Modes

1. **⚡ Instant Pay (`pay`)**
   - Enter any consumer bill in **USD, EUR, GBP, JPY, SGD, or CNY** (or tap quick presets like `$6.50 Coffee`, `¥3,800 Ramen`, `€85 Dinner`).
   - Convert instantly to **SOL, USDC, BONK, JUP, RAY, or PENGU** with exact token units, lamports/SPL base units, USD equivalent, and CoinGecko 24h market change badge.
   - Generates a spec-compliant **Solana Pay URI** (`solana:<recipient>?amount=...&spl-token=...&label=...&message=...&memo=...`) and renders an **offline-capable SVG QR Code** ready for Phantom, Solflare, or Backpack.

2. **🍜 Group Bill Split (`split`)**
   - Built for group dinners and travel ("Tokyo Ramen Night", "NYC Brunch Club", "Singapore Satay").
   - Configure subtotal, tip percentage (0%–20%), 2–8 friends, and settle token.
   - Distributes minor-unit rounding remainders transparently so per-person shares sum to the exact grand total, generating individual Solana Pay URIs, paid-status toggles, and per-friend scannable QR previews.

3. **👛 Wallet Purchasing Power (`wallet`)**
   - Connect **Phantom** (`window.solana.connect()`), inspect any Solana address via live **Solana Mainnet JSON-RPC** (`getBalance` & `getEpochInfo`), or explore consumer demo presets.
   - Translates on-chain SOL + SPL holdings into real-world purchasing power (specialty coffees, ramen bowls, movie tickets, weekend flights), 24h fiat delta, and live Mainnet epoch congestion/fee metrics.

---

## Live Data & Zero-Key Architecture

- **CoinGecko Public API (`/api/v3/simple/price`)**:
  Fetches live multi-fiat prices and 24h changes for `solana`, `usd-coin`, `bonk`, `jupiter-exchange-solana`, `raydium`, and `pudgy-penguins` across `usd, eur, gbp, jpy, sgd, cny`. Gracefully falls back to `FALLBACK_PRICES` with a visible status pill if offline or rate-limited.
- **Solana Mainnet-Beta JSON-RPC (`https://api.mainnet-beta.solana.com`)**:
  Calls `getEpochInfo` and `getBalance` directly from the browser.
- **Pure Client-Side Static `docs/` + Shared ESM Engine**:
  - `src/solspend-engine.mjs` and `docs/solspend-engine.mjs` are kept identical and verified in automated tests.
  - `docs/qr.mjs` implements a self-contained ISO/IEC 18004 QR matrix & SVG renderer (Reed-Solomon GF(256), ECC Level L, Versions 1–12) with zero CDN dependencies.
  - Deployable directly via GitHub Pages from `/docs`.
  - Exposes `window.__solspendDemo('pay' | 'split' | 'wallet')` for deterministic demo walkthroughs.

---

## Project Structure

```text
solspend-companion/
├── package.json
├── README.md
├── LICENSE
├── src/
│   └── solspend-engine.mjs     # Shared pure calculation & Solana Pay engine
├── docs/                       # Static GitHub Pages site (no bundler)
│   ├── index.html
│   ├── style.css
│   ├── app.js
│   ├── qr.mjs                  # Zero-dependency offline SVG QR generator
│   └── solspend-engine.mjs     # Identical mirror of src/solspend-engine.mjs
└── tests/
    └── solspend-engine.test.mjs
```

---

## Local Verification & Testing

Requires **Node.js 20+** (zero `npm install` needed):

```bash
node --check docs/app.js
node --check docs/qr.mjs
node --check docs/solspend-engine.mjs
node --check src/solspend-engine.mjs
npm test
```

To preview the static app locally:

```bash
npx serve docs
# or
python3 -m http.server 8080 --directory docs
```
