'use client';

import * as React from 'react';
import Link from 'next/link';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Surface } from '@/components/ui/surface';

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center justify-center px-4 py-20 text-center">
      <Surface variant="flat" padding="lg" className="w-full space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-border bg-[var(--status-error-bg)] text-[var(--status-error-fg)]">
          <AlertTriangle className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            Something went wrong
          </h1>
          <p className="text-sm text-muted-foreground">
            {error.message || 'An unexpected error interrupted this view.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
          <Button type="button" variant="primary" size="md" onClick={reset}>
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>Try Again</span>
          </Button>
          <Button asChild variant="outline" size="md">
            <Link href="/">Back Home</Link>
          </Button>
        </div>
      </Surface>
    </div>
  );
}
