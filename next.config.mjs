import { networkInterfaces } from "node:os";

/** @type {import('next').NextConfig} */
const nextConfig = {
  // The admin panel is the same app run with SERVICE_ROLE=admin (see proxy.ts). It builds into its
  // own folder so `npm run dev` and `npm run dev:admin` can run side by side.
  distDir: process.env.SERVICE_ROLE === "admin" ? ".next-admin" : ".next",
  serverExternalPackages: ["postgres"],
  devIndicators: false,
  poweredByHeader: false,
  // Allow the laptop's current private Wi-Fi IP for same-network previews.
  allowedDevOrigins: ["127.0.0.1", ...Object.entries(networkInterfaces())
    .filter(([name]) => name.startsWith("wl"))
    .flatMap(([, entries]) => entries ?? [])
    .filter(({ family, address }) => family === "IPv4" && /^(192\.168|10|172\.(1[6-9]|2[0-9]|3[01]))\./.test(address))
    .map(({ address }) => address)],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
        ],
      },
    ];
  },
};

export default nextConfig;
