import { Database, Route, Shield, Zap } from 'lucide-react';
import { DataPipelineLiveCheck } from '@/components/data-pipeline-live-check';
import { EnginePhysicsSandbox } from '@/components/engine-physics-sandbox';
import { RoutingParetoSandbox } from '@/components/routing-pareto-sandbox';
import { SafetyThermalSandbox } from '@/components/safety-thermal-sandbox';
import { Separator } from '@/components/ui/separator';
import { isSupabaseConfigured } from '@/lib/env';

const JUMP_LINKS = [
  { href: '#pipeline-check', label: 'Data Pipeline', icon: Database },
  { href: '#physics-sandbox', label: 'Effort & Dose (D/B)', icon: Zap },
  { href: '#safety-sandbox', label: 'Safety & Solar (C/E)', icon: Shield },
  { href: '#routing-sandbox', label: 'A* & Pareto (A)', icon: Route },
];

export default function DiagnosticsPage() {
  const supabaseActive = isSupabaseConfigured();

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-8 px-4 py-8 sm:px-6">
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-cc-accent">Engineering Verification Suite</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
              Engine Diagnostics &amp; Live Sandboxes
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">
              Interactive verification tools relocated from Prompts 1–4. All metrics derive directly
              from real cached OSM graphs, live Open-Meteo forecasts, and OpenAQ v3 sensors.
            </p>
          </div>
          <div className="inline-flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-muted-foreground">
            <Database className="h-3.5 w-3.5 text-cc-accent" />
            <span>
              Persistence: {supabaseActive ? 'Supabase PostGIS' : 'localStorage (zero-config)'}
            </span>
          </div>
        </div>

        <nav aria-label="Diagnostics sections" className="flex flex-wrap gap-2">
          {JUMP_LINKS.map((item) => {
            const Icon = item.icon;
            return (
              <a
                key={item.href}
                href={item.href}
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:border-cc-border-strong hover:text-foreground"
              >
                <Icon className="h-3.5 w-3.5 text-cc-accent" />
                <span>{item.label}</span>
              </a>
            );
          })}
        </nav>
      </section>

      <div id="pipeline-check" className="scroll-mt-24">
        <DataPipelineLiveCheck />
      </div>

      <Separator />

      <div id="physics-sandbox" className="scroll-mt-24">
        <EnginePhysicsSandbox />
      </div>

      <Separator />

      <div id="safety-sandbox" className="scroll-mt-24">
        <SafetyThermalSandbox />
      </div>

      <Separator />

      <div id="routing-sandbox" className="scroll-mt-24">
        <RoutingParetoSandbox />
      </div>
    </div>
  );
}
