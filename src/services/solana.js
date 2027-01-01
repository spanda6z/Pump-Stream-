const {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  LAMPORTS_PER_SOL,
} = require('@solana/web3.js');
const bs58 = require('bs58');
const { encrypt, decrypt } = require('../utils/crypto');
const { solToLamports } = require('../config/packages');

const FEE_LAMPORTS = 5000n; // leave for rent / tx fee

let connection = null;

function getConnection() {
  if (!connection) {
    const url = process.env.HELIUS_RPC_URL || process.env.SOLANA_RPC_URL;
    if (!url) throw new Error('HELIUS_RPC_URL is not set');
    connection = new Connection(url, 'confirmed');
  }
  return connection;
}

function getTreasuryPubkey() {
  const key = process.env.TREASURY_PUBLIC_KEY || process.env.MERCHANT_WALLET;
  if (!key) throw new Error('TREASURY_PUBLIC_KEY is not set');
  return new PublicKey(key);
}

/**
 * Verify a pump.fun style CA (mint address) and optionally fetch ticker.
 * Falls back to simple PublicKey validation + RPC getAccountInfo.
 */
async function verifyTokenCa(ca) {
  try {
    const mint = new PublicKey(ca);
    const conn = getConnection();
    const info = await conn.getAccountInfo(mint);
    if (!info) {
      return { valid: false, error: 'Mint account not found on-chain' };
    }
    // Best-effort ticker from pump.fun public API (non-blocking)
    let ticker = null;
    try {
      const res = await fetch(`https://frontend-api.pump.fun/coins/${ca}`, {
        signal: AbortSignal.timeout(4000),
      });
      if (res.ok) {
        const data = await res.json();
        ticker = data?.symbol || data?.name || null;
      }
    } catch {
      // ignore — ticker is optional
    }
    return { valid: true, mint: mint.toBase58(), ticker };
  } catch (err) {
    return { valid: false, error: err.message || 'Invalid address' };
  }
}

/**
 * Create an ephemeral deposit keypair, encrypt secret, return public key + encrypted secret.
 */
function createDepositWallet() {
  const kp = Keypair.generate();
  const secretEnc = encrypt(bs58.encode(kp.secretKey));
  return {
    publicKey: kp.publicKey.toBase58(),
    secretEnc,
    keypair: kp, // only for immediate use; never persist plaintext
  };
}

/**
 * Watch for balance increase on deposit address (WebSocket).
 * Resolves when balance >= requiredLamports or rejects on timeout.
 */
function watchDeposit(pubkeyStr, requiredLamports, timeoutMs = 15 * 60 * 1000) {
  return new Promise((resolve, reject) => {
    const conn = getConnection();
    const pubkey = new PublicKey(pubkeyStr);
    let settled = false;
    let subId = null;

    const cleanup = () => {
      if (subId !== null) {
        try {
          conn.removeAccountChangeListener(subId);
        } catch {
          /* ignore */
        }
      }
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Checkout window expired'));
    }, timeoutMs);

    // Initial balance check
    conn
      .getBalance(pubkey)
      .then((bal) => {
        if (settled) return;
        if (BigInt(bal) >= requiredLamports) {
          settled = true;
          clearTimeout(timer);
          cleanup();
          resolve(BigInt(bal));
        }
      })
      .catch(() => {});

    subId = conn.onAccountChange(
      pubkey,
      (accountInfo) => {
        if (settled) return;
        const bal = BigInt(accountInfo.lamports);
        if (bal >= requiredLamports) {
          settled = true;
          clearTimeout(timer);
          cleanup();
          resolve(bal);
        }
      },
      'confirmed'
    );
  });
}

/**
 * Sweep entire balance (minus FEE_LAMPORTS) from deposit wallet to treasury.
 */
async function sweepToTreasury(secretEnc) {
  const secret = decrypt(secretEnc);
  const secretKey = bs58.decode(secret);
  const kp = Keypair.fromSecretKey(secretKey);
  const conn = getConnection();
  const treasury = getTreasuryPubkey();

  const balance = await conn.getBalance(kp.publicKey);
  const bal = BigInt(balance);
  if (bal <= FEE_LAMPORTS) {
    return { swept: false, reason: 'insufficient_balance', balance: bal };
  }

  const amount = bal - FEE_LAMPORTS;
  const tx = new Transaction().add(
    SystemProgram.transfer({
      fromPubkey: kp.publicKey,
      toPubkey: treasury,
      lamports: Number(amount),
    })
  );

  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash('confirmed');
  tx.recentBlockhash = blockhash;
  tx.feePayer = kp.publicKey;
  tx.sign(kp);

  const sig = await conn.sendRawTransaction(tx.serialize(), {
    skipPreflight: false,
    maxRetries: 3,
  });
  await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, 'confirmed');

  return { swept: true, signature: sig, amount };
}

module.exports = {
  getConnection,
  getTreasuryPubkey,
  verifyTokenCa,
  createDepositWallet,
  watchDeposit,
  sweepToTreasury,
  FEE_LAMPORTS,
  LAMPORTS_PER_SOL,
};
