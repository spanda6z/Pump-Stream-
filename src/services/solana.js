// src/services/solana.js
const { Connection, Keypair, LAMPORTS_PER_SOL } = require('@solana/web3.js');

const connection = new Connection(process.env.HELIUS_RPC_URL, 'confirmed');

async function verifyPumpToken(ca) {
  // Query pump.fun frontend API or Helius DAS getAsset for token metadata
  const res = await fetch(`https://frontend-api.pump.fun/coins/${ca}`);
  if (!res.ok) return { valid: false };
  const data = await res.json();
  return { valid: true, ticker: data.symbol, name: data.name };
}

function listenForPayment(depositPubkey, expectedSol, onConfirmed) {
  const subId = connection.onAccountChange(depositPubkey, (accountInfo) => {
    const receivedSol = accountInfo.lamports / LAMPORTS_PER_SOL;
    if (receivedSol >= expectedSol) {
      connection.removeAccountChangeListener(subId);
      onConfirmed(receivedSol);
    }
  });
}

module.exports = { verifyPumpToken, listenForPayment };
