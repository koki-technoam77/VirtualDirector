# Render container: reads a RenderJob JSON on stdin, writes one RenderResult JSON line on stdout.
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
ENTRYPOINT ["node", "/app/render.mjs"]
