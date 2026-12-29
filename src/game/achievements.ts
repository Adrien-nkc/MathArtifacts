export interface AchievementCounts {
  moves: number;
  fusions: number;
  solves: number;
  bestCombo: number;
  swaps: number;
  customs: number;
  tutorials: number;
  negates: number;
  undos: number;
  levelBest: number;
}

export const initialAchievementCounts: AchievementCounts = {
  moves: 0,
  fusions: 0,
  solves: 0,
  bestCombo: 0,
  swaps: 0,
  customs: 0,
  tutorials: 0,
  negates: 0,
  undos: 0,
  levelBest: 0,
};

export type AchievementEvent =
  | "move"
  | "fusion"
  | "solve"
  | "swap"
  | "custom"
  | "tutorial"
  | "negate"
  | "undo"
  | "level";

export type AchievementIcon =
  | "move"
  | "fusion"
  | "fusion-10"
  | "combo-2"
  | "combo-5"
  | "solve"
  | "solve-5"
  | "swap"
  | "custom"
  | "tutorial"
  | "negate"
  | "undo";

export interface AchievementDef {
  id: string;
  title: string;
  desc: string;
  icon: AchievementIcon;
  check: (c: AchievementCounts) => boolean;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  {
    id: "first-move",
    title: "First Steps",
    desc: "Made your first move.",
    icon: "move",
    check: (c) => c.moves >= 1,
  },
  {
    id: "first-fusion",
    title: "First Fusion!",
    desc: "Combined two terms into one.",
    icon: "fusion",
    check: (c) => c.fusions >= 1,
  },
  {
    id: "fusion-10",
    title: "Fusion Machine",
    desc: "Pulled off 10 fusions.",
    icon: "fusion-10",
    check: (c) => c.fusions >= 10,
  },
  {
    id: "combo-2",
    title: "Double Trouble",
    desc: "Hit a x2 fusion combo.",
    icon: "combo-2",
    check: (c) => c.bestCombo >= 2,
  },
  {
    id: "combo-5",
    title: "On Fire",
    desc: "Hit a x5 fusion combo.",
    icon: "combo-5",
    check: (c) => c.bestCombo >= 5,
  },
  {
    id: "first-solve",
    title: "Solved!",
    desc: "Solved an equation.",
    icon: "solve",
    check: (c) => c.solves >= 1,
  },
  {
    id: "solve-5",
    title: "Mathlete",
    desc: "Solved 5 equations.",
    icon: "solve-5",
    check: (c) => c.solves >= 5,
  },
  {
    id: "first-swap",
    title: "Side Swap",
    desc: "Swapped the equation sides.",
    icon: "swap",
    check: (c) => c.swaps >= 1,
  },
  {
    id: "custom",
    title: "Mad Scientist",
    desc: "Wrote your own equation.",
    icon: "custom",
    check: (c) => c.customs >= 1,
  },
  {
    id: "tutorial",
    title: "Graduated",
    desc: "Finished the tutorial.",
    icon: "tutorial",
    check: (c) => c.tutorials >= 1,
  },
  {
    id: "moves-25",
    title: "Marathon",
    desc: "Made 25 moves.",
    icon: "move",
    check: (c) => c.moves >= 25,
  },
  {
    id: "moves-100",
    title: "Century Club",
    desc: "Made 100 moves.",
    icon: "move",
    check: (c) => c.moves >= 100,
  },
  {
    id: "fusions-25",
    title: "Fusion Overlord",
    desc: "Pulled off 25 fusions.",
    icon: "fusion-10",
    check: (c) => c.fusions >= 25,
  },
  {
    id: "combo-10",
    title: "Unstoppable",
    desc: "Hit a x10 fusion combo.",
    icon: "combo-5",
    check: (c) => c.bestCombo >= 10,
  },
  {
    id: "solves-10",
    title: "Grandmaster",
    desc: "Solved 10 equations.",
    icon: "solve-5",
    check: (c) => c.solves >= 10,
  },
  {
    id: "swaps-5",
    title: "Flip-Flop",
    desc: "Swapped the equation sides 5 times.",
    icon: "swap",
    check: (c) => c.swaps >= 5,
  },
  {
    id: "negate",
    title: "Sign Flip",
    desc: "Used the ×(−1) button.",
    icon: "negate",
    check: (c) => c.negates >= 1,
  },
  {
    id: "undo",
    title: "Rewind",
    desc: "Used Undo.",
    icon: "undo",
    check: (c) => c.undos >= 1,
  },
  {
    id: "level-1",
    title: "Level Clear",
    desc: "Cleared a level.",
    icon: "solve",
    check: (c) => c.levelBest >= 1,
  },
  {
    id: "level-5",
    title: "Completionist",
    desc: "Cleared level 5.",
    icon: "solve-5",
    check: (c) => c.levelBest >= 5,
  },
];

export interface AchievementState {
  unlocked: string[];
  counts: AchievementCounts;
}

const STORAGE_KEY = "mathartifacts-achievements-v1";
const TOAST_MS = 8000;

export function loadAchievementState(): AchievementState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { unlocked: [], counts: { ...initialAchievementCounts } };
    const parsed = JSON.parse(raw) as Partial<AchievementState>;
    return {
      unlocked: Array.isArray(parsed.unlocked) ? parsed.unlocked : [],
      counts: { ...initialAchievementCounts, ...parsed.counts },
    };
  } catch {
    return { unlocked: [], counts: { ...initialAchievementCounts } };
  }
}

export function saveAchievementState(s: AchievementState) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    // Storage unavailable (private mode etc.) — achievements stay in memory.
  }
}

export function newlyUnlockedAchievements(
  state: AchievementState,
  counts: AchievementCounts,
): AchievementDef[] {
  return ACHIEVEMENTS.filter(
    (d) => !state.unlocked.includes(d.id) && d.check(counts),
  );
}

export { TOAST_MS };
