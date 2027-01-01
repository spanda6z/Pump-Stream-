/**
 * PumpStream package tiers
 * durationMinutes is the authoritative value used for stream TTL.
 */
const PACKAGES = {
  '6H': {
    code: '6H',
    name: '6-Hour Starter',
    priceSol: 0.15,
    durationMinutes: 360,
    label: '6H · 0.15 SOL',
  },
  '12H': {
    code: '12H',
    name: '12-Hour Momentum',
    priceSol: 0.25,
    durationMinutes: 720,
    label: '12H · 0.25 SOL',
  },
  '24H': {
    code: '24H',
    name: '24/7 Pro',
    priceSol: 0.40,
    durationMinutes: 1440,
    label: '24H · 0.40 SOL',
  },
  '7D': {
    code: '7D',
    name: '7-Day Dominance',
    priceSol: 2.0,
    durationMinutes: 10080,
    label: '7D · 2.00 SOL',
  },
};

const TRIAL = {
  code: 'TRIAL',
  name: '60-Min Free Trial',
  priceSol: 0,
  durationMinutes: 60,
  label: '60-Min Free Trial',
};

function getPackage(code) {
  if (code === 'TRIAL') return TRIAL;
  return PACKAGES[code] || null;
}

function listPaidPackages() {
  return Object.values(PACKAGES);
}

function solToLamports(sol) {
  return Math.round(sol * 1_000_000_000);
}

module.exports = {
  PACKAGES,
  TRIAL,
  getPackage,
  listPaidPackages,
  solToLamports,
};
