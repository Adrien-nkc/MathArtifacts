import type { SandboxCard } from './sessionState.ts'
import type { VarDefinition } from './variables.ts'

export const DEFAULT_DUPLICATE_OFFSET = { x: 28, y: 28 }

export type UndoEntry =
  | { kind: 'delete'; card: SandboxCard }
  | { kind: 'duplicate'; cardId: string }
  | { kind: 'substitute'; cardId: string; prevLatex: string }
  | { kind: 'edit'; cardId: string; prevLatex: string; prevDef?: VarDefinition }

/** Duplicates a card with a fresh id and slight world-space offset. */
export function duplicateCard(
  card: SandboxCard,
  newId: string,
  offset: { x: number; y: number } = DEFAULT_DUPLICATE_OFFSET,
): SandboxCard {
  return {
    ...card,
    id: newId,
    def: card.def ? { ...card.def } : undefined,
    x: card.x + offset.x,
    y: card.y + offset.y,
  }
}

/** Pastes a copy of `clipboard` at a staggered offset from the copied card. */
export function pasteCard(
  clipboard: SandboxCard,
  newId: string,
  pasteCount: number,
  step: { x: number; y: number } = DEFAULT_DUPLICATE_OFFSET,
): SandboxCard {
  const mult = Math.max(1, pasteCount)
  return duplicateCard(clipboard, newId, {
    x: step.x * mult,
    y: step.y * mult,
  })
}

/**
 * Adds a definition or replaces the existing definition with the same canonical
 * key for future use without touching existing cards.
 */
export function upsertDefinition(
  defs: VarDefinition[],
  nextDef: VarDefinition,
): VarDefinition[] {
  const idx = defs.findIndex((d) => d.key === nextDef.key)
  if (idx === -1) return [...defs, nextDef]
  const copy = [...defs]
  copy[idx] = nextDef
  return copy
}

export function pushUndo(stack: UndoEntry[], entry: UndoEntry): UndoEntry[] {
  return [...stack, entry]
}

export function applyUndo(
  cards: SandboxCard[],
  stack: UndoEntry[],
): { cards: SandboxCard[]; stack: UndoEntry[]; selectId: string | null; changed: boolean } {
  if (stack.length === 0) {
    return { cards, stack, selectId: null, changed: false }
  }
  const entry = stack[stack.length - 1]
  const nextStack = stack.slice(0, -1)

  if (entry.kind === 'delete') {
    return {
      cards: [...cards, entry.card],
      stack: nextStack,
      selectId: entry.card.id,
      changed: true,
    }
  }

  if (entry.kind === 'duplicate') {
    return {
      cards: cards.filter((c) => c.id !== entry.cardId),
      stack: nextStack,
      selectId: null,
      changed: true,
    }
  }

  if (entry.kind === 'edit') {
    return {
      cards: cards.map((c) =>
        c.id === entry.cardId
          ? {
              ...c,
              latex: entry.prevLatex,
              def: entry.prevDef ? { ...entry.prevDef } : undefined,
            }
          : c,
      ),
      stack: nextStack,
      selectId: entry.cardId,
      changed: true,
    }
  }

  // kind === 'substitute'
  return {
    cards: cards.map((c) =>
      c.id === entry.cardId ? { ...c, latex: entry.prevLatex } : c,
    ),
    stack: nextStack,
    selectId: entry.cardId,
    changed: true,
  }
}
