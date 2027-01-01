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
  const rows = [
    [
      Markup.button.callback('⏱️ 6-Hour · 0.15 SOL', 'pkg_6H'),
      Markup.button.callback('⏱️ 12-Hour · 0.25 SOL', 'pkg_12H'),
    ],
    [
      Markup.button.callback('⏱️ 24-Hour · 0.40 SOL', 'pkg_24H'),
      Markup.button.callback('📅 7-Day · 2.00 SOL', 'pkg_7D'),
    ],
    FOOTER,
  ];
  return Markup.inlineKeyboard(rows);
}

function configKeyboard(canContinue = false) {
  const rows = [
    [
      Markup.button.callback('🔗 Paste RTMP URL', 'enter_rtmp'),
      Markup.button.callback('🔑 Paste Stream Key', 'enter_key'),
    ],
    [Markup.button.callback('🎬 Upload Custom Loop (Optional)', 'custom_loop_info')],
  ];
  if (canContinue) rows.push([Markup.button.callback('✅ Validate & Continue', 'validate_config')]);
  rows.push(FOOTER);
  return Markup.inlineKeyboard(rows);
}

function checkoutKeyboard({ trialEligible = false } = {}) {
  const rows = [[Markup.button.callback('💎 Pay with SOL', 'pay_sol')]];
  if (trialEligible) rows.push([Markup.button.callback('🎁 Claim 60-Min Free Trial', 'claim_trial')]);
  rows.push(FOOTER);
  return Markup.inlineKeyboard(rows);
}

function liveConsoleKeyboard() {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback('🔄 Refresh Timer', 'refresh_timer'),
      Markup.button.callback('⬆️ Upgrade / Extend', 'upgrade'),
    ],
    [Markup.button.callback('⏹️ Stop Stream', 'stop_stream')],
    FOOTER,
  ]);
}

function upgradeKeyboard() {
  const rows = [
    [
      Markup.button.callback('+6 Hours · 0.15 SOL', 'extend_6H'),
      Markup.button.callback('+12 Hours · 0.25 SOL', 'extend_12H'),
    ],
    [
      Markup.button.callback('+24 Hours · 0.40 SOL', 'extend_24H'),
      Markup.button.callback('+7 Days · 2.00 SOL', 'extend_7D'),
    ],
    [Markup.button.callback('⬅️ Back to Live Console', 'back_to_console')],
    FOOTER,
  ];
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
