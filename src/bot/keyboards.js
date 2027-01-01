const { Markup } = require('telegraf');
const { listPaidPackages } = require('../config/packages');

const FOOTER = [
  Markup.button.callback('❓ Help', 'help'),
  Markup.button.callback('🛡️ Support', 'support'),
  Markup.button.callback('🏠 Home', 'home'),
];

function dashboardKeyboard() {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback('🚀 Start Stream', 'start_stream'),
      Markup.button.callback('📖 How It Works', 'how_it_works'),
    ],
    FOOTER,
  ]);
}

function packageKeyboard() {
  const rows = listPaidPackages().map((p) => [
    Markup.button.callback(p.label, `pkg_${p.code}`),
  ]);
  rows.push(FOOTER);
  return Markup.inlineKeyboard(rows);
}

function configKeyboard(canContinue = false) {
  const rows = [];
  if (canContinue) {
    rows.push([Markup.button.callback('✅ Validate & Continue', 'validate_config')]);
  }
  rows.push(FOOTER);
  return Markup.inlineKeyboard(rows);
}

function checkoutKeyboard({ trialEligible = false } = {}) {
  const rows = [
    [Markup.button.callback('💎 Pay with SOL', 'pay_sol')],
  ];
  if (trialEligible) {
    rows.push([Markup.button.callback('🎁 Claim 60-Min Free Trial', 'claim_trial')]);
  }
  rows.push(FOOTER);
  return Markup.inlineKeyboard(rows);
}

function liveConsoleKeyboard() {
  return Markup.inlineKeyboard([
    [Markup.button.callback('🔄 Refresh Timer', 'refresh_timer')],
    [
      Markup.button.callback('⬆️ Upgrade / Extend', 'upgrade'),
      Markup.button.callback('⏹️ Stop Stream', 'stop_stream'),
    ],
    FOOTER,
  ]);
}

function upgradeKeyboard() {
  const rows = listPaidPackages().map((p) => [
    Markup.button.callback(p.label, `extend_${p.code}`),
  ]);
  rows.push([Markup.button.callback('◀️ Back to Console', 'back_to_console')]);
  rows.push(FOOTER);
  return Markup.inlineKeyboard(rows);
}

function backHomeKeyboard() {
  return Markup.inlineKeyboard([FOOTER]);
}

module.exports = {
  FOOTER,
  dashboardKeyboard,
  packageKeyboard,
  configKeyboard,
  checkoutKeyboard,
  liveConsoleKeyboard,
  upgradeKeyboard,
  backHomeKeyboard,
};
