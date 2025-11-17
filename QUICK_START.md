# Zcash Transaction Decryptor - Quick Start Guide

## Installation Summary

### Step 1: Install Rust
```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
source "$HOME/.cargo/env"
```

### Step 2: Install System Dependencies
```bash
# Ubuntu/Debian
sudo apt-get install -y libssl-dev pkg-config

# macOS
brew install openssl

# RHEL/CentOS
sudo yum install -y openssl-devel
```

### Step 3: Build the Project
```bash
cd /home/realist/projects/zcashhashtx/zcash_tx_decryptor
cargo build --release
```

The binary will be at: `target/release/zcash-tx-decryptor`

### Step 4: Test Installation
```bash
./target/release/zcash-tx-decryptor --help
```

## Basic Usage

### Command Format
```bash
./target/release/zcash-tx-decryptor \
  --txid <TRANSACTION_ID> \
  --ufvk <YOUR_UFVK> \
  --raw-tx <HEX_ENCODED_TX> \
  [--height BLOCK_HEIGHT] \
  [--format json|pretty]
```

### Minimal Example
```bash
./target/release/zcash-tx-decryptor \
  --txid "0000000000000000000000000000000000000000000000000000000000000000" \
  --ufvk "uview1" \
  --raw-tx "0400..." \
  --format pretty
```

### With All Options
```bash
./target/release/zcash-tx-decryptor \
  --txid "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6" \
  --ufvk "uview1abcdefghijklmnop..." \
  --raw-tx "0400080001..." \
  --height 2500000 \
  --format json
```

## Getting Transaction Data

### Where to Find Raw Transactions

**Mainnet:**
- https://explorer.zcash.com/
- https://zecblockexplorer.com/

**Testnet:**
- https://testnet.zecblockexplorer.com/

On any transaction page, look for:
- **TXID** (64 hex characters)
- **Raw Transaction** or **Hex** section  
- Copy the entire hex string

### Where to Get Your UFVK

1. **WebZjs Wallet (Easiest):**
   - Go to https://webzjs.chainsafe.dev/
   - Create or import account
   - Export viewing key

2. **ZecWallet:**
   - Open ZecWallet
   - Settings → Export UFVK

3. **ZecCli:**
   ```bash
   zcash-cli z_exportviewingkey "YOUR_SAPLING_ADDRESS"
   ```

Format Examples:
- Mainnet: `uview1...` (starts with `uview1`)
- Testnet: `uviewtest1...` (starts with `uviewtest1`)

## What You Get

### Pretty Format Output
```
╔════════════════════════════════════════════════════════════════╗
║         ZCASH TRANSACTION ANALYSIS                            ║
╚════════════════════════════════════════════════════════════════╝

Transaction Information:
  ID (TXID):              a1b2c3d4e5f6...e5f6
  Hash:                   a1b2c3d4e5f6...e5f6
  Size:                   604 bytes

Amount:
  Received:               0.0 ZEC
  Received:               0 zats

Fees:
  Fee:                    0.0 ZEC
  Fee:                    0 zats

Timing:
  Timestamp:              2024-11-14T14:00:00Z
  Block Height:           2500000

Transaction Details (1):
  Output #1:
    Protocol:            Sapling
    Transfer Type:       Parsed
    Index:               0
```

### JSON Format Output
```json
{
  "transaction_id": "a1b2c3d4...",
  "transaction_hash": "a1b2c3d4e5f6...e5f6",
  "amount_zats": 0,
  "amount_zec": 0.0,
  "fee_zats": 0,
  "fee_zec": 0.0,
  "timestamp": "2024-11-14T14:00:00Z",
  "block_height": 2500000,
  "tx_size_bytes": 604,
  "outputs": [...]
}
```

## Common Tasks

### Analyze a Mainnet Transaction
```bash
# 1. Get transaction ID and raw hex from explorer
# 2. Get your UFVK from wallet
# 3. Run:

./target/release/zcash-tx-decryptor \
  --txid "YOUR_TXID_HERE" \
  --ufvk "YOUR_UFVK_HERE" \
  --raw-tx "TRANSACTION_HEX_HERE" \
  --format pretty
```

### Save Output to File
```bash
./target/release/zcash-tx-decryptor \
  --txid "..." \
  --ufvk "..." \
  --raw-tx "..." \
  --format json > transaction_data.json
```

### Process Multiple Transactions
```bash
for txid in TX1 TX2 TX3; do
  ./target/release/zcash-tx-decryptor \
    --txid "$txid" \
    --ufvk "YOUR_UFVK" \
    --raw-tx "$(curl -s https://api.zecblockexplorer.com/tx/$txid/raw)" \
    --format json >> results.json
done
```

## What This Tool Does

✅ **Does:**
- Parses Zcash transaction data
- Validates TXID and UFVK formats
- Displays transaction metadata
- Extracts transaction structure
- Shows output details
- Supports multiple output formats

❌ **Does NOT:**
- Perform full transaction decryption (requires zcash_client_backend setup)
- Decrypt amounts (requires spending keys)
- Validate blockchain state
- Connect to nodes automatically

## Troubleshooting

### Build fails with "cannot find -lssl"
```bash
# Install OpenSSL dev libraries
sudo apt-get install -y libssl-dev pkg-config
# Then rebuild
cargo build --release
```

### "TXID must be 64 hex characters"
- Ensure you're using the full TXID (64 characters)
- Don't include "0x" prefix
- Example: `a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6`

### "Invalid UFVK format"
- Check UFVK starts with `uview1` (mainnet) or `uviewtest1` (testnet)
- Ensure no spaces or extra characters
- Verify UFVK is fully copied from wallet

### "Transaction data is empty"
- Ensure you're providing the complete hex string
- Don't include "0x" prefix
- Raw transaction should start with "04" or "05"

## Next Steps

1. Read the [full README](./zcash_tx_decryptor/README.md) for detailed documentation
2. Check [ZCASH_DECRYPTION_GUIDE.md](./ZCASH_DECRYPTION_GUIDE.md) for architecture details
3. Review [DECRYPTION_CODE_EXAMPLES.md](./DECRYPTION_CODE_EXAMPLES.md) for implementation details
4. See official docs: https://zips.z.cash/zip-0316

## Support

For issues or questions:
1. Check the Troubleshooting section above
2. Verify your transaction data is from a valid Zcash explorer
3. Ensure UFVK format is correct for your network
4. Review Zcash documentation: https://z.cash/

## Security Reminders

⚠️ **Important:**
- UFVKs (viewing keys) can be shared - they only show received transactions
- Never share USK (spending keys) - they can spend your funds
- Only use from trusted sources
- Verify explorer URLs before entering sensitive data
- Consider using hardware wallets for key management
