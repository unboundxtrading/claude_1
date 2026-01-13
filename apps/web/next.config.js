/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ['@networth/shared'],
  experimental: {
    serverActions: true,
  },
};

module.exports = nextConfig;
