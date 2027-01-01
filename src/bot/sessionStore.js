/**
 * PostgreSQL-backed Telegraf session adapter.
 * Stores consoleMsgId and workflow step/data so the single-message
 * console survives restarts without Redis.
 */
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

function createSessionStore() {
  return {
    async get(key) {
      // key is usually the Telegram user id as string
      const userId = BigInt(key);
      const row = await prisma.botSession.findUnique({
        where: { userId },
      });
      if (!row) return undefined;
      return {
        consoleMsgId: row.consoleMsgId ?? undefined,
        step: row.step ?? undefined,
        ...(row.data && typeof row.data === 'object' ? row.data : {}),
      };
    },

    async set(key, value) {
      const userId = BigInt(key);
      const { consoleMsgId, step, ...rest } = value || {};
      const data = Object.keys(rest).length ? rest : null;

      await prisma.botSession.upsert({
        where: { userId },
        create: {
          userId,
          consoleMsgId: consoleMsgId ?? null,
          step: step ?? null,
          data,
        },
        update: {
          consoleMsgId: consoleMsgId ?? null,
          step: step ?? null,
          data,
        },
      });
    },

    async delete(key) {
      const userId = BigInt(key);
      await prisma.botSession.deleteMany({ where: { userId } });
    },
  };
}

module.exports = { createSessionStore, prisma };
