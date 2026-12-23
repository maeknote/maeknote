// App settings and the onboarding flag.

export interface AppSettingsData {
  theme: 'light' | 'dark' | 'system'
  keyColor: 'red' | 'blue' | 'green' | 'purple' | 'orange' | 'pink'
  /** Missing in older settings; confirmation is enabled unless explicitly false. */
  confirmExternalLinks?: boolean
  editor: {
    fontFamily: string
    fontSize: number
    lineSpacing: number
  }
  layout: {
    isLeftCollapsed: boolean
    /** Sidebar width in px. Missing in settings saved before v1.2. */
    leftWidth?: number
    /** Unused since the right panel was removed; kept so older settings files still parse. */
    isRightCollapsed?: boolean
    /** Unused since the right panel was removed. */
    rightWidth?: number
  }
}

export type GetAppSettingsResult =
  | { success: true; settings: AppSettingsData }
  | { success: false; error: string }

export type SetAppSettingsResult = { success: true } | { success: false; error: string }

// Onboarding
export type GetOnboardingSeenResult =
  | { success: true; seen: boolean }
  | { success: false; error: string }

export type SetOnboardingSeenResult = { success: true } | { success: false; error: string }

/** The app's own license, or the licenses of the software it contains. */
export type LegalFile = 'license' | 'notices'
