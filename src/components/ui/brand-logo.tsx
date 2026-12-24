'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';

export interface BrandLogoProps {
  className?: string;
}

/**
 * Renders `/icons/logo-mark.png` when present in `public/icons/`, gracefully
 * falling back to a crisp geometric route-wheel SVG mark in navy, sky, and amber.
 */
export function BrandLogo({ className }: BrandLogoProps) {
  const [imgFailed, setImgFailed] = React.useState(false);

  if (!imgFailed) {
    return (
      <img
        src="/icons/logo-mark.png"
        alt="CityCyclist mark"
        width={28}
        height={28}
        onError={() => setImgFailed(true)}
        className={cn('h-7 w-7 shrink-0 rounded-md object-cover', className)}
      />
    );
  }

  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      className={cn('h-7 w-7 shrink-0', className)}
      aria-hidden="true"
    >
      <rect x="1" y="1" width="30" height="30" rx="9" fill="#163A70" />
      <circle cx="10.5" cy="20.5" r="3.8" stroke="#FFFFFF" strokeWidth="1.8" />
      <circle cx="21.5" cy="20.5" r="3.8" stroke="#7DD3FC" strokeWidth="1.8" />
      <path
        d="M10.5 20.5L15 11.5H19L21.5 20.5M15 11.5L18.2 17H12.5"
        stroke="#FFFFFF"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="19.5" cy="8.5" r="1.7" fill="#E8A317" />
    </svg>
  );
}
