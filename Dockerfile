FROM node:20-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates fonts-dejavu-core && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --omit=dev
COPY prisma ./prisma
RUN npx prisma generate
COPY src ./src
RUN mkdir -p /app/assets/custom
COPY scripts ./scripts
RUN mkdir -p /app/assets/custom && if [ ! -s /app/assets/default_loop.mp4 ]; then ffmpeg -hide_banner -loglevel error -f lavfi -i "color=c=0x090A0F:s=1280x720:r=30:d=12" -vf "drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf:text='PUMPSTREAM':fontcolor=0x14F195:fontsize=76:x=(w-text_w)/2:y=(h-text_h)/2-35,drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf:text='LIVE  |  24/7 SOLANA STREAM ENGINE':fontcolor=white:fontsize=30:x=(w-text_w)/2:y=(h-text_h)/2+55" -an -c:v libx264 -preset veryfast -pix_fmt yuv420p -movflags +faststart -y /app/assets/default_loop.mp4; fi
RUN chmod +x scripts/docker-entrypoint.sh && useradd -m -u 1001 pumpstream && chown -R pumpstream:pumpstream /app
ENV NODE_ENV=production
USER pumpstream
ENTRYPOINT ["scripts/docker-entrypoint.sh"]
