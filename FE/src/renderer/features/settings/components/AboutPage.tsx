import { Mail, Globe, Github, MessageCircle } from 'lucide-react'

const LINKS = [
  {
    icon: Globe,
    label: 'Website',
    description: 'maek.ai',
    href: 'https://maek.ai',
  },
  {
    icon: Github,
    label: 'GitHub',
    description: 'Source code & issues',
    href: 'https://github.com/maek-ai/maek-note',
  },
  {
    icon: Mail,
    label: 'Contact',
    description: 'hello@maek.ai',
    href: 'mailto:hello@maek.ai',
  },
  {
    icon: MessageCircle,
    label: 'Feedback',
    description: 'Share your thoughts',
    href: 'mailto:feedback@maek.ai',
  },
]

export function AboutPage() {
  return (
    <div className="space-y-6">
      {/* App Info */}
      <section className="text-center py-4">
        <h3 className="text-lg font-semibold text-neutral-ink">Maek Note</h3>
        <p className="text-xs text-muted-text mt-1">Version 0.1.0</p>
        <p className="text-sm text-muted-text mt-2">AI-Native Context Engine</p>
      </section>

      {/* Links */}
      <section>
        <h3 className="text-xs text-muted-text uppercase tracking-wider mb-3">Links</h3>
        <div className="space-y-1">
          {LINKS.map(({ icon: Icon, label, description, href }) => (
            <a
              key={label}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-3 px-3 py-2.5 rounded-lg border border-black/5 bg-white/40 hover:bg-white/60 transition-colors group"
            >
              <Icon className="w-4 h-4 text-muted-text shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-sm text-neutral-ink group-hover:text-neutral-ink">{label}</p>
                <p className="text-xs text-muted-text">{description}</p>
              </div>
            </a>
          ))}
        </div>
      </section>

      {/* Legal */}
      <section>
        <p className="text-xs text-muted-text text-center">
          &copy; {new Date().getFullYear()} Maek. All rights reserved.
        </p>
      </section>
    </div>
  )
}
