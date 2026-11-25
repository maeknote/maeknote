import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@renderer/lib/utils'

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'bg-maek-red text-white hover:bg-maek-red/90 focus-visible:bg-maek-red/80',
        destructive:
          'bg-[var(--color-destructive)] text-white hover:opacity-90 focus-visible:opacity-80',
        outline:
          'border border-input-border bg-input-bg text-neutral-ink hover:bg-surface-overlay focus-bg',
        secondary:
          'bg-surface-overlay text-neutral-ink hover:bg-surface-overlay-strong focus-visible:bg-surface-overlay-strong',
        ghost: 'text-muted-text hover:bg-surface-overlay hover:text-neutral-ink focus-bg',
        link: 'text-maek-red underline-offset-4 hover:underline focus-bg'
      },
      size: {
        default: 'h-10 px-4 py-2',
        sm: 'h-9 rounded-md px-3',
        compact: 'h-7 px-2 text-xs',
        lg: 'h-11 rounded-md px-8',
        icon: 'h-10 w-10'
      }
    },
    defaultVariants: {
      variant: 'default',
      size: 'default'
    }
  }
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, type, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button'
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        type={type ?? (asChild ? undefined : 'button')}
        {...props}
      />
    )
  }
)
Button.displayName = 'Button'

export { Button, buttonVariants }
