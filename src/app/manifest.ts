import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'CityCyclist',
    short_name: 'CityCyclist',
    description:
      'Multi-objective cycling route planning balancing time, estimated air-pollution exposure, climbing effort, safety, and shade.',
    start_url: '/',
    display: 'standalone',
    theme_color: '#F2F7FC',
    background_color: '#F2F7FC',
    icons: [
      {
        src: '/icons/logo-mark.png',
        sizes: 'any',
        type: 'image/png',
        purpose: 'any',
      },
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
