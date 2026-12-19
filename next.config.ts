import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Access-Control-Allow-Methods", value: "GET, OPTIONS" },
          {
            key: "Access-Control-Allow-Headers",
            value: "X-Requested-With, Content-Type, Accept",
          },
          {
            key: "Content-Security-Policy",
            value:
              "frame-ancestors 'self' https://www.owlbear.rodeo https://*.owlbear.rodeo http://192.168.1.7:*;",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
