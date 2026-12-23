import { RoutePlaceholder } from '@/components/layout/route-placeholder';

export default function MethodologyPage() {
  return (
    <RoutePlaceholder
      title="Methodology, Formulas & Data Transparency"
      routeLabel="/methodology"
      targetPrompt="Planned — Prompt 11"
      description="Full scientific documentation of CityCyclist's physics power model, 3-layer hybrid pollution & inhaled dose equations, NOAA solar vector, safety scoring, and licensing."
      plannedScope={[
        'Exact equations & parameter tables for Modules A, B, C, D, and E',
        'Explicit separation of Measured, Modelled, Estimated, Cached, and Unknown data',
        'OpenStreetMap ODbL, Open-Meteo CC-BY 4.0, OpenAQ v3, and MapLibre attributions',
      ]}
    />
  );
}
