# shorts-pipeline on Google Cloud Run. One image, two uses:
#   service  `next start`                         → the HTTP API (/api/shorts) and the rendered files (/videos)
#   job      `node scripts/pipeline-job.mjs <id>`  → transcribe, plan and render one recording
# Recordings, renders and music are not in the image: Cloud Run mounts the bucket over
# content/, public/videos/ and assets/bgm/ (see deploy/cloud-run.sh).
FROM node:22-bookworm-slim

# ffmpeg for lib/media.ts; the libraries Remotion's headless Chrome needs (remotion.dev/docs/docker);
# Noto CJK (with the Black weight the telops use) for Japanese text.
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      ffmpeg ca-certificates fontconfig fonts-noto-cjk fonts-noto-cjk-extra fonts-noto-color-emoji \
      libnss3 libdbus-1-3 libatk1.0-0 libatk-bridge2.0-0 libgbm1 libasound2 libxrandr2 libxkbcommon0 \
      libxfixes3 libxcomposite1 libxdamage1 libpango-1.0-0 libcairo2 libcups2 \
 && rm -rf /var/lib/apt/lists/*
# The theme asks for "Noto Sans JP"; Debian names it "Noto Sans CJK JP".
COPY deploy/fonts-noto-sans-jp.conf /etc/fonts/conf.d/99-noto-sans-jp.conf
RUN fc-cache -f

ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
# Download Remotion's headless Chrome at build time, not on the first render.
RUN node -e "require('@remotion/renderer').ensureBrowser().then(() => console.log('browser ready'))"

COPY . .
RUN npm run build \
 && mkdir -p content/videos public/videos assets/bgm

ENV NODE_ENV=production DESK_ENABLED=1 PORT=8080
EXPOSE 8080
CMD ["sh", "-c", "exec node_modules/.bin/next start -H 0.0.0.0 -p ${PORT}"]
