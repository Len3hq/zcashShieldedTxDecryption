# Zcash Transaction Decryption - File Reference Guide

## Primary Decryption Library

### **zcash_note_encryption** (External Crate)
**Purpose:** Core cryptographic note encryption/decryption

**Key Functions:**
- `try_note_decryption()` - Single output decryption with IVK
- `try_output_recovery_with_ovk()` - Output recovery with OVK
- `batch::try_note_decryption()` - Batch decryption for full outputs
- `batch::try_compact_note_decryption()` - Batch decryption for compact blocks

**Supported Domains:**
- `SaplingDomain` - For Sapling protocol
- `OrchardDomain` - For Orchard protocol

**Repository:** https://github.com/zcash/librustzcash (core cryptography)

---

## ChainSafe librustzcash Fork

### **Repository:** https://github.com/ChainSafe/librustzcash
**Used by WebZjs:** `rev = "46e8ee0937b61fdbb417df7c663f62e6945d8090"`

---

## File Locations and Functions

### 1. **zcash_client_backend/src/decrypt.rs**
**Location:** `librustzcash/zcash_client_backend/src/decrypt.rs`

**Primary Function:**
```rust
pub fn decrypt_transaction<'a, P: consensus::Parameters, AccountId: Copy>(
    params: &P,
    height: BlockHeight,
    tx: &'a Transaction,
    ufvks: &HashMap<AccountId, UnifiedFullViewingKey>,
) -> DecryptedTransaction<'a, AccountId>
```

**Exported Types:**
- `TransferType` - Enum: Incoming, WalletInternal, Outgoing
- `DecryptedOutput<Note, AccountId>` - Struct containing decrypted note data
- `DecryptedTransaction<'a, AccountId>` - Result of decryption

**Line Range:** ~100-223 (core decryption logic)

**What It Does:**
- Iterates through all UFVKs in the wallet
- For each transaction output/action, attempts decryption with:
  1. External Incoming Viewing Key (IVK)
  2. Internal IVK (change/internal addresses)
  3. Outgoing Viewing Key (OVK)
- Returns `DecryptedTransaction` containing all matched outputs

**Dependencies:**
- `zcash_note_encryption::{try_note_decryption, try_output_recovery_with_ovk}`
- `sapling::note_encryption::{PreparedIncomingViewingKey, SaplingDomain}`
- `orchard::note_encryption::OrchardDomain` (when orchard feature enabled)

---

### 2. **zcash_client_backend/src/scan.rs**
**Location:** `librustzcash/zcash_client_backend/src/scan.rs`

**Purpose:** Batch scanning and decryption infrastructure

**Key Traits:**
```rust
pub(crate) trait Decryptor<D: BatchDomain, Output> {
    type Memo;
    fn batch_decrypt<IvkTag: Clone>(
        tags: &[IvkTag],
        ivks: &[D::IncomingViewingKey],
        outputs: &[(D, Output)],
    ) -> impl Iterator<Item = Option<DecryptedOutput<IvkTag, D, Self::Memo>>>;
}
```

**Implementations:**
- `FullDecryptor` - For full transaction outputs (includes memos)
  - Uses `batch::try_note_decryption()`
  - Size: `ENC_CIPHERTEXT_SIZE` (604 bytes)
  
- `CompactDecryptor` - For compact block outputs (no memos)
  - Uses `batch::try_compact_note_decryption()`
  - Size: `COMPACT_NOTE_SIZE` (44 bytes)

**Key Structures:**
- `DecryptedOutput<IvkTag, D, M>` - Single decrypted output
- `OutputReplier<IvkTag, D, M>` - Channel sender for results
- `BatchReceiver<IvkTag, D, M>` - Channel receiver for results

**Line Range:** ~1-200+ (batch infrastructure)

**Performance Features:**
- Parallel batch processing
- Channel-based communication for async handling
- Memory usage tracking via `DynamicUsage` trait

---

### 3. **zcash_client_backend/src/scanning.rs**
**Location:** `librustzcash/zcash_client_backend/src/scanning.rs`

**Purpose:** High-level block scanning interface

