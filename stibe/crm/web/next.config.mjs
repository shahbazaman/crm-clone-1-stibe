const API_TARGET = process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

const nextConfig = {
  output: "standalone",
  async rewrites() {
    return [
      { source: "/api/v1/:path*", destination: `${API_TARGET}/api/v1/:path*` },
      { source: "/api/public/:path*", destination: `${API_TARGET}/api/public/:path*` },
    ];
  },
};

export default nextConfig;
