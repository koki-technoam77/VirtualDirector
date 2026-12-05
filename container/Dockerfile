# Render container: stays alive; the Durable Object runs `node /app/render.mjs` (RenderJob JSON on stdin, one
# RenderResult line on stdout) or `node /app/prep.mjs` (PrepJob) inside it with exec().
# Standalone: docker run -i --entrypoint node <image> /app/render.mjs < job.json
# Build the bundle first: pnpm run build:container
FROM --platform=linux/amd64 node:22-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg fonts-noto-cjk fontconfig \
 && fc-cache -f \
 && rm -rf /var/lib/apt/lists/*
COPY container/fonts-noto-sans-jp.conf /etc/fonts/conf.d/99-noto-sans-jp.conf
RUN fc-cache -f
WORKDIR /app
COPY container/dist/render.mjs /app/render.mjs
COPY container/dist/prep.mjs /app/prep.mjs
ENTRYPOINT ["sleep", "infinity"]
