// Starter decks, embedded from resources/agent-skills/maek-slides/templates/decks
// (the build loads .md files as text), for a page whose deck does not exist yet.

import blank from '../../resources/agent-skills/maek-slides/templates/decks/blank.md'
import pitch from '../../resources/agent-skills/maek-slides/templates/decks/pitch.md'
import projectUpdate from '../../resources/agent-skills/maek-slides/templates/decks/project-update.md'
import talk from '../../resources/agent-skills/maek-slides/templates/decks/talk.md'

export const TEMPLATES = {
  blank,
  talk,
  'project-update': projectUpdate,
  pitch
} as const

export type TemplateName = keyof typeof TEMPLATES
