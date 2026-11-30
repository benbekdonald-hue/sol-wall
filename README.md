# SolPay IDR

Multi-chain on-chain crypto wallet (Solana, Ethereum, Layer 2 networks, and USDC/USDT) with automated QRIS IDR conversion, dynamic gas estimation, DEX swaps, encrypted cross-device vault sync, and detailed transaction analytics.

## Features

- **Multi-Chain On-Chain Wallet**: Supports Solana (`SOL`, `USDC`, `USDT`) and EVM L1/L2 assets (`Ethereum`, `Arbitrum`, `Base`, `Optimism`, `Polygon`, `BNB Chain`, `Avalanche`), with HD Seed Phrase, MetaMask/Phantom extension connection, or watch-only addresses.
- **QRIS Instant Payment**: Scans or parses Indonesian QRIS payloads and automatically converts Solana `USDC`/`USDT` to IDR using live market rates.
- **On-Chain DEX Swap & Dynamic Fee Estimator**: Live Uniswap V3 / Jupiter quotes and congestion-aware `Low` / `Standard` / `Fast` fee tiers.
- **Layered Security**:
  - Verified Google Sign-In via Firebase Authentication.
  - Per-user isolated Firestore persistence with owner-only `firestore.rules`.
  - Client-side AES-256-GCM + PBKDF2 vault encryption locked by each owner's custom password.
  - Configurable biometric verification and Power Saver mode.
- **Transaction History & Analytics**: Monthly QRIS category distribution chart (`Recharts`) and formula-safe CSV export.

## Setup for Local Development

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure environment & Firebase**:
   - Copy `.env.example` to `.env`:
     ```bash
     cp .env.example .env
     ```
   - Either copy `firebase-applet-config.example.json` to `firebase-applet-config.json` and fill in your Firebase Web App credentials, **or** populate `FIREBASE_PROJECT_ID` and `VITE_FIREBASE_*` in `.env`.
   - Deploy `firestore.rules` to your Firebase project and enable **Google Sign-In** in Firebase Authentication.

3. **Run development server**:
   ```bash
   npm run dev
   ```

4. **Type-check and build for production**:
   ```bash
   npm run lint
   npm run build
   npm start
   ```

## Security Practices Before Publishing

- Never commit `.env` or `firebase-applet-config.json` (both are listed in `.gitignore`).
- In Google Cloud Console, restrict your Firebase Web API key using **HTTP referrers** and **API restrictions** (Firebase Auth / Firestore APIs only).
- Review `firestore.rules` and Firebase **Authorized Domains** before broad public deployment.
