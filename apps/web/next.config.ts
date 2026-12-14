import type { NextConfig } from "next";

const config: NextConfig = {
  // The schemas package is TypeScript source: let Next compile it.
  transpilePackages: ["@soc/core"],
};

export default config;
