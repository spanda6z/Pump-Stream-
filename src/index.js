require('dotenv').config();

const { Telegraf } = require('telegraf');
const { createSessionStore, prisma } = require('./bot/sessionStore');
const { registerHandlers, nudgeTimers } = require('./bot/handlers');
const { startStream, stopStream, listActive } = require('./services/streamer');
const { sweepToTreasury } = require('./services/solana');
const { decrypt } = require('./utils/crypto');
const { rateLimiter } = require('./bot/rateLimiter');

async function recoverActiveStreams(bot) {
  const now = new Date();
  await prisma.stream.updateMany({
    where: { status: 'LIVE', endsAt: { lte: now } },
    data: { status: 'ENDED' },
  });
  const active = await prisma.stream.findMany({
    where: { status: 'LIVE', endsAt: { gt: now } },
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
    } catch (err) {
      console.error(`[recovery] failed to restore stream ${stream.id}:`, err.message);
      await prisma.stream.update({
        where: { id: stream.id },
        data: { status: 'ENDED', ffmpegPid: null },
      });
    }
  }
}

async function reconcilePayments() {
  const now = new Date();
  await prisma.pendingPayment.updateMany({
    where: { status: 'WAITING', expiresAt: { lte: now } },
    data: { status: 'EXPIRED' },
  });
  const pendingSweep = await prisma.pendingPayment.findMany({
    where: { status: 'CONFIRMED', sweptAt: null },
  });
  for (const payment of pendingSweep) {
    try {
      const result = await sweepToTreasury(payment.depositSecretEnc);
      if (result.swept || result.reason === 'insufficient_balance') {
        await prisma.pendingPayment.update({
          where: { id: payment.id },
          data: {
            status: result.swept ? 'SWEPT' : 'SWEPT',
            sweptAt: new Date(),
          },
        });
        console.log(`[reconcile] settled sweep ${payment.id}: ${result.reason || result.signature}`);
      }
    } catch (err) {
      console.error(`[reconcile] sweep failed ${payment.id}:`, err.message);
    }
  }
}

async function main() {
  const token = process.env.BOT_TOKEN;
  if (!token) throw new Error('BOT_TOKEN is required');

  const bot = new Telegraf(token);
  const sessionStore = createSessionStore();

  // Throttle updates before database/session work.
  bot.use(rateLimiter());
  bot.use(async (ctx, next) => {
    const key = ctx.from?.id ? String(ctx.from.id) : null;
    if (!key) return next();
    ctx.session = (await sessionStore.get(key)) || {};
    await next();
    await sessionStore.set(key, ctx.session);
  });

  registerHandlers(bot);

  await recoverActiveStreams(bot);
  await reconcilePayments();

  const reconcileTimer = setInterval(() => {
    reconcilePayments().catch((err) => console.error('[reconcile interval]', err));
  }, 5 * 60 * 1000);

  const shutdown = async (signal) => {
    console.log(`[shutdown] ${signal} received`);
    clearInterval(reconcileTimer);
    for (const id of listActive()) stopStream(id);
    for (const timer of nudgeTimers.values()) clearTimeout(timer);
    nudgeTimers.clear();
    await bot.stop(signal);
    await prisma.$disconnect();
    process.exit(0);
  };
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));

  await bot.telegram.setMyCommands([{ command: 'start', description: 'Open PumpStream console' }]);
  await bot.launch();
  console.log('PumpStream v2.1 is online');
}

main().catch((err) => {
  console.error('Fatal:', err);
  process.exit(1);
});
