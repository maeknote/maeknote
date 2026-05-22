import { useId } from 'react'

interface ProviderIconProps {
  providerId: string
  size?: number
  className?: string
}

function ClaudeIcon({ size, className }: { size: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      {[0, 36, 72, 108, 144, 180, 216, 252, 288, 324].map((angle) => (
        <rect
          key={angle}
          x="10.75"
          y="2"
          width="2.5"
          height="9"
          rx="1.25"
          transform={`rotate(${angle} 12 12)`}
          fill="#D97757"
        />
      ))}
    </svg>
  )
}

function OpenAIIcon({ size, className }: { size: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      <path d="M22.282 9.821a5.985 5.985 0 0 0-.516-4.91 6.046 6.046 0 0 0-6.51-2.9A6.065 6.065 0 0 0 4.981 4.18a5.998 5.998 0 0 0-3.998 2.9 6.047 6.047 0 0 0 .743 7.097 5.98 5.98 0 0 0 .51 4.911 6.051 6.051 0 0 0 6.515 2.9A5.985 5.985 0 0 0 13.26 24a6.056 6.056 0 0 0 5.772-4.206 5.99 5.99 0 0 0 3.997-2.9 6.056 6.056 0 0 0-.747-7.073zM13.26 22.43a4.476 4.476 0 0 1-2.876-1.04l.141-.081 4.779-2.758a.795.795 0 0 0 .392-.681v-6.737l2.02 1.168a.071.071 0 0 1 .038.052v5.583a4.504 4.504 0 0 1-4.494 4.494zM3.6 18.304a4.47 4.47 0 0 1-.535-3.014l.142.085 4.783 2.759a.771.771 0 0 0 .78 0l5.843-3.369v2.332a.08.08 0 0 1-.033.062L9.74 19.95a4.5 4.5 0 0 1-6.14-1.646zM2.34 7.896a4.485 4.485 0 0 1 2.366-1.973V11.6a.766.766 0 0 0 .388.676l5.815 3.355-2.02 1.168a.076.076 0 0 1-.071 0l-4.83-2.786A4.504 4.504 0 0 1 2.34 7.872zm16.597 3.855l-5.833-3.387L15.119 7.2a.076.076 0 0 1 .071 0l4.83 2.791a4.494 4.494 0 0 1-.676 8.105v-5.678a.79.79 0 0 0-.407-.667zm2.01-3.023l-.141-.085-4.774-2.782a.776.776 0 0 0-.785 0L9.409 9.23V6.897a.066.066 0 0 1 .028-.061l4.83-2.787a4.5 4.5 0 0 1 6.68 4.66zm-12.64 4.135l-2.02-1.164a.08.08 0 0 1-.038-.057V6.075a4.5 4.5 0 0 1 7.375-3.453l-.142.08L8.704 5.46a.795.795 0 0 0-.393.681zm1.097-2.365l2.602-1.5 2.607 1.5v2.999l-2.597 1.5-2.607-1.5z" />
    </svg>
  )
}

function GeminiIcon({ size, className }: { size: number; className?: string }) {
  const id = useId()
  return (
    <svg
      width={size}
      height={size}
      viewBox="2 2 20 20"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id={`${id}-tr`}
          x1="12"
          y1="1"
          x2="23"
          y2="12"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#EA4335" />
          <stop offset="1" stopColor="#4285F4" />
        </linearGradient>
        <linearGradient
          id={`${id}-br`}
          x1="23"
          y1="12"
          x2="12"
          y2="23"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#4285F4" />
          <stop offset="1" stopColor="#34A853" />
        </linearGradient>
        <linearGradient
          id={`${id}-bl`}
          x1="12"
          y1="23"
          x2="1"
          y2="12"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#34A853" />
          <stop offset="1" stopColor="#FBBC04" />
        </linearGradient>
        <linearGradient
          id={`${id}-tl`}
          x1="1"
          y1="12"
          x2="12"
          y2="1"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#FBBC04" />
          <stop offset="1" stopColor="#EA4335" />
        </linearGradient>
      </defs>
      <path d="M12 1 Q12 12 23 12 L12 12Z" fill={`url(#${id}-tr)`} />
      <path d="M23 12 Q12 12 12 23 L12 12Z" fill={`url(#${id}-br)`} />
      <path d="M12 23 Q12 12 1 12 L12 12Z" fill={`url(#${id}-bl)`} />
      <path d="M1 12 Q12 12 12 1 L12 12Z" fill={`url(#${id}-tl)`} />
    </svg>
  )
}

function FallbackIcon({
  providerId,
  size,
  className
}: {
  providerId: string
  size: number
  className?: string
}) {
  const letter = providerId.charAt(0).toUpperCase()
  return (
    <span
      className={`inline-flex items-center justify-center rounded-full bg-current/10 text-[10px] font-medium ${className ?? ''}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {letter}
    </span>
  )
}

const PROVIDER_ICONS: Record<string, typeof ClaudeIcon> = {
  anthropic: ClaudeIcon,
  openai: OpenAIIcon,
  google: GeminiIcon
}

export function ProviderIcon({ providerId, size = 14, className }: ProviderIconProps) {
  const Icon = PROVIDER_ICONS[providerId]
  if (Icon)
    return (
      <span className="text-neutral-ink" style={{ lineHeight: 0 }}>
        <Icon size={size} className={className} />
      </span>
    )
  return <FallbackIcon providerId={providerId} size={size} className={className} />
}
