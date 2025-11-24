# Stage 1: Build Rust binary
FROM rustlang/rust:nightly-slim as rust-builder
WORKDIR /app

# Install build dependencies (needed for some crates)
RUN apt-get update && apt-get install -y pkg-config libssl-dev && rm -rf /var/lib/apt/lists/*

# Copy source code
COPY librustzcash ./librustzcash
COPY zcash_tx_decryptor ./zcash_tx_decryptor

# Build release binary
WORKDIR /app/zcash_tx_decryptor
RUN cargo build --release

# Stage 2: Build Node.js API
FROM node:20-slim as node-builder
WORKDIR /app/api

# Install dependencies
COPY api/package.json api/package-lock.json ./
RUN npm ci

# Copy source and config
COPY api/tsconfig.json ./
COPY api/src ./src

# Build TypeScript
RUN npm run build

# Stage 3: Runtime
FROM node:20-slim
WORKDIR /app

# Install runtime dependencies
# libssl-dev might be needed if the rust binary links dynamically against openssl
RUN apt-get update && apt-get install -y ca-certificates openssl && rm -rf /var/lib/apt/lists/*

# Copy built Node app
COPY --from=node-builder /app/api/dist ./dist
COPY --from=node-builder /app/api/package.json ./package.json
COPY --from=node-builder /app/api/node_modules ./node_modules

# Copy built Rust binary
COPY --from=rust-builder /app/zcash_tx_decryptor/target/release/zcash-tx-decryptor ./zcash-tx-decryptor

# Set environment variables
ENV NODE_ENV=production
ENV DECRYPTOR_BIN=/app/zcash-tx-decryptor
ENV PORT=3001

EXPOSE 3001

CMD ["node", "dist/server.js"]
