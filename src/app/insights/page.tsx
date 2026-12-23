import { Suspense } from 'react';
import { InsightsWorkspace } from '@/components/insights/insights-workspace';

export default function InsightsPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-[1440px] px-4 py-12 text-xs text-muted-foreground">
          Loading City Insights Dashboard...
        </div>
      }
    >
      <InsightsWorkspace />
    </Suspense>
  );
}
