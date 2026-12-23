import { Suspense } from 'react';
import { SavedWorkspace } from '@/components/saved/saved-workspace';

export default function SavedPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-[1360px] px-4 py-12 text-xs text-muted-foreground">
          Loading Saved Journeys &amp; Preferences...
        </div>
      }
    >
      <SavedWorkspace />
    </Suspense>
  );
}
