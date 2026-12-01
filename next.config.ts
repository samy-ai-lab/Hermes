import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  eslint: { ignoreDuringBuilds: true },
  // Démo : on ne bloque pas le déploiement sur une erreur de typage.
  typescript: { ignoreBuildErrors: true },
};

export default nextConfig;
