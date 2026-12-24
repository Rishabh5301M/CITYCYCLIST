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
        src: '/icons/logo-mark.png?v=2',
        sizes: '2048x2048',
        type: 'image/png',
        purpose: 'any',
      },
    ],
  };
}
