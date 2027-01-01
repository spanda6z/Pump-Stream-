require('dotenv').config();

const { Telegraf } = require('telegraf');
const { createSessionStore, prisma } = require('./bot/sessionStore');
const { registerHandlers, scheduleTrialNudge, nudgeTimers } = require('./bot/handlers');
const { startStream, stopStream, listActive } = require('./services/streamer');
const { sweepToTreasury } = require('./services/solana');
const { decrypt } = require('./utils/crypto');

async function recoverActiveStreams(bot) {
  const now = new Date();

  await prisma.stream.updateMany({
    where: {
      status: 'LIVE',
      endsAt: { lte: now },
    },
    data: { status: 'ENDED' },
  });

  const active = await prisma.stream.findMany({
    where: {
      status: 'LIVE',
      endsAt: { gt: now },
    },
  });

  console.log(`[recovery] found ${active.length} live stream(s) to restore`);

  for (const stream of active) {
    try {
      const streamKey = decrypt(stream.streamKeyEnc);
      const { pid } = startStream({
        streamId: stream.id,
        rtmpUrl: stream.rtmpUrl,
        streamKey,
      });
      await prisma.stream.update({
        where: { id: stream.id },
        data: { ffmpegPid: pid, lastHeartbeat: new Date() },
      });

      if (stream.packageCode === 'TRIAL') {
        await prisma.botSession.findUnique({
          where: { userId: stream.userId },
        });
      }
    } catch (err) {
      console.error(`[recovery] failed to restore stream ${stream.id}:`, err.message);
      await prisma.stream.update({
        where: { id: stream.id },
        data: { status: 'ENDED' },
      });
    }
  }
}

async function reconcilePayments() {
  const now = new Date();

  await prisma.pendingPayment.updateMany({
    where: {
      status: 'WAITING',
      expiresAt: { lte: now },
    },
    data: { status: 'EXPIRED' },
  });

  const pendingSweep = await prisma.pendingPayment.findMany({
    where: {
      status: 'CONFIRMED',
      sweptAt: null,
    },
  });

  for (const payment of pendingSweep) {
    try {
      const result = await sweepToTreasury(payment.depositSecretEnc);
      if (result.swept) {
        await prisma.pendingPayment.update({
          where: { id: payment.id },
          data: { status: 'SWEPT', sweptAt: new Date() },
        });
        console.log(`[reconcile] swept payment ${payment.id}`);
      }
    } catch (err) {
      console.error(`[reconcile] sweep failed ${payment.id}:`, err.message);
    }
  }
}

async function main() {
  const token = process.env.BOT_TOKEN;
  if (!token) {
    console.error('BOT_TOKEN is required');
    process.exit(1);
  }

  const bot = new Telegraf(token);
  const sessionStore = createSessionStore();

  bot.use(async (ctx, next) => {
    const key = ctx.from?.id ? String(ctx.from.id) : null;
    if (!key) return next();
    ctx.session = (await sessionStore.get(key)) || {};
    await next();
    await sessionStore.set(key, ctx.session);
  });

  registerHandlers(bot);

  try {
    await recoverActiveStreams(bot);
    await reconcilePayments();
  } catch (err) {
    console.error('[startup] recovery failed:', err.message);
    if (String(err.message || '').includes('does not exist')) {
      console.error('[startup] Schema missing. Run: npx prisma db push');
      process.exit(1);
    }
    throw err;
  }

  setInterval(() => {
    reconcilePayments().catch((err) => console.error('[reconcile interval]', err));
  }, 5 * 60 * 1000);

  const shutdown = async (signal) => {
    console.log(`[shutdown] ${signal} received`);
    for (const id of listActive()) {
      stopStream(id);
    }
    for (const t of nudgeTimers.values()) clearTimeout(t);
    nudgeTimers.clear();
    await bot.stop(signal);
    await prisma.$disconnect();
    process.exit(0);
  };
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));

  await bot.launch();
  console.log('PumpStream v2.0 is online');
}

main().catch((err) => {
  console.error('Fatal:', err);
  process.exit(1);
});
