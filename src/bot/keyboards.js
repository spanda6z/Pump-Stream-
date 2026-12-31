const { Markup } = require('telegraf');

const UTILITY_FOOTER = [
  Markup.button.callback('❓ Help', 'nav_help'),
  Markup.button.callback('🛡️ Support', 'nav_support'),
  Markup.button.callback('🏠 Home', 'nav_home'),
];

const keyboards = {
  dashboard: () =>
    Markup.inlineKeyboard([
      [
        Markup.button.callback('🚀 Start Stream', 'flow_start_stream'),
        Markup.button.callback('📖 How It Works', 'nav_how_it_works'),
      ],
      UTILITY_FOOTER,
    ]),

  packages: () =>
    Markup.inlineKeyboard([
      [
        Markup.button.callback('⏱️ 6-Hour (0.15 SOL)', 'pkg_6H'),
        Markup.button.callback('⏱️ 12-Hour (0.25 SOL)', 'pkg_12H'),
      ],
      [
        Markup.button.callback('⏱️ 24-Hour (0.40 SOL)', 'pkg_24H'),
        Markup.button.callback('📅 7-Day (2.00 SOL)', 'pkg_7D'),
      ],
      UTILITY_FOOTER,
    ]),

  streamConfig: (hasUrl, hasKey) =>
    Markup.inlineKeyboard([
      [
        Markup.button.callback(hasUrl ? '✅ RTMP URL Set' : '🔗 Paste RTMP URL', 'input_rtmp_url'),
        Markup.button.callback(hasKey ? '✅ Stream Key Set' : '🔑 Paste Stream Key', 'input_stream_key'),
      ],
      [Markup.button.callback('✅ Validate & Continue', 'flow_checkout')],
      UTILITY_FOOTER,
    ]),

  checkout: (trialEligible) => {
    const actionRow = [Markup.button.callback('💎 Pay with SOL', 'pay_sol')];
    if (trialEligible) {
      actionRow.push(Markup.button.callback('🎁 Claim 60-Min Free Trial', 'claim_trial'));
    }
    return Markup.inlineKeyboard([actionRow, UTILITY_FOOTER]);
  },

  liveConsole: () =>
    Markup.inlineKeyboard([
      [
        Markup.button.callback('⬆️ Upgrade / Extend', 'flow_extend'),
        Markup.button.callback('⏹️ Stop Stream', 'stream_stop'),
      ],
      UTILITY_FOOTER,
    ]),
};

module.exports = { keyboards };
