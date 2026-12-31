const { Telegraf, session } = require('telegraf');
const crypto = require('crypto');
const { PrismaClient } = require('@prisma/client');
const { keyboards } = require('./keyboards');
const { verifyPumpToken, createDepositWallet } = require('../services/solana');
const { startStreamWorker, stopStreamWorker } = require('../services/streamer');

const prisma = new PrismaClient();
const bot = new Telegraf(process.env.BOT_TOKEN);

const PACKAGES = {
  '6H': { label: '6-Hour Starter', sol: 0.15, minutes: 360 },
  '12H': { label: '12-Hour Momentum', sol: 0.25, minutes: 720 },
  '24H': { label: '24/7 Pro', sol: 0.40, minutes: 1440 },
  '7D': { label: '7-Day Dominance', sol: 2.00, minutes: 10080 },
};

bot.use(session());

// Helper to keep chat clean by editing the active console message
async function renderScreen(ctx, text, keyboard) {
  try {
    if (ctx.callbackQuery) {
      await ctx.editMessageText(text, { parse_mode: 'Markdown', ...keyboard });
    } else {
      const msg = await ctx.reply(text, { parse_mode: 'Markdown', ...keyboard });
      ctx.session.consoleMsgId = msg.message_id;
    }
  } catch (err) {
    // Fallback if message wasn't modified
  }
}

// Screen 2: Post-Start Dashboard
bot.start(async (ctx) => {
  await prisma.user.upsert({
    where: { id: BigInt(ctx.from.id) },
    update: { username: ctx.from.username },
    create: { id: BigInt(ctx.from.id), username: ctx.from.username },
  });

  ctx.session = { step: 'IDLE' };
  const text =
    `🌊 *WELCOME TO PUMPSTREAM*\n\n` +
    `You are ready to broadcast your Solana pump.fun token. Select an option below to begin.`;
  await renderScreen(ctx, text, keyboards.dashboard());
});

// Screen 3: Token & Package Setup
bot.action('flow_start_stream', async (ctx) => {
  ctx.session.step = 'AWAITING_CA';
  const text =
    `🔍 *TOKEN & PACKAGE SETUP*\n\n` +
    `Paste your pump.fun contract address (CA) to scan and verify your token, then choose a stream duration.\n\n` +
    `• *Token Status:* \`Pending CA Verification\``;
  await renderScreen(ctx, text, keyboards.packages());
});

// Handle Text Inputs (CA, RTMP URL, Stream Key)
bot.on('text', async (ctx) => {
  const input = ctx.message.text.trim();
  await ctx.deleteMessage().catch(() => {}); // Delete user input to keep console clean

  if (ctx.session.step === 'AWAITING_CA') {
    const token = await verifyPumpToken(input);
    if (!token.valid) return;

    ctx.session.tokenCa = input;
    ctx.session.tokenTicker = token.ticker;
    ctx.session.step = 'SELECT_PACKAGE';

    const text =
      `🔍 *TOKEN & PACKAGE SETUP*\n\n` +
      `Token verified on Solana. Select your broadcast duration below:\n\n` +
      `• *Token Status:* \`✅ Verified: $${token.ticker}\``;

    await ctx.telegram.editMessageText(
      ctx.chat.id,
      ctx.session.consoleMsgId,
      null,
      text,
      { parse_mode: 'Markdown', ...keyboards.packages() }
    );
  } else if (ctx.session.step === 'AWAITING_RTMP_URL') {
    if (!input.startsWith('rtmp://') && !input.startsWith('rtmps://')) return;
    ctx.session.rtmpUrl = input;
    ctx.session.step = 'CONFIG_READY';
    await updateConfigScreen(ctx);
  } else if (ctx.session.step === 'AWAITING_STREAM_KEY') {
    ctx.session.streamKey = input;
    ctx.session.step = 'CONFIG_READY';
    await updateConfigScreen(ctx);
  }
});

// Screen 4: Stream Configuration
bot.action(/^pkg_(.+)$/, async (ctx) => {
  if (!ctx.session.tokenCa) return ctx.answerCbQuery('⚠️ Paste your Token CA first!');
  ctx.session.packageKey = ctx.match[1];
  await updateConfigScreen(ctx);
});

