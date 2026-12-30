import type { NextConfig } from "next";
import engine from "./src/config/engine.json";
import sounds from "./src/config/sounds.json";

const common = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const config: NextConfig = {
  poweredByHeader: false,
  // The account tests build into their own folder because public settings are fixed at build time.
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  typescript: { ignoreBuildErrors: false },
  headers: async () => [
    { source: "/:path*", headers: common },
    {
      // Versioned path, so the files never change. The worker gets its own policy: run its script and fetch its WASM, nothing else.
      source: `${engine.directory}/:file*`,
      headers: [
        { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
        { key: "Content-Security-Policy", value: "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'" },
        { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
      ],
    },
    // Versioned path as well: a changed sound goes into a new folder.
    { source: `${sounds.directory}/:file*`, headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
  ],
};
export default config;
