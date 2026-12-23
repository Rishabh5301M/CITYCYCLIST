import { Suspense } from 'react';
import { EnvironmentWorkspace } from '@/components/environment/environment-workspace';

export default function EnvironmentPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-[1440px] px-4 py-12 text-xs text-muted-foreground">
          Loading Environmental Explorer...
        </div>
      }
    >
      <EnvironmentWorkspace />
    </Suspense>
  );
}
