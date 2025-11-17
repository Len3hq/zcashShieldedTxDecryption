# Zcash Transaction Decryption Architecture

## Overview
The Zcash transaction decryption system is a layered architecture that enables wallet software to detect and decrypt shielded transactions. The core library responsible for this is **`zcash_note_encryption`**, with higher-level abstractions in **`zcash_client_backend`**.

## Core Components

### 1. **zcash_note_encryption** (Core Decryption Library)
**Location:** External crate (workspace dependency in librustzcash)

**Key Functions:**
- `try_note_decryption()` - Attempts to decrypt a note using an incoming viewing key
- `try_output_recovery_with_ovk()` - Recovers output using an outgoing viewing key
- `batch::try_note_decryption()` - Batch decryption for multiple outputs
- `batch::try_compact_note_decryption()` - Batch decryption for compact block outputs

**Features:**
- Supports multiple shielded protocols (Sapling, Orchard)
- Trial decryption with IVKs and OVKs
- Batch processing for efficiency
- COMPACT_NOTE_SIZE and ENC_CIPHERTEXT_SIZE constants

### 2. **zcash_client_backend/src/decrypt.rs**
**Location:** `librustzcash/zcash_client_backend/src/decrypt.rs`

**Main Function:** `decrypt_transaction()`

```rust
pub fn decrypt_transaction<'a, P: consensus::Parameters, AccountId: Copy>(
    params: &P,
    height: BlockHeight,
    tx: &'a Transaction,
    ufvks: &HashMap<AccountId, UnifiedFullViewingKey>,
) -> DecryptedTransaction<'a, AccountId>
```

**Purpose:**
- Scans a transaction for decryptable information using a set of UFVKs
- Attempts decryption using three methods per output:
  1. **External IVK** (incoming) → `TransferType::Incoming`
  2. **Internal IVK** (change) → `TransferType::WalletInternal`
  3. **OVK** (outgoing) → `TransferType::Outgoing`

**Supported Bundles:**
- Sapling bundle outputs
- Orchard bundle actions (when `orchard` feature enabled)

**Key Structures:**

```rust
#[derive(Debug, Copy, Clone, PartialEq, Eq)]
pub enum TransferType {
    Incoming,       // Received on external address
    WalletInternal, // Received on internal address (change)
    Outgoing,       // Decrypted via OVK (sent by wallet)
}

pub struct DecryptedOutput<Note, AccountId> {
    index: usize,
    note: Note,
    account: AccountId,
    memo: MemoBytes,
    transfer_type: TransferType,
}
```

### 3. **zcash_client_backend/src/scan.rs**
**Location:** `librustzcash/zcash_client_backend/src/scan.rs`

**Purpose:** Batch scanning infrastructure for efficient parallel decryption

**Key Traits:**
- `Decryptor<D, Output>` - Generic decryption interface
  - `FullDecryptor` - For full transaction outputs (includes memos)
  - `CompactDecryptor` - For compact block outputs (no memos)

**Batch Processing:**
```rust
pub trait Decryptor<D: BatchDomain, Output> {
    type Memo;
    fn batch_decrypt<IvkTag: Clone>(
        tags: &[IvkTag],
        ivks: &[D::IncomingViewingKey],
        outputs: &[(D, Output)],
    ) -> impl Iterator<Item = Option<DecryptedOutput<IvkTag, D, Self::Memo>>>;
}
```

### 4. **zcash_client_backend/src/scanning.rs**
**Location:** `librustzcash/zcash_client_backend/src/scanning.rs`

**Purpose:** High-level block scanning interface for compact blocks

**Key Functions:**
- Scans compact blocks for decryptable outputs
- Manages scanning keys (Sapling and Orchard)
- Produces `ScannedBlock` with decrypted notes

**Key Trait:** `ScanningKeyOps<D, AccountId, Nf>`

```rust
pub trait ScanningKeyOps<D: Domain, AccountId, Nf> {
    fn prepare(&self) -> D::IncomingViewingKey;
    fn account_id(&self) -> &AccountId;
    fn key_scope(&self) -> Option<Scope>;
    fn nf(&self, note: &D::Note, note_position: Position) -> Option<Nf>;
}
```

## Decryption Flow

### For Full Transactions:

