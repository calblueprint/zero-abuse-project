import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    return [
      {
        source: "/intelligence-library",
        destination: "/library",
        permanent: true,
      },
      {
        source: "/intelligence",
        destination: "/accidents",
        permanent: true,
      },
      {
        source: "/intelligence/items/:itemId",
        destination: "/accidents/:itemId",
        permanent: true,
      },
    ];
  },
  compiler: {
    styledComponents: true,
  },
};

export default nextConfig;
