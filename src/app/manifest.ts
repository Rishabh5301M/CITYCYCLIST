import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'CityCyclist',
    short_name: 'CityCyclist',
    description:
      'Multi-objective cycling route planning balancing time, estimated air-pollution exposure, climbing effort, safety, and shade.',
    start_url: '/',
    display: 'standalone',
    theme_color: '#0F766E',
    background_color: '#F5F7F5',
    icons: [
      {
        src: '/icons/icon.svg',
        sizes: 'any',
        type: 'image/svg+xml',
        purpose: 'any',
      },
      {
        src: '/icons/icon.svg',
        sizes: 'any',
        type: 'image/svg+xml',
        purpose: 'maskable',
      },
    ],
  };
}
