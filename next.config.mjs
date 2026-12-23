/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ['maplibre-gl'],
  images: {
    unoptimized: true,
  },
  outputFileTracingIncludes: {
    '/api/graph': ['./public/data/cities/**/*'],
    '/api/environment': ['./public/data/env-cache/**/*'],
  },
};

export default nextConfig;
