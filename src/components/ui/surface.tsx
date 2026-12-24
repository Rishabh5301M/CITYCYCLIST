import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const surfaceVariants = cva('rounded-lg border text-card-foreground', {
  variants: {
    variant: {
      flat: 'border-border bg-surface shadow-none',
      inset: 'border-border bg-subtle shadow-none',
      float: 'border-cc-border-strong bg-surface shadow-float',
    },
    padding: {
      none: '',
      sm: 'p-3',
      md: 'p-4',
      lg: 'p-5',
    },
  },
  defaultVariants: {
    variant: 'flat',
    padding: 'md',
  },
});

export interface SurfaceProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof surfaceVariants> {}

const Surface = React.forwardRef<HTMLDivElement, SurfaceProps>(
  ({ className, variant, padding, ...props }, ref) => (
    <div ref={ref} className={cn(surfaceVariants({ variant, padding }), className)} {...props} />
  ),
);
Surface.displayName = 'Surface';

export { Surface, surfaceVariants };