async function updateConfigScreen(ctx) {
  const { rtmpUrl, streamKey } = ctx.session;
  const text =
    `📡 *STREAM CONFIGURATION*\n\n` +
    `Attach your pump.fun generated RTMP URL and Stream Key to bind the feed to your verified token.\n\n` +
    `• *RTMP URL:* ${rtmpUrl ? '`Configured`' : '`Pending...`'}\n` +
    `• *Stream Key:* ${streamKey ? '`Configured`' : '`Pending...`'}`;

  await ctx.telegram.editMessageText(
    ctx.chat.id,
    ctx.session.consoleMsgId,
    null,
    text,
    { parse_mode: 'Markdown', ...keyboards.streamConfig(!!rtmpUrl, !!streamKey) }
  );
}

bot.action('input_rtmp_url', (ctx) => {
  ctx.session.step = 'AWAITING_RTMP_URL';
  ctx.answerCbQuery('Paste your pump.fun RTMP URL in the chat now');
});

bot.action('input_stream_key', (ctx) => {
  ctx.session.step = 'AWAITING_STREAM_KEY';
  ctx.answerCbQuery('Paste your pump.fun Stream Key in the chat now');
});

// Screen 5: Final Checkout & 60-Minute Free Trial Gate
bot.action('flow_checkout', async (ctx) => {
  const { tokenCa, tokenTicker, packageKey, rtmpUrl, streamKey } = ctx.session;
  if (!rtmpUrl || !streamKey) {
    return ctx.answerCbQuery('⚠️ Provide both RTMP URL and Stream Key first');
  }

  const pkg = PACKAGES[packageKey];
  const keyHash = crypto.createHash('sha256').update(streamKey).digest('hex');

  // Check Dual-Lock Trial Eligibility
  const existingLock = await prisma.trialLock.findFirst({
    where: {
      OR: [{ userId: BigInt(ctx.from.id) }, { tokenCa }, { streamKeyHash: keyHash }],
    },
  });

  const trialEligible = !existingLock;
  ctx.session.trialEligible = trialEligible;

  const text =
    `💳 *FINAL CHECKOUT & ACTIVATION*\n\n` +
    `Review your verified token, selected package, and SOL total—or test the live engine risk-free first.\n\n` +
    `• *Token:* \`$${tokenTicker}\` (Verified)\n` +
    `• *Package:* ${pkg.label} — \`${pkg.sol} SOL\`\n` +
    `• *Credentials:* \`Ready\`\n` +
    `• *Trial Status:* ${trialEligible ? '`Eligible (60 Mins Free)`' : '`Already Claimed`'}`;

  await renderScreen(ctx, text, keyboards.checkout(trialEligible));
});

// Trigger 60-Minute Free Trial -> Screen 6 Live Console
bot.action('claim_trial', async (ctx) => {
  if (!ctx.session.trialEligible) return ctx.answerCbQuery('Trial unavailable.');

  const { tokenCa, tokenTicker, rtmpUrl, streamKey } = ctx.session;
  const keyHash = crypto.createHash('sha256').update(streamKey).digest('hex');
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

  await prisma.trialLock.create({
    data: { userId: BigInt(ctx.from.id), tokenCa, streamKeyHash: keyHash },
  });

  const stream = await prisma.stream.create({
    data: {
      userId: BigInt(ctx.from.id),
      tokenCa,
      tokenTicker,
      packageTier: 'TRIAL_60M',
      rtmpUrl,
      streamKey,
      status: 'LIVE',
      expiresAt,
    },
  });

  await startStreamWorker(stream);

  const text =
    `🟢 *STREAM LIVE*\n\n` +
    `Your pump.fun broadcast is active and running on the 24/7 engine.\n\n` +
    `• *Status:* \`LIVE\`\n` +
    `• *Mode:* \`60-Min Free Trial\`\n` +
    `• *Time Remaining:* \`59:59\``;

  await renderScreen(ctx, text, keyboards.liveConsole());
});

module.exports = { bot };
