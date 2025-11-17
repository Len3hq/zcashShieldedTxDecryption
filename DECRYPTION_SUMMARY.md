# Zcash Transaction Decryption - Executive Summary

## What You Need to Know

The Zcash transaction decryption system is implemented across multiple libraries and uses a **trial decryption** approach where each wallet attempts to decrypt transaction outputs using its keys until a match is found.

---

## The Core Library: `zcash_note_encryption`

This is the **fundamental cryptographic library** that handles all note encryption/decryption operations. It's maintained by the Zcash project and used by all Zcash wallets.

**Key Functions:**
- `try_note_decryption()` - Try to decrypt a note with an Incoming Viewing Key (IVK)
- `try_output_recovery_with_ovk()` - Recover outgoing transaction info with Outgoing Viewing Key (OVK)
- `batch::try_note_decryption()` - Batch decrypt multiple outputs
- `batch::try_compact_note_decryption()` - Fast batch decryption for compact blocks

**The Core Concept:**
Zcash uses **public-key cryptography** where transactions are encrypted so that only the recipient (with their private key) can decrypt them. The wallet doesn't need the spending key to detect received funds—it only needs the **Incoming Viewing Key (IVK)**.

---

## High-Level Architecture

```
zcash_note_encryption (cryptographic primitives)
    ↓
zcash_client_backend/src/decrypt.rs (high-level decryption)
    ↓
zcash_client_backend/src/scanning.rs (key management)
    ↓
zcash_client_backend::sync::run() (wallet sync)
    ↓
WebZjs wallet (browser-based wallet)
```

---

## The Decryption Process

### For Each Transaction:
1. **Get Unified Full Viewing Key (UFVK)** from wallet account
2. **Derive Keys:**
   - Extract Sapling DFVKs and Orchard FVKs
   - Create Incoming Viewing Keys (IVKs) for External and Internal scopes
   - Create Outgoing Viewing Key (OVK)

3. **For Each Output in Transaction:**
   - Try decrypt with External IVK → If success: **Incoming** transaction
   - Try decrypt with Internal IVK → If success: **Change/Internal** transaction
   - Try recover with OVK → If success: **Outgoing** transaction (sent by this wallet)
   - If all fail: Not related to this wallet

### Result:
`DecryptedOutput` containing:
- The note (payment information)
- The memo (attached message)
- Transfer type (incoming/internal/outgoing)
- Account ID and output index

---

## Key Data Structures

### TransferType
```rust
Incoming       // Received on external address
WalletInternal // Received on internal address (change)
Outgoing       // Sent by this wallet (recovered via OVK)
```

### DecryptedOutput
Contains:
- **note**: The actual payment (amount, address, etc.)
- **memo**: Attached message (max 512 bytes)
- **transfer_type**: Type of transaction
- **account**: Which wallet account this belongs to
- **index**: Position in the transaction

---

## Key Types Explained

### Unified Full Viewing Key (UFVK)
- Public key derived from seed phrase
- Can detect received funds without spending ability
- Contains separate keys for different protocols:
  - Sapling DFVKs (for Sapling shielded transactions)
  - Orchard FVKs (for newer Orchard shielded transactions)
  - Transparent keys (for t-addresses)

### Incoming Viewing Key (IVK)
- Used for trial decryption
- Enables viewing received notes
- Cannot spend funds
- Derived from UFVK for External and Internal scopes

### Outgoing Viewing Key (OVK)
- Enables sender to see their own outgoing transactions
- Can recover payment information from transactions sender created
- Different from receiving capability

---

## File Organization in ChainSafe librustzcash

| File | Purpose | Main Function |
|------|---------|---------------|
| `zcash_client_backend/src/decrypt.rs` | Core decryption logic | `decrypt_transaction()` |
| `zcash_client_backend/src/scanning.rs` | Key management | `ScanningKeys::from_account_ufvks()` |
| `zcash_client_backend/src/scan.rs` | Batch processing | `Decryptor` trait implementations |
| `zcash_client_backend/src/data_api.rs` | Wallet interface | `WalletRead`, `WalletWrite` traits |
| `zcash_client_memory/src/lib.rs` | In-memory storage | `MemoryWalletDb` |

---

## WebZjs Implementation

WebZjs wraps these Zcash libraries and exposes them to JavaScript/WebAssembly:

```
User calls wallet.sync()
    ↓
Spawns WebWorker (non-blocking)
    ↓
Calls zcash_client_backend::sync::run()
    ↓
For each block:
  - Calls scanning::scan_block()
  - Calls decrypt_transaction()
    ↓
Stores decrypted transactions in MemoryWalletDb
    ↓
wallet.get_balance() returns decrypted funds
```

---

## Cryptographic Details

### Trial Decryption Process
1. **Input:** Transaction output (encrypted blob ~604 bytes)
2. **Try:** Use IVK to attempt decryption with ChaCha20-Poly1305
3. **Output:** Either:
   - Success: Decrypted note + memo
   - Failure: None (not for this wallet)

### Why Trial Decryption Works
- Each IVK can only decrypt notes sent to its corresponding address
- Attempting decryption is **deterministic** (always succeeds or fails for same input)
- **No false positives** - if it decrypts, it's definitely for this wallet
- **Privacy preserved** - observer can't tell if transaction is yours

### Optimization: Batch Processing
- Multiple outputs decrypted in parallel
- Shared computation between outputs
- Significant speedup (10-100x) for large blocks