```
Transaction → decrypt_transaction() 
    ↓
For each UFVK:
    ├─ Extract Sapling DFVKs
    │   └─ For each output:
    │       ├─ Try external IVK decryption
    │       ├─ Try internal IVK decryption (change)
    │       └─ Try OVK recovery (outgoing)
    │
    └─ Extract Orchard FVKs
        └─ For each action:
            ├─ Try external IVK decryption
            ├─ Try internal IVK decryption (change)
            └─ Try OVK recovery (outgoing)
    ↓
DecryptedTransaction with DecryptedOutput items
```

### For Compact Blocks:

```
CompactBlock → scan_block()
    ↓
Batch prepare incoming viewing keys
    ↓
For each compact output:
    └─ Try compact note decryption (faster, no memo)
    ↓
ScannedBlock with detected notes
```

## Key Types and Domains

### Sapling Protocol
- **Domain:** `SaplingDomain::new(zip212_enforcement)`
- **IVK Type:** `sapling::SaplingIvk`
- **Note Type:** `sapling::Note`
- **Nullifier Type:** `sapling::Nullifier`
- **Output:** `CompactSaplingOutput` or `SaplingShieldedOutput`

### Orchard Protocol (when feature enabled)
- **Domain:** `OrchardDomain::for_action()`
- **IVK Type:** `orchard::keys::IncomingViewingKey`
- **Note Type:** `orchard::note::Note`
- **Nullifier Type:** `orchard::note::Nullifier`
- **Action:** `CompactAction` or `Action`

## Integration in WebZjs

### Wallet Synchronization Path:
```
WebWallet.sync()
    ↓
MemoryWallet::sync()
    ↓
zcash_client_backend::sync::run()
    ↓
scanning::scan_block() for each block
    ↓
decrypt_transaction() for each full transaction
    ↓
WalletWrite::insert_tx_data() - Store decrypted outputs
```

### Key Files in WebZjs:
- `crates/webzjs-wallet/src/wallet.rs` - Main wallet implementation
- `crates/webzjs-wallet/src/bindgen/wallet.rs` - WASM bindings
- Uses `zcash_client_backend` for actual decryption logic

## Relevant Crates and Dependencies

From `Cargo.toml`:
```toml
zcash_client_backend = { git = "https://github.com/ChainSafe/librustzcash", 
    features = ["sync", "lightwalletd-tonic", "wasm-bindgen", "orchard"] }
zcash_keys = { features = ["transparent-inputs", "orchard", "sapling", "unstable"] }
zcash_primitives = { ... }
zcash_note_encryption = { workspace = true }  # ← Core decryption library
sapling = { package = "sapling-crypto", version = "0.4" }
orchard = { ... }  # Optional Orchard support
```

## Key Cryptographic Operations

The decryption process involves:

1. **Key Derivation:**
   - Unified Spending Key (USK) → Unified Full Viewing Key (UFVK)
   - UFVK → Sapling/Orchard FVKs
   - FVK → Incoming Viewing Key (IVK) for each scope (External/Internal)
   - FVK → Outgoing Viewing Key (OVK)

2. **Note Decryption:**
   - Uses authenticated encryption (ChaCha20-Poly1305)
   - Incoming viewing key used for trial decryption
   - Each output attempts decryption with each IVK

3. **Output Recovery:**
   - Outgoing viewing key enables sender to recover note info from their own transactions
   - Allows wallet to see full transaction history

4. **Batch Decryption:**
   - Parallelized trial decryption
   - Efficient compact block scanning

## Entry Points for Custom Implementations

If you need to implement custom decryption logic:

1. **Low-level:** Use `zcash_note_encryption` functions directly
2. **Mid-level:** Implement custom `ScanningKeyOps<D, AccountId, Nf>`
3. **High-level:** Override wallet sync logic in `zcash_client_backend`

## ZIP References

- **ZIP 212:** Privacy and Security on Sapling (memo encryption)
- **ZIP 316:** Unified Addressing and Unified Full Viewing Keys
- **ZIP 321:** ZIP 321 Payment Request Format

## Performance Considerations

1. **Compact Block Scanning:** Fast, used for initial sync
   - No memo extraction (saves decryption time)
   - Parallel batch processing via `zcash_note_encryption::batch`

2. **Full Transaction Scanning:** Slower, used after sync
   - Includes memo extraction
   - Try decryption with multiple keys per output

3. **Parallelization:**
   - `rayon` used for parallel trial decryption
   - WebWorkers used in WebZjs for non-blocking UI
