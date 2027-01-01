/**
 * Per-user sliding-window limiter for Telegram updates.
 * Uses process memory; for multi-replica deployments, replace with a shared store.
 */
const MAX_EVENTS = Math.max(1, Number(process.env.RATE_LIMIT_MAX_EVENTS || 25));
const WINDOW_MS = Math.max(1000, Number(process.env.RATE_LIMIT_WINDOW_MS || 60000));
const windows = new Map();

function rateLimiter({ maxEvents = MAX_EVENTS, windowMs = WINDOW_MS } = {}) {
  return async (ctx, next) => {
    const id = ctx.from?.id;
    if (!id) return next();
    const now = Date.now();
    const key = String(id);
    const cutoff = now - windowMs;
    const events = (windows.get(key) || []).filter((time) => time > cutoff);
    if (events.length >= maxEvents) {
      if (ctx.callbackQuery) {
        await ctx.answerCbQuery('Please slow down and try again shortly.', { show_alert: false }).catch(() => {});
      } else if (ctx.message) {
        await ctx.deleteMessage().catch(() => {});
      }
      windows.set(key, events);
      return;
    }
    events.push(now);
    windows.set(key, events);
    return next();
  };
}

module.exports = { rateLimiter, windows };
