/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ['maplibre-gl'],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
