import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-ring',
  {
    variants: {
      variant: {
        default: 'border-primary/30 bg-primary/10 text-cc-accent',
        secondary: 'border-border bg-elevated text-secondary-foreground',
        outline: 'border-border text-muted-foreground',
        measured:
          'cc-prov-measured border-provenance-measured/30 bg-provenance-measured/10 text-emerald-300',
        modelled:
          'cc-prov-modelled border-provenance-modelled/30 bg-provenance-modelled/10 text-sky-300',
        estimated:
          'cc-prov-estimated border-provenance-estimated/30 bg-provenance-estimated/10 text-amber-300',
        cached:
          'cc-prov-cached border-provenance-cached/30 bg-provenance-cached/10 text-violet-300',
        unknown:
          'cc-prov-unknown border-provenance-unknown/30 bg-provenance-unknown/10 text-slate-300',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
