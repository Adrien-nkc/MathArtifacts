import { useCallback, useRef, useState } from "react";
import {
  initialAchievementCounts,
  loadAchievementState,
  newlyUnlockedAchievements,
  saveAchievementState,
  TOAST_MS,
  type AchievementCounts,
  type AchievementDef,
  type AchievementEvent,
  type AchievementState,
} from "./achievements";

export interface AchievementToast {
  key: number;
  def: AchievementDef;
}

const EVENT_FIELD: Record<AchievementEvent, keyof AchievementCounts | null> = {
  move: "moves",
  fusion: "fusions",
  solve: "solves",
  swap: "swaps",
  custom: "customs",
  tutorial: "tutorials",
  negate: "negates",
  undo: "undos",
  level: null,
};

export function useAchievements() {
  const stateRef = useRef<AchievementState | null>(null);
  if (stateRef.current === null) {
    stateRef.current = loadAchievementState();
  }
  const [toasts, setToasts] = useState<AchievementToast[]>([]);
  const [unlockedIds, setUnlockedIds] = useState<string[]>(
    () => loadAchievementState().unlocked,
  );
  const toastSeq = useRef(0);

  const record = useCallback((event: AchievementEvent, value?: number) => {
    const s = stateRef.current;
    if (!s) return;
    const counts = { ...s.counts };
    const field = EVENT_FIELD[event];
    if (field) counts[field] += 1;
    if (event === "fusion" && value !== undefined && value >= 2) {
      counts.bestCombo = Math.max(counts.bestCombo, value);
    }
    if (event === "level" && value !== undefined) {
      counts.levelBest = Math.max(counts.levelBest, value);
    }
    const fresh = newlyUnlockedAchievements(s, counts);
    s.counts = counts;
    if (fresh.length > 0) {
      s.unlocked = [...s.unlocked, ...fresh.map((d) => d.id)];
      setUnlockedIds(s.unlocked);
      const items = fresh.map((def) => ({
        key: ++toastSeq.current,
        def,
      }));
      setToasts((prev) => [...prev, ...items]);
      for (const item of items) {
        window.setTimeout(() => {
          setToasts((prev) => prev.filter((t) => t.key !== item.key));
        }, TOAST_MS);
      }
    }
    saveAchievementState(s);
  }, []);

  const reset = useCallback(() => {
    stateRef.current = {
      unlocked: [],
      counts: { ...initialAchievementCounts },
    };
    setUnlockedIds([]);
    setToasts([]);
    saveAchievementState(stateRef.current);
  }, []);

  return { record, unlocked: unlockedIds, reset, toasts };
}
