import type { ComponentType } from 'react'
import { PointToLineDistance } from './PointToLineDistance'

export interface ArtifactEntry {
  id: string
  title: string
  category: string
  component: ComponentType
}

export const ARTIFACTS: ArtifactEntry[] = [
  {
    id: 'point-to-line-distance',
    title: 'Point-to-Line Distance',
    category: 'Linear Algebra',
    component: PointToLineDistance,
  },
]
