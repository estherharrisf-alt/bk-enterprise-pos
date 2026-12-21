import type { NextConfig } from "next";

// Front-end-only demo: exported as static files, no Next.js server at runtime.
// Cache Components / Partial Prefetching are not supported with `output: "export"`.
const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
