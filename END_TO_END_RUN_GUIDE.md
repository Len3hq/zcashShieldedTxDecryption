# ZcashHashtx End-to-End Run Guide

This guide walks through running the full stack in this repository:

- **Rust CLI**: `zcash_tx_decryptor` – decrypts/analyzes individual Zcash transactions
- **Node API**: simple HTTP API that wraps the Rust decryptor and pulls raw transactions from GetBlock
- **(Optional) Web frontends**: WebZjs browser wallet and Zcash Snap (vendored here as `WebZjs/`)

You can follow only the parts you need:

- CLI only → Sections 1–3
- CLI + API → Sections 1–4
- WebZjs tooling → Section 5

---

## 1. Prerequisites

### System

- Linux/macOS (Windows WSL is typically fine)
- Git

### Rust toolchain

Used for the `zcash_tx_decryptor` CLI.

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
source "$HOME/.cargo/env"

# Optional: confirm
rustc --version
cargo --version
```

### Node.js & package managers

The API and WebZjs tooling require Node:

- Node **>=18**
- `npm` (comes with Node)
- `yarn` for the WebZjs workspace (optional but recommended)

Check:

```bash
node -v
npm -v
yarn -v  # if installed
```

### System libraries (for Rust deps)

On Ubuntu/Debian:

```bash
sudo apt-get update
sudo apt-get install -y libssl-dev pkg-config
```

On other distros, install the equivalent OpenSSL development package.

---

## 2. Build the Rust Zcash Transaction Decryptor CLI

The Rust CLI lives in `zcash_tx_decryptor/`.

### 2.1 Build

```bash
cd /home/realist/projects/zcashhashtx/zcash_tx_decryptor
cargo build --release
```

This produces the binary:

- `zcash_tx_decryptor/target/release/zcash-tx-decryptor`

### 2.2 Smoke test

```bash
./target/release/zcash-tx-decryptor --help
```

You should see the CLI usage help. If this fails, resolve any Rust or OpenSSL errors before continuing.

---

## 3. Use the CLI Directly

### 3.1 Inputs you need

To analyze a transaction you need:

- **TXID** – 64-hex-character transaction ID
- **UFVK** – Unified Full Viewing Key (starts with `uview1` for mainnet or `uviewtest1` for testnet)
- **Raw transaction hex** – full hex-encoded transaction

You can obtain these from Zcash explorers or your wallet.

### 3.2 Basic syntax

```bash
./target/release/zcash-tx-decryptor \
  --txid <TXID> \
  --ufvk <UFVK> \
  --raw-tx <RAW_TX_HEX> \
  [--height BLOCK_HEIGHT] \
  [--format json|pretty]
```

- `--format pretty` → human-readable box-style output
- `--format json` → machine-readable JSON

### 3.3 Example: pretty output

```bash
./target/release/zcash-tx-decryptor \
  --txid "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef" \
  --ufvk "uview1..." \
  --raw-tx "0400..." \
  --height 2500000 \
  --format pretty
```

### 3.4 Example: JSON output to file

```bash
./target/release/zcash-tx-decryptor \
  --txid "..." \
  --ufvk "..." \
  --raw-tx "..." \
  --format json > transaction_data.json
```

For more details on fields and limitations, see `zcash_tx_decryptor/README.md` and `QUICK_START.md`.

---

## 4. Run the HTTP API (Node server)

The API is a small Express service in `api/` that:

1. Accepts a TXID + UFVK
2. Fetches the raw transaction from **GetBlock** via JSON-RPC
3. Spawns the Rust `zcash-tx-decryptor` binary to analyze the transaction
4. Returns the analysis result via a job endpoint

### 4.1 Configure environment

Go to the API directory:

```bash
cd /home/realist/projects/zcashhashtx/api
```

There is a `.env` file already present. Open it and set:

```ini
PORT=8080

# Full GetBlock endpoint URL, including your project key
# Example: https://go.getblock.io/YOUR_GETBLOCK_PROJECT_KEY/
GETBLOCK_ENDPOINT=https://go.getblock.io/YOUR_GETBLOCK_PROJECT_KEY/

