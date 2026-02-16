import type { PropsWithChildren, ReactNode } from 'react'

interface SectionCardProps extends PropsWithChildren {
  title: string
  description?: string
}

export function SectionCard({ title, description, children }: SectionCardProps): ReactNode {
  return (
    <section className="rounded-2xl border border-black/[0.06] bg-white p-6">
      <div className="mb-5">
        <h2 className="text-lg font-semibold text-neutral-ink">{title}</h2>
        {description && <p className="mt-1 text-sm text-muted-text">{description}</p>}
      </div>
      {children}
    </section>
  )
}
