import { INITIAL_CAMERA, type Camera } from './canvasMath.ts'
import type { UndoEntry } from './cardOps.ts'
import type { VarDefinition } from './variables.ts'

export interface SandboxCard {
  id: string
  latex: string
  /** Set when this card is a `let` definition (rendered as `name := body`). */
  def?: VarDefinition
  x: number
  y: number
}

export interface SandboxSessionState {
  cards: SandboxCard[]
  camera: Camera
  nextId: number
  definitions: VarDefinition[]
  undoStack: UndoEntry[]
  clipboard: SandboxCard | null
}

const session: SandboxSessionState = {
  cards: [],
  camera: { ...INITIAL_CAMERA },
  nextId: 1,
  definitions: [],
  undoStack: [],
  clipboard: null,
}

export function getSandboxSession(): SandboxSessionState {
  return session
}

export function saveSandboxSession(
  cards: SandboxCard[],
  camera: Camera,
  nextId: number,
  definitions: VarDefinition[],
  undoStack: UndoEntry[],
  clipboard: SandboxCard | null,
): void {
  session.cards = cards
  session.camera = camera
  session.nextId = nextId
  session.definitions = definitions
  session.undoStack = undoStack
  session.clipboard = clipboard
}
