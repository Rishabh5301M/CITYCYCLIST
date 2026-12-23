import Link from 'next/link';
import { ArrowLeft, Wrench } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

interface RoutePlaceholderProps {
  title: string;
  routeLabel: string;
  description: string;
  plannedScope: string[];
  targetPrompt: string;
}

export function RoutePlaceholder({
  title,
  routeLabel,
  description,
  plannedScope,
  targetPrompt,
}: RoutePlaceholderProps) {
  return (
    <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Badge variant="default">{targetPrompt}</Badge>
            <code className="text-xs text-muted-foreground">{routeLabel}</code>
          </div>
          <CardTitle className="mt-2 text-2xl">{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="rounded-xl border border-border bg-elevated p-4">
            <p className="mb-2 text-xs font-medium text-foreground">Planned Module Scope</p>
            <ul className="space-y-1.5 text-sm text-muted-foreground">
              {plannedScope.map((item) => (
                <li key={item}>• {item}</li>
              ))}
            </ul>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button asChild variant="default" size="sm">
              <Link href="/">
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back to Overview</span>
              </Link>
            </Button>
            <Button asChild variant="secondary" size="sm">
              <Link href="/diagnostics">
                <Wrench className="h-3.5 w-3.5" />
                <span>Open Engine Diagnostics</span>
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