**Key Trait:**
```rust
pub trait ScanningKeyOps<D: Domain, AccountId, Nf> {
    fn prepare(&self) -> D::IncomingViewingKey;
    fn account_id(&self) -> &AccountId;
    fn key_scope(&self) -> Option<Scope>;
    fn nf(&self, note: &D::Note, note_position: Position) -> Option<Nf>;
}
```

**Implementations:**
- `ScanningKey<Ivk, Nk, AccountId>` - Generic scanning key wrapper
- `(AccountId, SaplingIvk)` - Simple tuple-based Sapling key
- `ScanningKey<sapling::SaplingIvk, sapling::NullifierDerivingKey, AccountId>` - Full Sapling key
- Orchard variants (when feature enabled)

**Key Structures:**
```rust
pub struct ScanningKeys<AccountId, IvkTag> {
    sapling: HashMap<IvkTag, Box<dyn ScanningKeyOps<SaplingDomain, ...>>>,
    #[cfg(feature = "orchard")]
    orchard: HashMap<IvkTag, Box<dyn ScanningKeyOps<OrchardDomain, ...>>>,
}
```

**Factory Methods:**
```rust
impl<AccountId: Copy + Eq + Hash + 'static> ScanningKeys<AccountId, (AccountId, Scope)> {
    pub fn from_account_ufvks(
        ufvks: impl IntoIterator<Item = (AccountId, UnifiedFullViewingKey)>,
    ) -> Self
}
```

**Line Range:** ~40-300+ (key management and scanning setup)

---

### 4. **zcash_client_backend/src/lib.rs**
**Location:** `librustzcash/zcash_client_backend/src/lib.rs`

**Module Declarations:**
```rust
pub mod decrypt;     // ← Core decryption functions
pub mod scan;        // ← Batch scanning infrastructure
pub mod scanning;    // ← High-level scanning interface
pub mod wallet;      // ← Wallet data structures
pub mod data_api;    // ← Database trait definitions
```

**Main Data Structure:**
```rust
pub struct DecryptedTransaction<'a, AccountId> {
    // Transaction data
    // Decrypted Sapling outputs
    // Decrypted Orchard outputs (when feature enabled)
}
```

---

### 5. **zcash_primitives/src/transaction/components/sapling.rs**
**Location:** `librustzcash/zcash_primitives/src/transaction/components/sapling.rs`

**Purpose:** Sapling bundle structure

**Key Types:**
- `SaplingBundle` - Bundle of shielded inputs and outputs
- `SaplingShieldedOutput` - Individual Sapling output (604 bytes encrypted)

---

### 6. **zcash_client_backend/src/data_api.rs**
**Location:** `librustzcash/zcash_client_backend/src/data_api.rs`

**Purpose:** Database and wallet interface

**Key Traits:**
- `WalletRead` - Read wallet data
- `WalletWrite` - Write wallet data (store decrypted transactions)
- `InputSource` - Source of unspent notes for transaction creation

**Functions:**
- `insert_tx_data()` - Store decrypted transaction outputs

---

## WebZjs Integration Points

### **crates/webzjs-wallet/src/wallet.rs**
**Location (in WebZjs repo):** `crates/webzjs-wallet/src/wallet.rs`

**Key Method:**
```rust
pub async fn sync(&self) -> Result<(), Error>
```

**What It Does:**
1. Spawns WebWorker for sync task
2. Calls `zcash_client_backend::sync::run()`
3. Which internally:
   - Fetches blocks from lightwalletd
   - Calls `scanning::scan_block()` for each block
   - Calls `decrypt_transaction()` for each full transaction
   - Stores results via wallet database

**Line Range:** ~176-290 (sync and account creation)

---

### **crates/webzjs-wallet/src/bindgen/wallet.rs**
**Location (in WebZjs repo):** `crates/webzjs-wallet/src/bindgen/wallet.rs`

**WASM Bindings:**
```rust
pub async fn sync(&self) -> Result<(), Error> {
    // WebWorker wrapper around wallet.rs sync
}

pub async fn create_proposed_transactions(
    &self,
    proposal: Proposal,
    seed_phrase: &str,
    account_hd_index: u32,
) -> Result<Vec<u8>, Error> {
    // Uses USK for transaction signing
}
```

