FROM node:20-bookworm-slim

# FFmpeg for RTMP workers
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install dependencies first (better layer caching)
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev 2>/dev/null || npm install --omit=dev

# Prisma
COPY prisma ./prisma
RUN npx prisma generate

# Application source
COPY src ./src
COPY assets ./assets

# Read-only assets at runtime (compose mounts if needed)
ENV NODE_ENV=production

# Non-root user
RUN useradd -m -u 1001 pumpstream && chown -R pumpstream:pumpstream /app
USER pumpstream

CMD ["node", "src/index.js"]
