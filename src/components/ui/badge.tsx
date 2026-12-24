import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
  {
    variants: {
      variant: {
        default:
          'border-[var(--border-default)] bg-[var(--brand-soft)] text-[var(--status-success-fg)]',
        secondary: 'border-border bg-subtle text-secondary-foreground',
        outline: 'border-border bg-surface text-muted-foreground',
        measured:
          'border-[#18866b]/25 bg-[var(--status-success-bg)] text-[var(--status-success-fg)]',
        modelled:
          'border-[#3979b8]/25 bg-[var(--status-info-bg)] text-[var(--status-info-fg)]',
        estimated:
          'border-[#c38a35]/25 bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]',
        cached:
          'border-[#7967b8]/25 bg-[#F2EFFA] text-[#5A4896] dark:bg-[#251F3A] dark:text-[#B4A6E8]',
        unknown:
          'border-[var(--border-default)] bg-[var(--status-unknown-bg)] text-[var(--status-unknown-fg)]',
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
