FROM node:20-bookworm-slim

# FFmpeg for RTMP workers
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install dependencies first (better layer caching)
COPY package.json package-lock.json* ./
# prisma CLI needed at runtime for db push on boot
RUN npm ci --omit=dev 2>/dev/null || npm install --omit=dev
RUN npm install prisma@5.22.0 --no-save 2>/dev/null || true

# Prisma schema + client generate
COPY prisma ./prisma
RUN npx prisma generate

# Application source
COPY src ./src
COPY assets ./assets
COPY scripts ./scripts

RUN chmod +x scripts/docker-entrypoint.sh

ENV NODE_ENV=production

# Non-root user
RUN useradd -m -u 1001 pumpstream && chown -R pumpstream:pumpstream /app
USER pumpstream

ENTRYPOINT ["scripts/docker-entrypoint.sh"]
