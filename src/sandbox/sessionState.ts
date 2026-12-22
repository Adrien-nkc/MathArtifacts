import { INITIAL_CAMERA, type Camera } from './canvasMath.ts'

export interface SandboxCard {
  id: string
  latex: string
  x: number
  y: number
}

export interface SandboxSessionState {
  cards: SandboxCard[]
  camera: Camera
  nextId: number
  deleted: SandboxCard[]
}

const session: SandboxSessionState = {
  cards: [],
  camera: { ...INITIAL_CAMERA },
  nextId: 1,
  deleted: [],
}

export function getSandboxSession(): SandboxSessionState {
  return session
}

export function saveSandboxSession(
  cards: SandboxCard[],
  camera: Camera,
  nextId: number,
  deleted: SandboxCard[],
): void {
  session.cards = cards
  session.camera = camera
  session.nextId = nextId
  session.deleted = deleted
}
