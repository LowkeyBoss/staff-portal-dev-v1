import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Arena previews are proxied from a unique subdomain of e2b.app in development.
  allowedDevOrigins: ["*.e2b.app"],
};

export default nextConfig;
