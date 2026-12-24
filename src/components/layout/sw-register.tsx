'use client';

import * as React from 'react';

/**
 * Registers the lightweight static-shell service worker in production only.
 */
export function SwRegister() {
  React.useEffect(() => {
    if (process.env.NODE_ENV !== 'production') return;
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Ignore registration failures in restricted browser environments.
    });
  }, []);

  return null;
}
