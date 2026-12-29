import { useEffect } from "react";
import type { AchievementToast } from "../game/useAchievements";
import { ACHIEVEMENT_ICONS } from "./achievementIcons";

function AchievementCard({
  toast,
  muted,
}: {
  toast: AchievementToast;
  muted: boolean;
}) {
  useEffect(() => {
    if (muted) return;
    try {
      const audio = new Audio("/achievement.mp3");
      const p = audio.play();
      if (p && typeof p.catch === "function") p.catch(() => {});
    } catch {
      // Ignore playback failures.
    }
  }, [muted]);

  return (
    <div className="achievement-toast pointer-events-none flex w-72 items-center gap-3 bg-[#303030] px-4 py-3">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center bg-[#FBB04C] text-[#303030]">
        {ACHIEVEMENT_ICONS[toast.def.icon]}
      </span>
      <span className="min-w-0">
        <span className="block text-[10px] font-bold uppercase tracking-widest text-[#FBB04C]">
          Achievement unlocked
        </span>
        <span className="block truncate text-sm font-extrabold text-[#F9EFE3]">
          {toast.def.title}
        </span>
        <span className="block truncate text-xs font-semibold text-[#F9EFE3]/70">
          {toast.def.desc}
        </span>
      </span>
    </div>
  );
}

export function AchievementToasts({
  toasts,
  muted,
}: {
  toasts: AchievementToast[];
  muted: boolean;
}) {
  if (toasts.length === 0) return null;
  return (
    <div className="pointer-events-none fixed right-0 top-24 z-300 flex flex-col items-stretch gap-2">
      {toasts.map((t) => (
        <AchievementCard key={t.key} toast={t} muted={muted} />
      ))}
    </div>
  );
}
