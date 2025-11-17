# Zcash Transaction Decryption - Code Examples

## 1. Core Decryption Function (from zcash_client_backend)

### Full Transaction Decryption

**File:** `librustzcash/zcash_client_backend/src/decrypt.rs`

```rust
pub fn decrypt_transaction<'a, P: consensus::Parameters, AccountId: Copy>(
    params: &P,
    height: BlockHeight,
    tx: &'a Transaction,
    ufvks: &HashMap<AccountId, UnifiedFullViewingKey>,
) -> DecryptedTransaction<'a, AccountId> {
    let zip212_enforcement = zip212_enforcement(params, height);
    let sapling_bundle = tx.sapling_bundle();
    
    // Decrypt Sapling outputs
    let sapling_outputs = sapling_bundle
        .iter()
        .flat_map(|bundle| {
            ufvks
                .iter()
                .flat_map(|(account, ufvk)| {
                    ufvk.sapling()
                        .into_iter()
                        .map(|dfvk| (*account, dfvk))
                })
                .flat_map(|(account, dfvk)| {
                    let sapling_domain = SaplingDomain::new(zip212_enforcement);
                    
                    // Prepare IVKs for external and internal addresses
                    let ivk_external =
                        PreparedIncomingViewingKey::new(&dfvk.to_ivk(Scope::External));
                    let ivk_internal =
                        PreparedIncomingViewingKey::new(&dfvk.to_ivk(Scope::Internal));
                    let ovk = dfvk.fvk().ovk;

                    bundle
                        .shielded_outputs()
                        .iter()
                        .enumerate()
                        .flat_map(move |(index, output)| {
                            // Try external IVK (incoming)
                            try_note_decryption(&sapling_domain, &ivk_external, output)
                                .map(|ret| (ret, TransferType::Incoming))
                                // Try internal IVK (change)
                                .or_else(|| {
                                    try_note_decryption(&sapling_domain, &ivk_internal, output)
                                        .map(|ret| (ret, TransferType::WalletInternal))
                                })
                                // Try OVK recovery (sent by this wallet)
                                .or_else(|| {
                                    try_output_recovery_with_ovk(
                                        &sapling_domain,
                                        &ovk,
                                        output,
                                        output.cv(),
                                        output.out_ciphertext(),
                                    )
                                    .map(|ret| (ret, TransferType::Outgoing))
                                })
                                .into_iter()
                                .map(move |((note, _, memo), transfer_type)| {
                                    DecryptedOutput::new(
                                        index,
                                        note,
                                        account,
                                        MemoBytes::from_bytes(&memo)
                                            .expect("correct length"),
                                        transfer_type,
                                    )
                                })
                        })
                })
        })
        .collect();

    // Similar logic for Orchard bundle if feature is enabled
    #[cfg(feature = "orchard")]
    let orchard_bundle = tx.orchard_bundle();
    #[cfg(feature = "orchard")]
    let orchard_outputs = orchard_bundle
        .iter()
        .flat_map(|bundle| {
            ufvks
                .iter()
                .flat_map(|(account, ufvk)| {
                    ufvk.orchard()
                        .into_iter()
                        .map(|fvk| (*account, fvk))
                })
                .flat_map(|(account, fvk)| {
                    let ivk_external = orchard::keys::PreparedIncomingViewingKey::new(
                        &fvk.to_ivk(Scope::External),
                    );
                    let ivk_internal = orchard::keys::PreparedIncomingViewingKey::new(
                        &fvk.to_ivk(Scope::Internal),
                    );
                    let ovk = fvk.to_ovk(Scope::External);

                    bundle
                        .actions()
                        .iter()
                        .enumerate()
                        .flat_map(move |(index, action)| {
                            let domain = OrchardDomain::for_action(action);
                            try_note_decryption(&domain, &ivk_external, action)
                                .map(|ret| (ret, TransferType::Incoming))
                                .or_else(|| {
                                    try_note_decryption(&domain, &ivk_internal, action)
                                        .map(|ret| (ret, TransferType::WalletInternal))
                                })
                                .or_else(|| {
                                    try_output_recovery_with_ovk(
                                        &domain,
                                        &ovk,
                                        action,
                                        action.cv_net(),
                                        &action.encrypted_note().out_ciphertext,
                                    )
                                    .map(|ret| (ret, TransferType::Outgoing))
                                })
                                .into_iter()
                                .map(move |((note, _, memo), transfer_type)| {
                                    DecryptedOutput::new(
                                        index,
                                        note,
                                        account,
                                        MemoBytes::from_bytes(&memo)
                                            .expect("correct length"),
                                        transfer_type,
                                    )
                                })
                        })
                })
        })
        .collect();

    DecryptedTransaction::new(
        Some(height),
        tx,
        sapling_outputs,
        #[cfg(feature = "orchard")]
        orchard_outputs,
    )
}
```

