import { Suspense } from 'react';
import { PlannerWorkspace } from '@/components/planner/planner-workspace';

export default function PlannerPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto flex min-h-[70vh] max-w-7xl items-center justify-center p-6 text-sm text-muted-foreground">
          Loading CityCyclist Route Planner...
        </div>
      }
    >
      <PlannerWorkspace />
    </Suspense>
  );
}
