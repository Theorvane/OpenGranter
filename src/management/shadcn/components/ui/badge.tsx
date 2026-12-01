import { cva, type VariantProps } from 'class-variance-authority';
import type * as React from 'react';
import { cn } from '../../lib/utils.ts';

const badgeVariants = cva(
  'inline-flex items-center justify-center rounded-full border px-2.5 py-0.5 text-xs font-medium w-fit whitespace-nowrap shrink-0 gap-1',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-primary text-primary-foreground',
        secondary: 'border-border bg-secondary text-secondary-foreground',
        destructive: 'border-red-200 bg-red-50 text-red-900',
        outline: 'border-border bg-card text-foreground',
        warning: 'border-amber-300 bg-amber-50 text-amber-950',
        success: 'border-emerald-200 bg-emerald-50 text-emerald-900',
        direct: 'border-sky-200 bg-sky-50 text-sky-950',
        router: 'border-violet-200 bg-violet-50 text-violet-950',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export type BadgeProps = React.ComponentProps<'span'> & VariantProps<typeof badgeVariants>;

export function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}
