import { Suspense } from 'react';
import { CompareWorkspace } from '@/components/compare/compare-workspace';

export default function ComparePage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto flex min-h-[70vh] max-w-7xl items-center justify-center p-6 text-sm text-muted-foreground">
          Loading CityCyclist Route Comparison...
        </div>
      }
    >
      <CompareWorkspace />
    </Suspense>
  );
}
