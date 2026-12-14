import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: [
    "@mandate/shared-types",
    "@mandate/policy-engine",
    "@mandate/risk-engine",
    "@mandate/audit-engine",
    "@mandate/core",
    "@mandate/agent-sdk",
    "@mandate/test-fixtures",
  ],
  poweredByHeader: false,
};

export default nextConfig;