**Line Range:** ~269-384

---

## Database Operations

### **zcash_client_memory/src/lib.rs**
**Location:** `librustzcash/zcash_client_memory/src/lib.rs`

**Purpose:** In-memory wallet database implementation

**Key Type:**
```rust
pub struct MemoryWalletDb<P: consensus::Parameters> {
    // Stores accounts, transactions, notes, etc.
}
```

**Implements:**
- `WalletRead` trait
- `WalletWrite` trait
- `InputSource` trait
- `WalletCommitmentTrees` trait

---

## Key Cryptographic Components

### **Unified Full Viewing Key (UFVK)**
**Used In:**
- `decrypt_transaction()` - Primary input
- `ScanningKeys::from_account_ufvks()` - Key setup

**Provides:**
- Sapling DFVKs (Diversifiable Full Viewing Keys)
- Orchard FVKs (Full Viewing Keys)
- Transparent account keys

**Derivation Chain:**
```
UnifiedSpendingKey (USK)
    ↓
UnifiedFullViewingKey (UFVK)
    ↓
├─ SaplingKey → to_ivk(Scope::External/Internal) → SaplingIvk
└─ OrchardKey → to_ivk(Scope::External/Internal) → orchard::keys::IncomingViewingKey
```

---

## Constants and Sizes

### **From zcash_note_encryption:**
```rust
pub const COMPACT_NOTE_SIZE: usize = 44;     // Compact block format
pub const ENC_CIPHERTEXT_SIZE: usize = 604;  // Full transaction format
```

### **Sizes Breakdown:**

**COMPACT_NOTE_SIZE (44 bytes):**
- 1 byte: Lead byte (version/type info)
- 11 bytes: Diversifier
- 32 bytes: Note ciphertext

**ENC_CIPHERTEXT_SIZE (604 bytes):**
- 1 byte: Lead byte
- 11 bytes: Diversifier
- 32 bytes: Note ciphertext
- 16 bytes: Poly1305 authentication tag
- 32 bytes: Ephemeral public key
- 512 bytes: Memo ciphertext

---

## Feature Flags

### **From Cargo.toml (zcash_client_backend):**
```toml
[features]
sync = ["lightwalletd-tonic", "async-trait", "futures-util"]
orchard = ["dep:orchard", "zcash_keys/orchard"]
transparent-inputs = ["zcash_keys/transparent-inputs", ...]
wasm-bindgen = ["time/wasm-bindgen"]
```

**WebZjs Uses:**
```toml
zcash_client_backend = { 
    features = ["sync", "lightwalletd-tonic", "wasm-bindgen", "orchard"] 
}
```

---

## Related ZIP Specifications

- **ZIP 32:** Hierarchical Deterministic Wallets (key derivation)
- **ZIP 212:** Privacy and Security on Sapling Transactions (memo encryption)
- **ZIP 316:** Unified Addressing and Unified Full Viewing Keys
- **ZIP 321:** Payment Request Format

---

## Quick Implementation Path

**For Understanding Decryption:**
1. Start: `zcash_client_backend/src/decrypt.rs` - Main entry point
2. Read: `zcash_client_backend/src/scanning.rs` - Key management
3. Reference: `zcash_client_backend/src/scan.rs` - Batch operations
4. Check: `zcash_note_encryption` crate (external) - Cryptographic primitives

**For WebZjs Integration:**
1. Start: `webzjs/crates/webzjs-wallet/src/bindgen/wallet.rs` - Entry point
2. Check: `crates/webzjs-wallet/src/wallet.rs` - Core wallet logic
3. Trace: `zcash_client_backend::sync::run()` - Sync implementation
4. Result: Decrypted transactions stored in `MemoryWalletDb`

---

## Testing and Debugging

### **Test Files:**
- `zcash_client_backend/src/data_api/testing/` - Test utilities
- `zcash_primitives/benches/note_decryption.rs` - Performance benchmarks

### **Logging:**
Uses `tracing` crate for logging:
- `tracing::debug!()` - Detailed debugging
- `tracing::trace!()` - Very detailed tracing
- `tracing::info!()` - General information