## 2. Key Types and Structures

### TransferType Enum

```rust
#[derive(Debug, Copy, Clone, PartialEq, Eq)]
pub enum TransferType {
    /// Output received on external address via IVK decryption
    Incoming,
    /// Output received on internal address (change) via IVK trial decryption
    WalletInternal,
    /// Output decrypted via OVK (sender recovery, wallet-created tx)
    Outgoing,
}
```

### DecryptedOutput Structure

```rust
pub struct DecryptedOutput<Note, AccountId> {
    index: usize,
    note: Note,
    account: AccountId,
    memo: MemoBytes,
    transfer_type: TransferType,
}

impl<Note, AccountId> DecryptedOutput<Note, AccountId> {
    pub fn new(
        index: usize,
        note: Note,
        account: AccountId,
        memo: MemoBytes,
        transfer_type: TransferType,
    ) -> Self {
        Self {
            index,
            note,
            account,
            memo,
            transfer_type,
        }
    }

    pub fn index(&self) -> usize {
        self.index
    }

    pub fn note(&self) -> &Note {
        &self.note
    }

    pub fn account(&self) -> &AccountId {
        &self.account
    }

    pub fn memo(&self) -> &MemoBytes {
        &self.memo
    }

    pub fn transfer_type(&self) -> TransferType {
        self.transfer_type
    }
}
```

## 3. Batch Decryption (from scan.rs)

### Full Decryptor for Transaction Outputs

```rust
pub(crate) struct FullDecryptor;

impl<D: BatchDomain, Output: ShieldedOutput<D, ENC_CIPHERTEXT_SIZE>> 
    Decryptor<D, Output> for FullDecryptor
{
    type Memo = D::Memo;

    fn batch_decrypt<IvkTag: Clone>(
        tags: &[IvkTag],
        ivks: &[D::IncomingViewingKey],
        outputs: &[(D, Output)],
    ) -> impl Iterator<Item = Option<DecryptedOutput<IvkTag, D, Self::Memo>>> {
        batch::try_note_decryption(ivks, outputs)
            .into_iter()
            .map(|res| {
                res.map(|((note, recipient, memo), ivk_idx)| DecryptedOutput {
                    ivk_tag: tags[ivk_idx].clone(),
                    recipient,
                    note,
                    memo,
                })
            })
    }
}
```

### Compact Decryptor for Block Outputs (Faster)

```rust
pub(crate) struct CompactDecryptor;

impl<D: BatchDomain, Output: ShieldedOutput<D, COMPACT_NOTE_SIZE>> 
    Decryptor<D, Output> for CompactDecryptor
{
    type Memo = ();  // No memo in compact blocks

    fn batch_decrypt<IvkTag: Clone>(
        tags: &[IvkTag],
        ivks: &[D::IncomingViewingKey],
        outputs: &[(D, Output)],
    ) -> impl Iterator<Item = Option<DecryptedOutput<IvkTag, D, Self::Memo>>> {
        batch::try_compact_note_decryption(ivks, outputs)
            .into_iter()
            .map(|res| {
                res.map(|((note, recipient), ivk_idx)| DecryptedOutput {
                    ivk_tag: tags[ivk_idx].clone(),
                    recipient,
                    note,
                    memo: (),
                })
            })
    }
}
```

