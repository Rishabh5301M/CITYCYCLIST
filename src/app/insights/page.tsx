import { RoutePlaceholder } from '@/components/layout/route-placeholder';

export default function InsightsPage() {
  return (
    <RoutePlaceholder
      title="Trip Analytics & Personal Mobility Insights"
      routeLabel="/insights"
      targetPrompt="Planned — Prompt 9"
      description="Track cumulative riding distance, estimated PM2.5 dose avoided compared to fastest routes, energy expended, and CO2 emissions displaced."
      plannedScope={[
        'Zero-config localStorage trip ledger (optional Supabase PostGIS sync)',
        'Historical exposure-avoided & distance breakdown charts',
        'Explicit provenance labels separating estimates from measured rides',
      ]}
    />
  );
}
