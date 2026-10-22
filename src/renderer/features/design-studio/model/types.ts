import type { ComponentType } from 'react'
import type { Point } from './canvas'

export interface PreviewItem {
  id: string
  name: string
  component: ComponentType
  width: number
  height?: number
  position?: Point
}
