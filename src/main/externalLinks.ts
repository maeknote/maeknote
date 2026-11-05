interface ExternalLinkDependencies {
  shouldConfirm: () => boolean
  disableConfirmation: () => void
  confirm: (url: string, ownerId?: number) => Promise<{ open: boolean; dontAskAgain: boolean }>
  open: (url: string) => Promise<void>
}

export function isExternalAppUrl(value: string): boolean {
  try {
    const protocol = new URL(value).protocol
    return ['http:', 'https:', 'mailto:', 'tel:'].includes(protocol)
  } catch {
    return false
  }
}

/** App-owned confirmation shared by links, scripts and navigation requests. */
export class ExternalLinks {
  private prompting = false

  constructor(private readonly dependencies: ExternalLinkDependencies) {}

  async open(url: string, ownerId?: number): Promise<boolean> {
    if (!isExternalAppUrl(url) || this.prompting) return false
    if (this.dependencies.shouldConfirm()) {
      this.prompting = true
      try {
        const choice = await this.dependencies.confirm(url, ownerId)
        if (!choice.open) return false
        if (choice.dontAskAgain) this.dependencies.disableConfirmation()
      } finally {
        this.prompting = false
      }
    }
    await this.dependencies.open(url)
    return true
  }
}
