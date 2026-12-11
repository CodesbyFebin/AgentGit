import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",

  // Clean clone URLs: git talks to /<owner>/<repo>.git/... and we route the
  // three smart-HTTP endpoints to the API handlers.
  async rewrites() {
    return [
      { source: "/:owner/:repo/info/refs", destination: "/api/git/:owner/:repo/info/refs" },
      { source: "/:owner/:repo/git-upload-pack", destination: "/api/git/:owner/:repo/git-upload-pack" },
      { source: "/:owner/:repo/git-receive-pack", destination: "/api/git/:owner/:repo/git-receive-pack" },
    ];
  },
  /* config options here */
  typescript: {
    // the build fails on real type errors — the API and dashboard are typed
    ignoreBuildErrors: false,
  },
  reactStrictMode: false,
};

export default nextConfig;
