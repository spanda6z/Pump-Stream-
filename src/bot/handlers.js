const { Markup } = require('telegraf');
const {
  dashboardKeyboard,
  packageKeyboard,
  configKeyboard,
  checkoutKeyboard,
  liveConsoleKeyboard,
  upgradeKeyboard,
  backHomeKeyboard,
} = require('./keyboards');
const { getPackage, listPaidPackages, solToLamports, TRIAL } = require('../config/packages');
const { verifyTokenCa, createDepositWallet, watchDeposit, sweepToTreasury } = require('../services/solana');
const { startStream, stopStream, isRunning } = require('../services/streamer');
const { encrypt, decrypt, sha256 } = require('../utils/crypto');
const { prisma } = require('./sessionStore');

const MAX_CONCURRENT_TRIALS = Number(process.env.MAX_CONCURRENT_TRIALS || 20);
const CHECKOUT_WINDOW_MS = (Number(process.env.CHECKOUT_WINDOW_MINUTES) || 15) * 60 * 1000;
const TRIAL_MINUTES = Number(process.env.TRIAL_DURATION_MINUTES) || 60;
const NUDGE_AT_MINUTES = Number(process.env.TRIAL_NUDGE_AT_MINUTES) || 45;

// In-memory nudge timers (re-attached on recovery)
const nudgeTimers = new Map();

