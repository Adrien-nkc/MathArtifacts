export interface GameStats {
  moves: number
  streak: number
  bestCombo: number
}

export const initialGameStats: GameStats = {
  moves: 0,
  streak: 0,
  bestCombo: 0,
}

// Multiplier the next fusion will get: first in a streak is x1 (no badge),
// each consecutive fusion raises it with no limit.
export function nextFusionMultiplier(s: GameStats): number {
  return s.streak + 1
}

// A legal move (drag, expand, factorise). Blocked moves and swaps never call this.
export function statsAfterMove(s: GameStats): GameStats {
  return { ...s, moves: s.moves + 1 }
}

// A fusion completed. The multiplier is streak + 1; x2 and above update bestCombo.
export function statsAfterFusion(s: GameStats): GameStats {
  const mult = s.streak + 1
  return {
    moves: s.moves,
    streak: s.streak + 1,
    bestCombo: mult >= 2 ? Math.max(s.bestCombo, mult) : s.bestCombo,
  }
}

// A move that produced no fusion ends the streak but keeps moves and bestCombo.
export function statsAfterMoveWithoutFusion(s: GameStats): GameStats {
  return s.streak === 0 ? s : { ...s, streak: 0 }
}

// Undo restores a snapshot's moves and bestCombo, but always ends the streak.
export function statsAfterUndo(snapshot: GameStats): GameStats {
  return { ...snapshot, streak: 0 }
}

export function statsReset(): GameStats {
  return { ...initialGameStats }
}
