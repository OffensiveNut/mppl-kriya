import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["node:sqlite", "qrcode"],
  images: {
    unoptimized: true,
  },
  experimental: {
    inlineCss: true,
    optimizePackageImports: ["lucide-react", "recharts"],
  },
  devIndicators: {
    position: "bottom-right",
  },
};

export default nextConfig;
