import { cva, type VariantProps } from 'class-variance-authority';
import type * as React from 'react';
import { cn } from '../../lib/utils.ts';

export function Label({ className, ...props }: React.ComponentProps<'label'>) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: Label forwards htmlFor or wraps control via caller props
    <label
      data-slot="label"
      className={cn(
        'flex flex-col gap-1.5 text-xs font-semibold text-foreground leading-none select-none',
        className,
      )}
      {...props}
    />
  );
}

const alertVariants = cva(
  'relative w-full rounded-lg border border-l-4 px-4 py-3 text-sm flex items-start gap-3',
  {
    variants: {
      variant: {
        default: 'bg-muted/60 text-foreground border-border border-l-zinc-500',
        info: 'bg-blue-50 text-blue-950 border-blue-200 border-l-blue-700',
        warning: 'bg-amber-50 text-amber-950 border-amber-300 border-l-amber-600',
        destructive: 'bg-red-50 text-red-950 border-red-200 border-l-red-700',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export type AlertProps = React.ComponentProps<'div'> & VariantProps<typeof alertVariants>;

export function Alert({ className, variant, ...props }: AlertProps) {
  return (
    <div
      role="status"
      data-slot="alert"
      className={cn(alertVariants({ variant }), className)}
      {...props}
    />
  );
}

export function AlertTitle({ className, ...props }: React.ComponentProps<'p'>) {
  return (
    <p data-slot="alert-title" className={cn('font-semibold leading-snug', className)} {...props} />
  );
}

export function AlertDescription({ className, ...props }: React.ComponentProps<'p'>) {
  return (
    <p
      data-slot="alert-description"
      className={cn('text-sm leading-relaxed opacity-90', className)}
      {...props}
    />
  );
}

export function Separator({ className, ...props }: React.ComponentProps<'hr'>) {
  return (
    <hr
      data-slot="separator"
      className={cn('shrink-0 border-0 border-t border-border w-full', className)}
      {...props}
    />
  );
}
