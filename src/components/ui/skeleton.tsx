import * as React from 'react';
import { cn } from '@/lib/utils';

export interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {}

/**
 * Calm layout-matching skeleton block respecting `prefers-reduced-motion`.
 */
export function Skeleton({ className, ...props }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'rounded-md bg-subtle motion-safe:animate-pulse motion-reduce:animate-none',
        className,
      )}
      {...props}
    />
  );
}
