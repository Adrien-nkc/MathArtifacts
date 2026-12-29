export interface LevelProgress {
  completed: number[]; // 1-based level numbers that were cleared
  highestUnlocked: number; // how many levels from the start are playable
}

const STORAGE_KEY = "mathartifacts-level-progress";

export function loadLevelProgress(): LevelProgress {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { completed: [], highestUnlocked: 1 };
    const p = JSON.parse(raw) as Partial<LevelProgress>;
    return {
      completed: Array.isArray(p.completed) ? p.completed : [],
      highestUnlocked:
        typeof p.highestUnlocked === "number" && p.highestUnlocked >= 1
          ? p.highestUnlocked
          : 1,
    };
  } catch {
    return { completed: [], highestUnlocked: 1 };
  }
}

export function saveLevelProgress(p: LevelProgress) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(p));
  } catch {
    // Storage unavailable — progress stays in memory.
  }
}

export function isLevelUnlocked(
  p: LevelProgress,
  levelNumber: number,
): boolean {
  return levelNumber <= p.highestUnlocked;
}

// Clearing level N marks it completed and unlocks level N+1 (capped at the last level).
export function recordLevelClear(
  p: LevelProgress,
  levelNumber: number,
  totalLevels: number,
): LevelProgress {
  return {
    completed: p.completed.includes(levelNumber)
      ? p.completed
      : [...p.completed, levelNumber],
    highestUnlocked: Math.min(
      Math.max(p.highestUnlocked, levelNumber + 1),
      totalLevels,
    ),
  };
}
