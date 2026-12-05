import type { NextConfig } from "next";

const config: NextConfig = {
  // local tool: no telemetry-style headers, no image optimisation needed
  poweredByHeader: false,
  images: { unoptimized: true },
  devIndicators: false,
};

export default config;
