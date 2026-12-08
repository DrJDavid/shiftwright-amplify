import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Inline the Gen 3 backend URL and publishable key into browser code. Both are safe to
  // ship to the browser; nothing that bypasses row-level security ever goes here.
  env: {
    AMPLIFY_BACKEND_URL: process.env.AMPLIFY_BACKEND_URL,
    AMPLIFY_BACKEND_PUBLISHABLE_KEY: process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY,
  },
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