## 4. Scanning Key Operations (from scanning.rs)

### Sapling Scanning Key Implementation

```rust
impl<AccountId> ScanningKeyOps<SaplingDomain, AccountId, sapling::Nullifier>
    for ScanningKey<sapling::SaplingIvk, sapling::NullifierDerivingKey, AccountId>
{
    fn prepare(&self) -> sapling::note_encryption::PreparedIncomingViewingKey {
        sapling::note_encryption::PreparedIncomingViewingKey::new(&self.ivk)
    }

    fn nf(&self, note: &sapling::Note, position: Position) -> Option<sapling::Nullifier> {
        self.nk.as_ref().map(|key| note.nf(key, position.into()))
    }

    fn account_id(&self) -> &AccountId {
        &self.account_id
    }

    fn key_scope(&self) -> Option<Scope> {
        self.key_scope
    }
}
```

### Building ScanningKeys from UFVKs

```rust
impl<AccountId: Copy + Eq + Hash + 'static> ScanningKeys<AccountId, (AccountId, Scope)> {
    pub fn from_account_ufvks(
        ufvks: impl IntoIterator<Item = (AccountId, UnifiedFullViewingKey)>,
    ) -> Self {
        let mut sapling: HashMap<
            (AccountId, Scope),
            Box<dyn ScanningKeyOps<SaplingDomain, AccountId, sapling::Nullifier>>,
        > = HashMap::new();
        
        #[cfg(feature = "orchard")]
        let mut orchard: HashMap<
            (AccountId, Scope),
            Box<dyn ScanningKeyOps<OrchardDomain, AccountId, orchard::note::Nullifier>>,
        > = HashMap::new();

        for (account_id, ufvk) in ufvks {
            // Setup Sapling keys
            if let Some(dfvk) = ufvk.sapling() {
                for scope in [Scope::External, Scope::Internal] {
                    sapling.insert(
                        (account_id, scope),
                        Box::new(ScanningKey {
                            ivk: dfvk.to_ivk(scope),
                            nk: Some(dfvk.to_nk(scope)),
                            account_id,
                            key_scope: Some(scope),
                        }),
                    );
                }
            }

            // Setup Orchard keys
            #[cfg(feature = "orchard")]
            if let Some(fvk) = ufvk.orchard() {
                for scope in [Scope::External, Scope::Internal] {
                    orchard.insert(
                        (account_id, scope),
                        Box::new(ScanningKey {
                            ivk: fvk.to_ivk(scope),
                            nk: Some(fvk.clone()),
                            account_id,
                            key_scope: Some(scope),
                        }),
                    );
                }
            }
        }

        Self {
            sapling,
            #[cfg(feature = "orchard")]
            orchard,
        }
    }
}
```

## 5. WebZjs Integration

### Wallet Sync Flow

**File:** `webzjs/crates/webzjs-wallet/src/bindgen/wallet.rs`

```rust
pub async fn sync(&self) -> Result<(), Error> {
    assert!(!thread::is_web_worker_thread());

    let db = self.inner.clone();

    let sync_handler = thread::Builder::new()
        .name("sync".to_string())
        .spawn_async(|| async {
            assert!(thread::is_web_worker_thread());
            tracing::debug!(
                "Current num threads (wasm_thread) {}",
                rayon::current_num_threads()
            );

            // This internally calls zcash_client_backend::sync::run()
            // which uses the decryption functions described above
            let db = db;
            db.sync().await.unwrap_throw();
        })
        .unwrap_throw()
        .join_async();
        
    sync_handler.await.unwrap();
    Ok(())
}
```

