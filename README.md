# PumpStream — Automated 24/7 Solana pump.fun Streaming Bot

## Quick Setup
1. **Install Dependencies:**
   ```bash
   npm install
   ```
2. **Ensure FFmpeg is installed on your server:**
   ```bash
   sudo apt update && sudo apt install -y ffmpeg
   ```
3. **Configure Environment:**
   Copy `.env.example` to `.env` and fill in your `BOT_TOKEN`, `DATABASE_URL`, `HELIUS_RPC_URL`, and `TREASURY_PUBLIC_KEY`.
4. **Add Default Stream Video:**
   Place your looping 720p/1080p stream asset at `./assets/default_loop.mp4`.
5. **Initialize PostgreSQL Database:**
   ```bash
   npx prisma generate
   npx prisma db push
   ```
6. **Start the Bot:**
   ```bash
   npm start
   ```