---

## Constants

| Name | Value | Usage |
|------|-------|-------|
| `COMPACT_NOTE_SIZE` | 44 bytes | Compact block format (no memo) |
| `ENC_CIPHERTEXT_SIZE` | 604 bytes | Full transaction format (with memo) |

### 604-byte breakdown:
- 1 byte: Lead byte (type info)
- 11 bytes: Diversifier (part of address)
- 32 bytes: Note ciphertext
- 16 bytes: Poly1305 auth tag
- 32 bytes: Ephemeral key
- 512 bytes: Memo ciphertext

---

## Protocols Supported

### Sapling (Legacy Shielded Protocol)
- Uses `SaplingDomain` for decryption
- `SaplingIvk` for trial decryption
- `sapling::Note` for payment data
- Supported since 2018

### Orchard (Newer Shielded Protocol)
- Uses `OrchardDomain` for decryption
- `orchard::keys::IncomingViewingKey` for trial decryption
- `orchard::note::Note` for payment data
- More compact, faster proofs
- Enabled via `orchard` feature flag

### Transparent (T-addresses)
- Public blockchain addresses
- No decryption needed (not private)
- Addresses tracked directly

---

## Performance Characteristics

### Compact Block Scanning (Initial Sync)
- **Speed:** ~1-10ms per block
- **Reason:** Smaller outputs (44 bytes vs 604)
- **Trade-off:** No memo information

### Full Transaction Scanning (After Sync)
- **Speed:** ~10-100ms per transaction
- **Reason:** Larger outputs (604 bytes)
- **Benefit:** Full memo information

### Parallelization
- **Method:** Rayon for CPU parallelization
- **WebZjs:** WebWorkers for non-blocking UI
- **Scaling:** Linear improvement with available cores

---

## Security Properties

1. **Incoming Viewing Key Security:**
   - Cannot spend funds
   - Cannot create valid transactions
   - Safe to share with trusted parties
   - Reveals all received transactions

2. **Outgoing Viewing Key Security:**
   - Cannot spend or receive
   - Only shows transactions sender created
   - Allows tax compliance monitoring
   - Does NOT reveal recipient information

3. **Full Spending Key Security:**
   - Can spend funds
   - MUST be kept secret
   - Never share (not even with light client)

---

## Feature Flags Used by WebZjs

```toml
[features]
sync = ["lightwalletd-tonic", "async-trait", "futures-util"]
orchard = ["dep:orchard", "zcash_keys/orchard"]
wasm-bindgen = ["time/wasm-bindgen"]
```

**All enabled in WebZjs Cargo.toml**

---

## Related ZIPs (Zcash Improvement Proposals)

| ZIP | Topic | Relevance |
|-----|-------|-----------|
| ZIP 32 | HD Wallets | Key derivation (IVK/OVK generation) |
| ZIP 212 | Sapling Privacy | Memo encryption details |
| ZIP 316 | Unified Addressing | UFVK structure and derivation |
| ZIP 321 | Payment Format | ZIP-encoded transactions |

---

## Common Issues and Solutions

### Issue: Decryption is slow
- **Solution:** Initial sync uses compact blocks (faster)
- **Solution:** Use batch decryption instead of single outputs

### Issue: Nothing is decrypted
- **Solution:** Check that UFVK is correct and derived from seed
- **Solution:** Verify birthday height is set correctly
- **Solution:** Ensure you're using correct network (mainnet/testnet)

### Issue: Only seeing some transactions
- **Solution:** Wallet might still be syncing (sync is async)
- **Solution:** Verify OVK is enabled for outgoing detection
- **Solution:** Check internal/change addresses are being scanned

---

## Entry Points for Custom Development

### If You Want To:
1. **Use decryption in Rust:** 
   - Import `zcash_client_backend::decrypt::decrypt_transaction()`
   - Pass UFVK and transaction

2. **Add custom scanning logic:**
   - Implement `ScanningKeyOps` trait
   - Use in `ScanningKeys` creation

3. **Optimize decryption:**
   - Use batch functions from `scan.rs`
   - Leverage `rayon` for parallelization

4. **Debug decryption:**
   - Enable `RUST_LOG=debug` for tracing output
   - Check `zcash_note_encryption` crate directly

---

## Repository References

**Primary:** https://github.com/zcash/librustzcash
- Contains `zcash_client_backend`, `zcash_primitives`, etc.

**ChainSafe Fork:** https://github.com/ChainSafe/librustzcash
- Used by WebZjs (rev = "46e8ee0937b61fdbb417df7c663f62e6945d8090")
- Contains WASM-specific modifications

**WebZjs:** https://github.com/ChainSafe/WebZjs
- Browser wallet using decryption library

**zcash_note_encryption:** Part of librustzcash
- Core cryptographic primitives
- Implements trial decryption logic

---

## Summary

**In one sentence:** Zcash transaction decryption uses incoming viewing keys to attempt trial decryption of each transaction output until finding matches belonging to the wallet.

**Key concepts:**
- Trial decryption is fast and secure
- No false positives
- Supports multiple protocols (Sapling, Orchard)
- Batch processing enables efficient scanning
- WebZjs brings this to the browser

**To understand it:**
1. Read: `decrypt.rs` - How decryption works
2. Study: `scanning.rs` - How keys are managed
3. Reference: `scan.rs` - How batching works
4. Look: `zcash_note_encryption` - How cryptography works
