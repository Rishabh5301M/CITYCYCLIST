import Link from 'next/link';
import { Compass, MapPinOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Surface } from '@/components/ui/surface';

export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center justify-center px-4 py-20 text-center">
      <Surface variant="flat" padding="lg" className="w-full space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-border bg-subtle text-brand">
          <MapPinOff className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-brand">404 · Page Not Found</p>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            This route doesn&apos;t exist
          </h1>
          <p className="text-sm text-muted-foreground">
            Check the URL or head back to the interactive route planner or home overview.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
          <Button asChild variant="primary" size="md">
            <Link href="/planner">
              <Compass className="h-4 w-4" aria-hidden="true" />
              <span>Open Planner</span>
            </Link>
          </Button>
          <Button asChild variant="outline" size="md">
            <Link href="/">Back Home</Link>
          </Button>
        </div>
      </Surface>
    </div>
  );
}
