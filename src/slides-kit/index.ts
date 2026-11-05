// Entry of the slides editor kit (resources/agent-skills/maek-slides/kit).
// Built by scripts/build-slides-kit.mjs into one script that sets window.MaekSlides.

import './styles.css'
import { mount } from './app'
import { addSlide, deleteSlide, duplicateSlide, moveSlide, splitSlides } from './deck'
import { renderDeck } from './preview'
import { TEMPLATES } from './templates'

declare const __KIT_VERSION__: string

const MaekSlides = {
  version: __KIT_VERSION__,
  mount,
  templates: Object.keys(TEMPLATES),
  // For pages that build their own UI on the kit.
  deck: { addSlide, deleteSlide, duplicateSlide, moveSlide, splitSlides, renderDeck }
}

;(window as unknown as { MaekSlides: typeof MaekSlides }).MaekSlides = MaekSlides
