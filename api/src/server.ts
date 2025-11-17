import express from "express";
import { randomUUID } from "crypto";
import { spawn } from "child_process";
import path from "path";
import dotenv from "dotenv";

dotenv.config();

const app = express();
app.use(express.json());

// GetBlock endpoint (must be provided via environment variable).
const GETBLOCK_ENDPOINT = process.env.GETBLOCK_ENDPOINT as string;

if (!GETBLOCK_ENDPOINT) {
  throw new Error("GETBLOCK_ENDPOINT is not set. Please define it in your .env file.");
}

async function fetchRawTx(txid: string): Promise<string> {
  const payload = {
    jsonrpc: "2.0",
    method: "getrawtransaction",
    params: [txid, 0, null],
    id: "getblock.io",
  };

  const res = await fetch(GETBLOCK_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    throw new Error(`GetBlock HTTP ${res.status}`);
  }

  const json = await res.json();
  if (json.error || !json.result) {
    throw new Error("GetBlock error: " + JSON.stringify(json.error || json));
  }
  return json.result as string; // raw tx hex
}

function runDecryptor(
  txid: string,
  ufvk: string,
  rawTx: string,
  height: number,
): Promise<any> {
  return new Promise((resolve, reject) => {
    const binPath = process.env.DECRYPTOR_BIN
      ? path.resolve(__dirname, process.env.DECRYPTOR_BIN)
      : path.resolve(__dirname, "../../zcash_tx_decryptor/target/release/zcash-tx-decryptor");

    const args = [
      "--txid",
      txid,
      "--ufvk",
      ufvk,
      "--raw-tx",
      rawTx,
      "--height",
      String(height),
      "--format",
      "json",
    ];

    const child = spawn(binPath, args);

    let stdout = "";
    let stderr = "";

    child.stdout?.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });

    child.on("close", (code: number | null) => {
      if (code !== 0) {
        return reject(new Error(`decryptor exited with code ${code}: ${stderr}`));
      }
      try {
        const parsed = JSON.parse(stdout);
        resolve(parsed);
      } catch (e: any) {
        reject(new Error("Failed to parse decryptor JSON: " + e.message));
      }
    });
  });
}

app.post("/decrypt", async (req, res) => {
  const { txid, ufvk, height } = req.body as {
    txid?: string;
    ufvk?: string;
    height?: number;
  };

  if (!txid || !ufvk) {
    return res.status(400).json({ error: "txid and ufvk are required" });
  }

  const h = typeof height === "number" && height > 0 ? height : 2_500_000;

  try {
    const rawTx = await fetchRawTx(txid);
    const result = await runDecryptor(txid, ufvk, rawTx, h);
    // Return the decryptor's JSON output directly
    return res.status(200).json(result);
  } catch (err: any) {
    return res.status(500).json({
      status: "error",
      error: String(err?.message ?? err),
    });
  }
});

const port = 0; // ask OS to assign any available port
const server = app.listen(port, () => {
  const address = server.address();
  if (typeof address === "object" && address && "port" in address) {
    console.log(`Zcash TX decryptor API listening on port ${address.port}`);
  } else {
    console.log("Zcash TX decryptor API listening (port assigned by OS)");
  }
});
