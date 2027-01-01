# PumpStream v2.0

Hardened, enterprise-grade Telegram bot + automated 24/7 RTMP streaming engine for Solana `pump.fun` tokens.

**Tone:** Dark-mode command console · Obsidian `#090A0F` · Solana emerald `#14F195` · Electric purple `#9945FF`

## Features

- Single-message-edit console UI (`editMessageText`)
- Tiered SOL checkout with ephemeral deposit wallets + automatic treasury sweep
- Multi-layered 60-minute free trial gating (user + token CA + stream-key hash + global concurrent cap)
- Crash recovery: restores live FFmpeg workers and reconciles pending payments on startup
- AES-256-GCM encrypted secret storage for deposit keypairs and stream keys
- PostgreSQL session store (no Redis required)

## Package Tiers

| Code | Name              | Price   | Duration   |
|------|-------------------|---------|------------|
| 6H   | 6-Hour Starter    | 0.15 SOL| 360 min    |
| 12H  | 12-Hour Momentum  | 0.25 SOL| 720 min    |
| 24H  | 24/7 Pro          | 0.40 SOL| 1,440 min  |
| 7D   | 7-Day Dominance   | 2.00 SOL| 10,080 min |
| TRIAL| 60-Min Free Trial | free    | 60 min     |

## Quick Start (Docker)

```bash
cp .env.example .env
# Edit .env → BOT_TOKEN, HELIUS_RPC_URL, TREASURY_PUBLIC_KEY, ENCRYPTION_SECRET_KEY

# Place a looping video at assets/default_loop.mp4 (or set DEFAULT_LOOP_VIDEO)
docker compose up -d --build
docker compose exec app npx prisma migrate deploy   # or db push on first run
```

## Local Development

```bash
npm install
npx prisma generate
npx prisma db push
# Ensure FFmpeg is on PATH
npm run dev
```

## Environment

See `.env.example`. Required:

- `BOT_TOKEN`
- `DATABASE_URL`
- `HELIUS_RPC_URL`
- `TREASURY_PUBLIC_KEY`
- `ENCRYPTION_SECRET_KEY` (32-byte hex or base64)

## Project Layout

```
├── package.json
├── .env.example
├── Dockerfile
├── docker-compose.yml
├── pumpstream.service
├── prisma/schema.prisma
├── assets/
│   └── default_loop.mp4   # you provide
└── src/
    ├── index.js
    ├── config/packages.js
    ├── utils/crypto.js
    ├── bot/
    │   ├── sessionStore.js
    │   ├── keyboards.js
    │   └── handlers.js
    └── services/
        ├── solana.js
        └── streamer.js
```

## Operational Notes

- On startup the process marks expired streams `ENDED`, respawns FFmpeg for remaining TTL streams, and sweeps any `CONFIRMED` but unswept payments.
- `reconcilePayments` also runs every 5 minutes.
- Trial conversion nudge fires ~15 minutes before trial end.
- Deposit wallets are single-use; balance minus 5000 lamports is swept to treasury on confirmation.

## Pre-start Banner

Upload a 640×360 dark-mode hero banner via `@BotFather` → Edit Bot → Edit Description / Botpic or set as the start media. A generated asset is available locally as `assets/banner_640x360.png`.

## License

UNLICENSED / private.
