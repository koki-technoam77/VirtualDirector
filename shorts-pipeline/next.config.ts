import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Remotion ships native binaries and its own bundler; load it from node_modules at runtime.
  serverExternalPackages: ["@remotion/bundler", "@remotion/renderer"],
};

export default nextConfig;