# Path to the decryptor binary, relative to api/src
DECRYPTOR_BIN=../zcash_tx_decryptor/target/release/zcash-tx-decryptor
```

**Important:**

- Replace `YOUR_GETBLOCK_PROJECT_KEY` with your actual key.
- Ensure the `DECRYPTOR_BIN` path matches where you built the Rust binary.

### 4.2 Install dependencies

```bash
cd /home/realist/projects/zcashhashtx/api
npm install
```

This installs Express, TypeScript, ts-node, and type definitions.

### 4.3 Run in development mode

You can run the TypeScript server directly via `ts-node`:

```bash
npm run dev
```

This executes `src/server.ts` and starts the API on `PORT` (default 8080).

### 4.4 Build and run in production mode (optional)

To compile TypeScript to JavaScript and run with Node:

```bash
# Build
npm run build

# Start compiled server
npm start
```

This uses the `dist/server.js` output.

### 4.5 API workflow

The server exposes a single endpoint that performs the full flow synchronously:

#### 4.5.1 Decrypt a transaction

`POST /decrypt`

Body:

```json
{
  "txid": "<TXID>",
  "ufvk": "<UFVK>",
  "height": 2500000
}
```

- `txid` and `ufvk` are **required**
- `height` is optional; defaults to `2_500_000` if not specified

Example:

```bash
curl -X POST http://localhost:8080/decrypt \
  -H "Content-Type: application/json" \
  -d '{
    "txid": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    "ufvk": "uview1...",
    "height": 2500000
  }'
```

Successful response (HTTP 200) returns the JSON produced by `zcash-tx-decryptor` directly, for example:

```json
{
  "transaction_id": "a1b2c3d4...",
  "amount_zec": 0.0,
  "fee_zec": 0.0,
  "block_height": 2500000,
  "outputs": [
    {
      "protocol": "Sapling",
      "transfer_type": "Incoming",
      "index": 0
    }
  ]
}
```

On error (HTTP 500) the server returns:

```json
{
  "status": "error",
  "error": "error message from GetBlock or the decryptor"
}
```

### 4.6 How it works internally

`api/src/server.ts`:

- `fetchRawTx(txid)` – POSTs a JSON-RPC `getrawtransaction` call to `GETBLOCK_ENDPOINT`
- `runDecryptor(...)` – spawns the Rust binary with `--format json` and parses stdout
- `/decrypt` POST handler – validates input, fetches the raw transaction, runs the decryptor, and returns its JSON output directly

---

## 5. (Optional) WebZjs Web Wallet & Snap

The `WebZjs/` directory is a vendored copy of ChainSafe's WebZjs monorepo. You generally don't need to modify it to use the CLI or API, but you can run it if you want a browser wallet or to experiment with WebZjs directly.

### 5.1 Install workspace dependencies

```bash
cd /home/realist/projects/zcashhashtx/WebZjs
yarn install
```

This installs dependencies for the root and all workspaces under `packages/`.

### 5.2 Run the web wallet + Snap in dev mode

From the `WebZjs` root:

```bash
yarn web-wallet:dev
```

This runs:

- `@chainsafe/webzjs-web-wallet` dev server
- `@chainsafe/webzjs-zcash-snap` in watch mode

Once running, the web wallet is typically available at `http://localhost:3000`.

For package-specific details, see:

- `WebZjs/packages/web-wallet/README.md`
- `WebZjs/packages/snap/README.md`
- `WebZjs/README.md`

---

## 6. Putting It All Together

A typical end-to-end flow looks like this:

1. **Build CLI**
   - `cd zcash_tx_decryptor && cargo build --release`
2. **Configure API**
   - Set `GETBLOCK_ENDPOINT` and `DECRYPTOR_BIN` in `api/.env`
3. **Run API**
   - `cd api && npm install && npm run dev`
4. **Trigger analysis**
   - `POST /decrypt` with TXID + UFVK (+ optional height)
5. **(Optional)**: Run WebZjs web wallet for a browser-based experience.

This gives you a full path from raw Zcash TXIDs to decrypted, structured transaction analysis via both CLI and HTTP API.