function esc(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatRemaining(endsAt) {
  const ms = new Date(endsAt).getTime() - Date.now();
  if (ms <= 0) return '00:00:00';
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

async function ensureUser(ctx) {
  const from = ctx.from;
  if (!from) return null;
  const id = BigInt(from.id);
  await prisma.user.upsert({
    where: { id },
    create: {
      id,
      username: from.username || null,
      firstName: from.first_name || null,
      lastName: from.last_name || null,
    },
    update: {
      username: from.username || null,
      firstName: from.first_name || null,
      lastName: from.last_name || null,
    },
  });
  return id;
}

async function getLiveStream(userId) {
  return prisma.stream.findFirst({
    where: {
      userId: BigInt(userId),
      status: 'LIVE',
      endsAt: { gt: new Date() },
    },
    orderBy: { startedAt: 'desc' },
  });
}

async function editConsole(ctx, text, extra = {}) {
  const session = ctx.session || {};
  const chatId = ctx.chat.id;
  const opts = {
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    ...extra,
  };

  if (session.consoleMsgId) {
    try {
      await ctx.telegram.editMessageText(chatId, session.consoleMsgId, undefined, text, opts);
      return session.consoleMsgId;
    } catch (err) {
      if (!String(err.message || '').includes('message is not modified')) {
        // fall through to send new
      } else {
        return session.consoleMsgId;
      }
    }
  }

  const msg = await ctx.reply(text, opts);
  ctx.session.consoleMsgId = msg.message_id;
  return msg.message_id;
}

async function safeDelete(ctx, messageId) {
  try {
    await ctx.telegram.deleteMessage(ctx.chat.id, messageId);
  } catch {
    /* ignore */
  }
}

// ---------- Screen renderers ----------

async function showDashboard(ctx) {
  const userId = await ensureUser(ctx);
  const live = await getLiveStream(userId);
  if (live) {
    return showLiveConsole(ctx, live);
  }

  ctx.session.step = 'dashboard';
  const text = [
    '<b>🌊 WELCOME TO PUMPSTREAM</b>',
    '',
    'You are ready to broadcast your Solana <code>pump.fun</code> token.',
    'Follow the setup steps below to prepare your stream.',
    '',
    'Choose an option to begin:',
  ].join('\n');

  await editConsole(ctx, text, dashboardKeyboard());
}

async function showHowItWorks(ctx) {
  const text = [
    '<b>📖 How It Works</b>',
    '',
    '1. Paste your <code>pump.fun</code> token CA',
    '2. Choose a duration package',
    '3. Enter your RTMP URL + Stream Key',
    '4. Pay with SOL (or claim 60-min trial once)',
    '5. Stream stays live until timer expires',
    '',
    'Ephemeral deposit wallets · Auto-sweep to treasury · Encrypted keys at rest',
  ].join('\n');
  await editConsole(ctx, text, backHomeKeyboard());
}

async function showHelp(ctx) {
  const text = [
    '<b>❓ Help</b>',
    '',
    '• Use the console buttons — keep the chat clean',
    '• Checkout windows last 15 minutes',
    '• One free 60-min trial per user + token + stream key',
    '• Streams auto-recover after process restarts',
    '',
    'Support: ' + (process.env.SUPPORT_HANDLE || '@your_support_handle'),
  ].join('\n');
  await editConsole(ctx, text, backHomeKeyboard());
}

async function showSupport(ctx) {
  const text = [
    '<b>🛡️ Support</b>',
    '',
    'For billing or stream issues contact:',
    (process.env.SUPPORT_HANDLE || '@your_support_handle'),
    '',
    'Include your Telegram ID and token CA.',
  ].join('\n');
  await editConsole(ctx, text, backHomeKeyboard());
}

async function showTokenSetup(ctx) {
  ctx.session.step = 'await_token';
  ctx.session.tokenCa = undefined;
  ctx.session.packageCode = undefined;
  ctx.session.rtmpUrl = undefined;
  ctx.session.streamKey = undefined;

  const text = [
    '<b>🔍 TOKEN VERIFICATION</b>',
    '',
    'Step 1 of 4 · Identify your token',
    'Paste your <b>pump.fun contract address (CA)</b> in this chat.',
    '',
    '• Token status: <code>Pending CA verification</code>',
    '',
    '<i>Your message will be removed after validation.</i>',
  ].join('\n');
  await editConsole(ctx, text, backHomeKeyboard());
}

async function showPackageSelect(ctx) {
  ctx.session.step = 'select_package';
  const ca = ctx.session.tokenCa || '—';
  const ticker = ctx.session.ticker ? ` (${esc(ctx.session.ticker)})` : '';
  const text = [
    '<b>🔍 TOKEN VERIFIED</b>',
    '',
    `• Token: <code>${esc(ca)}</code>${ticker}`,
    '• Status: <b>✅ Verified</b>',
    '',
    '<b>Step 2 of 4 · Choose stream duration</b>',
    'Select a package to continue:',
  ].join('\n');
  await editConsole(ctx, text, packageKeyboard());
}

async function showConfig(ctx) {
  ctx.session.step = 'config';
  const text = [
    '<b>📡 STREAM CONFIGURATION</b>',
    '',
    '<b>Step 3 of 4 · Connect your broadcast</b>',
    `• RTMP URL: <code>${ctx.session.rtmpUrl ? 'Configured' : 'Pending...'}</code>`,
    `• Stream Key: <code>${ctx.session.streamKey ? 'Configured' : 'Pending...'}</code>`,
    `• Stream Visual: <code>${ctx.session.customVideoPath ? 'Custom token loop' : 'Default PumpStream loop'}</code>`,
    '',
    'Use the buttons below to enter your RTMP URL and Stream Key.',
    '<i>Submitted values are deleted from chat and never displayed.</i>',
  ].join('\n');
  await editConsole(ctx, text, configKeyboard(!!(ctx.session.rtmpUrl && ctx.session.streamKey)));
}

async function showCheckout(ctx) {
  ctx.session.step = 'checkout';
  const pkg = getPackage(ctx.session.packageCode);
  const ca = ctx.session.tokenCa;
  const ticker = ctx.session.ticker ? ` · ${esc(ctx.session.ticker)}` : '';
  const hasCreds = !!(ctx.session.rtmpUrl && ctx.session.streamKey);

  const trialEligible = await checkTrialEligibility(ctx.from.id, ca, ctx.session.streamKey);

  const text = [
    '<b>💳 FINAL CHECKOUT & ACTIVATION</b>',
    '',
    `• Token: <code>${esc(ca)}</code>${ticker} · Verified`,
    `• Package: <b>${pkg ? pkg.name : '—'}</b>`,
    `• Total: <b>${pkg ? pkg.priceSol + ' SOL' : '—'}</b>`,
    `• Stream visual: <code>${ctx.session.customVideoPath ? 'Custom MP4' : 'Default Engine Loop'}</code>`,
    `• Credentials: <b>${hasCreds ? '✅ Ready' : '❌ Incomplete'}</b>`,
    `• Trial status: <b>${trialEligible && hasCreds ? 'Eligible · 60 mins free' : 'Unavailable / already claimed'}</b>`,
    '',
    hasCreds
      ? 'Step 4 of 4 · Choose payment or claim your free trial:'
      : 'Return to Stream Configuration and complete both credentials.',
  ].join('\n');

  await editConsole(ctx, text, checkoutKeyboard({ trialEligible: trialEligible && hasCreds }));
}

async function showLiveConsole(ctx, stream) {
  ctx.session.step = 'live';
  const remaining = formatRemaining(stream.endsAt);
  const mode = stream.packageCode === 'TRIAL' ? 'TRIAL' : stream.packageCode || 'PAID';
  const text = [
    '<b>🔴 LIVE</b>',
    '',
    `Token: <code>${esc(stream.tokenCa)}</code>${stream.ticker ? ' · ' + esc(stream.ticker) : ''}`,
    `Mode: <b>${esc(mode)}</b>`,
    `Remaining: <code>${remaining}</code>`,
    '',
    'Console controls:',
  ].join('\n');
  await editConsole(ctx, text, liveConsoleKeyboard());
}

async function showUpgrade(ctx) {
  ctx.session.step = 'upgrade';
  const text = [
    '<b>⬆️ Upgrade / Extend</b>',
    '',
    'Select a package to extend the current live stream.',
    'Time is added to the existing RTMP session.',
  ].join('\n');
  await editConsole(ctx, text, upgradeKeyboard());
}

// ---------- Trial eligibility ----------

async function checkTrialEligibility(userId, tokenCa, streamKey) {
  if (!tokenCa || !streamKey) return false;
  const hash = sha256(streamKey);

  const existing = await prisma.trialLock.findFirst({
    where: {
      OR: [
        { userId: BigInt(userId), tokenCa },
        { streamKeyHash: hash },
      ],
    },
  });
  if (existing) return false;

  const activeTrials = await prisma.stream.count({
    where: {
      packageCode: 'TRIAL',
      status: 'LIVE',
      endsAt: { gt: new Date() },
    },
  });
  if (activeTrials >= MAX_CONCURRENT_TRIALS) return false;

  return true;
}

async function claimTrialLock(userId, tokenCa, streamKey) {
  const hash = sha256(streamKey);
  const expiresAt = new Date(Date.now() + TRIAL_MINUTES * 60 * 1000);
  await prisma.trialLock.create({
    data: {
      userId: BigInt(userId),
      tokenCa,
      streamKeyHash: hash,
      expiresAt,
    },
  });
}

// ---------- Stream activation ----------

async function activateStream(ctx, {
  userId,
  tokenCa,
  ticker,
  rtmpUrl,
  streamKey,
  packageCode,
  extendStreamId = null,
}) {
  const pkg = getPackage(packageCode);
  if (!pkg) throw new Error('Invalid package');

  const streamKeyEnc = encrypt(streamKey);
  const now = new Date();
  let endsAt;
  let stream;

  if (extendStreamId) {
    const existing = await prisma.stream.findUnique({ where: { id: extendStreamId } });
    if (!existing || existing.status !== 'LIVE') {
      throw new Error('No live stream to extend');
    }
    const base = existing.endsAt > now ? existing.endsAt : now;
    endsAt = new Date(base.getTime() + pkg.durationMinutes * 60 * 1000);
    stream = await prisma.stream.update({
      where: { id: extendStreamId },
      data: {
        endsAt,
        packageCode,
        lastHeartbeat: now,
      },
    });
  } else {
    endsAt = new Date(now.getTime() + pkg.durationMinutes * 60 * 1000);
    stream = await prisma.stream.create({
      data: {
        userId: BigInt(userId),
        tokenCa,
        ticker: ticker || null,
        rtmpUrl,
        streamKeyEnc,
        packageCode,
        status: 'LIVE',
        startedAt: now,
        endsAt,
      },
    });

    try {
      const { pid } = startStream({
        streamId: stream.id,
        rtmpUrl,
        streamKey,
      });
      await prisma.stream.update({
        where: { id: stream.id },
        data: { ffmpegPid: pid },
      });
    } catch (err) {
      await prisma.stream.update({
        where: { id: stream.id },
        data: { status: 'ENDED' },
      });
      throw err;
    }
  }

  if (packageCode === 'TRIAL') {
    scheduleTrialNudge(ctx.telegram, ctx.chat.id, stream.id, endsAt);
  }

  return stream;
}

function scheduleTrialNudge(telegram, chatId, streamId, endsAt) {
  if (nudgeTimers.has(streamId)) {
    clearTimeout(nudgeTimers.get(streamId));
    nudgeTimers.delete(streamId);
  }

  const targetMs = new Date(endsAt).getTime() - 15 * 60 * 1000 - Date.now();

  if (targetMs <= 0) return;

  const timer = setTimeout(async () => {
    nudgeTimers.delete(streamId);
    try {
      const stream = await prisma.stream.findUnique({ where: { id: streamId } });
      if (!stream || stream.status !== 'LIVE') return;
      const packages = listPaidPackages()
        .map((p) => `• ${p.name}: ${p.priceSol} SOL`)
        .join('\n');
      await telegram.sendMessage(
        chatId,
        [
          '<b>⏳ Trial ending soon</b>',
          '',
          '15 minutes remaining on your free trial.',
          'Extend now to keep the stream alive:',
          '',
          packages,
          '',
          'Open the console and tap <b>Upgrade / Extend</b>.',
        ].join('\n'),
        { parse_mode: 'HTML' }
      );
    } catch (err) {
      console.error('[nudge]', err.message);
    }
  }, targetMs);

  nudgeTimers.set(streamId, timer);
}

// ---------- Payment flow ----------

async function startCheckout(ctx, packageCode, extendStreamId = null) {
  const pkg = getPackage(packageCode);
  if (!pkg || pkg.priceSol <= 0) {
    await editConsole(ctx, 'Invalid package for payment.', backHomeKeyboard());
    return;
  }

  const userId = await ensureUser(ctx);
  const amountLamports = BigInt(solToLamports(pkg.priceSol));
  const { publicKey, secretEnc } = createDepositWallet();
  const expiresAt = new Date(Date.now() + CHECKOUT_WINDOW_MS);

  const payment = await prisma.pendingPayment.create({
    data: {
      userId: BigInt(userId),
      depositPubkey: publicKey,
      depositSecretEnc: secretEnc,
      amountLamports,
      packageCode,
      tokenCa: ctx.session.tokenCa || null,
      streamId: extendStreamId,
      status: 'WAITING',
      expiresAt,
    },
  });

  const text = [
    '<b>💎 Pay with SOL</b>',
    '',
    `Package: <b>${pkg.name}</b>`,
    `Amount: <b>${pkg.priceSol} SOL</b>`,
    '',
    'Send exactly the amount to this deposit address:',
    '',
    `<code>${publicKey}</code>`,
    '',
    `⏳ Window closes in 15 minutes.`,
    '',
    '<i>Listening for confirmation…</i>',
  ].join('\n');

  await editConsole(ctx, text, backHomeKeyboard());

  watchDeposit(publicKey, amountLamports, CHECKOUT_WINDOW_MS)
    .then(async (balance) => {
      await prisma.pendingPayment.update({
        where: { id: payment.id },
        data: { status: 'CONFIRMED', confirmedAt: new Date() },
      });

      try {
        const stream = await activateStream(ctx, {
          userId,
          tokenCa: ctx.session.tokenCa || (await prisma.stream.findUnique({ where: { id: extendStreamId } }))?.tokenCa,
          ticker: ctx.session.ticker,
          rtmpUrl: ctx.session.rtmpUrl,
          streamKey: ctx.session.streamKey,
          packageCode,
          extendStreamId,
        });

        const result = await sweepToTreasury(secretEnc);
        await prisma.pendingPayment.update({
          where: { id: payment.id },
          data: {
            status: result.swept ? 'SWEPT' : 'CONFIRMED',
            sweptAt: result.swept ? new Date() : null,
          },
        });

        await showLiveConsole(ctx, stream);
      } catch (err) {
        console.error('[checkout activate]', err);
        await editConsole(
          ctx,
          `Payment received but activation failed: ${esc(err.message)}\nSupport will assist.`,
          backHomeKeyboard()
        );
      }
    })
    .catch(async (err) => {
      await prisma.pendingPayment.updateMany({
        where: { id: payment.id, status: 'WAITING' },
        data: { status: 'EXPIRED' },
      });
      if (String(err.message).includes('expired')) {
        try {
          await editConsole(ctx, '⏱ Checkout window expired. Start again from Home.', backHomeKeyboard());
        } catch {
          /* ignore */
        }
      }
    });
}

// ---------- Text input router ----------

async function handleText(ctx) {
  const step = ctx.session?.step;
  if (!step) return;
  const text = (ctx.message?.text || '').trim();
  if (!text) return;

  // Remove submitted CA, RTMP URL and stream-key messages from the chat.
  await safeDelete(ctx, ctx.message.message_id);

  if (step === 'await_token') {
    const result = await verifyTokenCa(text);
    if (!result.valid) {
      await editConsole(ctx,
        `❌ Invalid token CA\\n<code>${esc(result.error || 'Unknown error')}</code>\\n\\nPaste a valid pump.fun mint address.`,
        backHomeKeyboard());
      return;
    }
    ctx.session.tokenCa = result.mint;
    ctx.session.ticker = result.ticker;
    return showPackageSelect(ctx);
  }

  if (step === 'await_rtmp') {
    if (!/^rtmps?:\\/\\//i.test(text)) {
      await editConsole(ctx,
        '❌ RTMP URL must start with <code>rtmp://</code> or <code>rtmps://</code>',
        configKeyboard(false));
      return;
    }
    ctx.session.rtmpUrl = text;
    ctx.session.step = 'config';
    return editConsole(ctx,
      '<b>📡 STREAM CONFIGURATION</b>\\n\\n• RTMP URL: <code>Configured</code>\\n• Stream Key: <code>Pending...</code>\\n\\nTap <b>Paste Stream Key</b> to continue.',
      configKeyboard(false));
  }

  if (step === 'await_key') {
    if (text.length < 8) {
      await editConsole(ctx,
        '❌ Stream Key must be at least 8 characters.',
        configKeyboard(false));
      return;
    }
    ctx.session.streamKey = text;
    ctx.session.step = 'config_ready';
    return editConsole(ctx, [
      '<b>📡 STREAM CONFIGURATION</b>',
      '',
      '• RTMP URL: <code>' + (ctx.session.rtmpUrl ? 'Configured' : 'Pending...') + '</code>',
      '• Stream Key: <code>Configured</code>',
      '• Stream Visual: <code>Default PumpStream loop</code>',
      '',
      'Credentials are ready. Continue to checkout.',
    ].join('\\n'), configKeyboard(!!ctx.session.rtmpUrl));
  }
}

// ---------- Callback router ----------

async function handleCallback(ctx) {
  const data = ctx.callbackQuery?.data;
  if (!data) return;
  await ctx.answerCbQuery().catch(() => {});

  const userId = await ensureUser(ctx);

  switch (data) {
    case 'home':
      return showDashboard(ctx);
    case 'start_stream':
      return showTokenSetup(ctx);
    case 'how_it_works':
      return showHowItWorks(ctx);
    case 'help':
      return showHelp(ctx);
    case 'support':
      return showSupport(ctx);
    case 'enter_rtmp':
      ctx.session.step = 'await_rtmp';
      return editConsole(ctx,
        '<b>🔗 RTMP URL</b>\\n\\nPaste your RTMP ingest URL (rtmp:// or rtmps://).\\n\\n<i>Your message will be deleted after validation.</i>',
        configKeyboard(false));
    case 'enter_key':
      ctx.session.step = 'await_key';
      return editConsole(ctx,
        '<b>🔑 STREAM KEY</b>\\n\\nPaste your stream key. It will be stored securely and never echoed back.\\n\\n<i>Your message will be deleted immediately.</i>',
        configKeyboard(false));
    case 'custom_loop_info':
      ctx.session.step = 'config';
      return editConsole(ctx,
        '<b>🎬 CUSTOM STREAM LOOP</b>\\n\\nCustom-loop upload is not part of this UI-only pass yet. The default PumpStream loop will be used.\\n\\nYour RTMP URL and Stream Key setup can continue below.',
        configKeyboard(!!(ctx.session.rtmpUrl && ctx.session.streamKey)));
    case 'validate_config':
      if (!ctx.session.rtmpUrl || !ctx.session.streamKey) {
        return showConfig(ctx);
      }
      return showCheckout(ctx);
    case 'pay_sol': {
      const code = ctx.session.packageCode;
      if (!code) return showPackageSelect(ctx);
      return startCheckout(ctx, code);
    }
    case 'claim_trial': {
      const ca = ctx.session.tokenCa;
      const key = ctx.session.streamKey;
      const eligible = await checkTrialEligibility(userId, ca, key);
      if (!eligible) {
        await editConsole(ctx, '🔒 Trial not available for this combination.', checkoutKeyboard({ trialEligible: false }));
        return;
      }
      await claimTrialLock(userId, ca, key);
      try {
        const stream = await activateStream(ctx, {
          userId,
          tokenCa: ca,
          ticker: ctx.session.ticker,
          rtmpUrl: ctx.session.rtmpUrl,
          streamKey: key,
          packageCode: 'TRIAL',
        });
        await showLiveConsole(ctx, stream);
      } catch (err) {
        await editConsole(ctx, `Failed to start trial: ${esc(err.message)}`, backHomeKeyboard());
      }
      return;
    }
    case 'refresh_timer': {
      const live = await getLiveStream(userId);
      if (!live) return showDashboard(ctx);
      return showLiveConsole(ctx, live);
    }
    case 'upgrade':
      return showUpgrade(ctx);
    case 'back_to_console': {
      const live = await getLiveStream(userId);
      if (!live) return showDashboard(ctx);
      return showLiveConsole(ctx, live);
    }
    case 'stop_stream': {
      const live = await getLiveStream(userId);
      if (live) {
        stopStream(live.id);
        await prisma.stream.update({
          where: { id: live.id },
          data: { status: 'STOPPED' },
        });
      }
      await editConsole(ctx, '⏹️ Stream stopped.', dashboardKeyboard());
      return;
    }
    default:
      break;
  }

  if (data.startsWith('pkg_')) {
    const code = data.slice(4);
    if (!getPackage(code) || code === 'TRIAL') {
      return showPackageSelect(ctx);
    }
    ctx.session.packageCode = code;
    return showConfig(ctx);
  }

  if (data.startsWith('extend_')) {
    const code = data.slice(7);
    const live = await getLiveStream(userId);
    if (!live) return showDashboard(ctx);
    ctx.session.tokenCa = live.tokenCa;
    ctx.session.ticker = live.ticker;
    ctx.session.packageCode = code;
    ctx.session.rtmpUrl = live.rtmpUrl;
    try {
      ctx.session.streamKey = decrypt(live.streamKeyEnc);
    } catch {
      ctx.session.streamKey = null;
    }
    return startCheckout(ctx, code, live.id);
  }
}

function registerHandlers(bot) {
  bot.start(async (ctx) => {
    await ensureUser(ctx);
    ctx.session = ctx.session || {};
    await showDashboard(ctx);
  });

  bot.on('text', handleText);
  bot.on('callback_query', handleCallback);

  bot.on('message', async (ctx) => {
    if (ctx.message?.text) return;
    if (ctx.session?.step) {
      await safeDelete(ctx, ctx.message.message_id);
    }
  });
}

module.exports = {
  registerHandlers,
  showDashboard,
  showLiveConsole,
  activateStream,
  scheduleTrialNudge,
  getLiveStream,
  nudgeTimers,
};