### Transaction Proposal and Authorization

```rust
pub async fn create_proposed_transactions(
    &self,
    proposal: Proposal,
    seed_phrase: &str,
    account_hd_index: u32,
) -> Result<Vec<u8>, Error> {
    assert!(!thread::is_web_worker_thread());

    let (usk, _) = usk_from_seed_str(seed_phrase, account_hd_index, &self.inner.network)?;
    let db = self.inner.clone();

    let sync_handler = thread::Builder::new()
        .name("create_proposed_transaction".to_string())
        .spawn_async(|| async move {
            assert!(thread::is_web_worker_thread());
            
            // Create transactions from proposal using USK
            let txids = db
                .create_proposed_transactions(proposal.into(), &usk)
                .await
                .unwrap_throw();
            return txids;
        })
        .unwrap_throw()
        .join_async();
        
    let txids = sync_handler.await.unwrap();

    let flattened_txid_bytes = txids
        .iter()
        .flat_map(|&x| x.as_ref().clone())
        .collect();
    Ok(flattened_txid_bytes)
}
```

## 6. Key Derivation Chain

```rust
// From seed phrase:
seed_phrase: &str
    ↓
Mnemonic (BIP39)
    ↓
USK: UnifiedSpendingKey
    ↓
UFVK: UnifiedFullViewingKey
    ↓
├─ Sapling: DiversifiableFullViewingKey
│   ├─ Scope::External
│   │  ├─ IVK: SaplingIvk (for decryption)
│   │  └─ NDK: NullifierDerivingKey (for nullifiers)
│   └─ Scope::Internal (change)
│      ├─ IVK: SaplingIvk
│      └─ NDK: NullifierDerivingKey
│
├─ Orchard: FullViewingKey (if feature enabled)
│   ├─ Scope::External
│   │  ├─ IVK: IncomingViewingKey (for decryption)
│   │  └─ DK: Full FullViewingKey (for nullifiers)
│   └─ Scope::Internal (change)
│
└─ Transparent: (for t-addresses)
```

## 7. Trial Decryption Process

```
For each UFVK in wallet:
    For each transaction output:
        For scope in [External, Internal]:
            Try decrypt with IVK(scope):
                ├─ Extract incoming viewing key
                ├─ Call zcash_note_encryption::try_note_decryption()
                ├─ If success: DecryptedOutput with TransferType::Incoming or WalletInternal
                └─ If fail: Continue to next scope
        
        Try recover with OVK:
            ├─ Extract outgoing viewing key
            ├─ Call zcash_note_encryption::try_output_recovery_with_ovk()
            ├─ If success: DecryptedOutput with TransferType::Outgoing
            └─ If fail: Output not related to this wallet
```

## 8. Constants and Sizes

```rust
// From zcash_note_encryption
pub const COMPACT_NOTE_SIZE: usize = 1 + 11 + 32;  // 44 bytes
pub const ENC_CIPHERTEXT_SIZE: usize = 1 + 11 + 32 + 16 + 32 + 512;  // 604 bytes

// COMPACT_NOTE_SIZE breakdown:
// 1 byte: Lead byte
// 11 bytes: Address prefix
// 32 bytes: Note ciphertext

// ENC_CIPHERTEXT_SIZE breakdown:
// 1 byte: Lead byte
// 11 bytes: Address prefix
// 32 bytes: Note ciphertext
// 16 bytes: ChaCha20Poly1305 tag
// 32 bytes: Ephemeral key
// 512 bytes: Memo ciphertext
```

## References to Zcash Documentation

- **Sapling Circuit and Note Encryption:** https://zips.z.cash/protocol/protocol.pdf (Section 4.1)
- **ZIP 212:** Privacy and Security on Sapling Transactions
- **ZIP 316:** Unified Addressing and Unified Full Viewing Keys
- **zcash_note_encryption crate:** Core decryption primitives
