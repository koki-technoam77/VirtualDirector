import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Remotion ships native binaries and its own bundler; load it from node_modules at runtime.
  serverExternalPackages: ["@remotion/bundler", "@remotion/renderer"],
  // Rendered shorts keep their /videos/<id>-<short>.mp4|vtt URLs. A file in public/ still wins
  // (rewrites run after public files); otherwise app/media serves it, which `next start` and
  // Cloud Run need because those files are written after the build (see lib/media-files.ts).
  async rewrites() {
    return [{ source: "/videos/:file([a-z0-9-]+\\.(?:mp4|vtt))", destination: "/media/:file" }];
  },
};

export default nextConfig;
