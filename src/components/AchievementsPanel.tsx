import { ACHIEVEMENTS } from "../game/achievements";
import { ACHIEVEMENT_ICONS } from "./achievementIcons";

export function AchievementsPanel({
  unlocked,
  onReset,
}: {
  unlocked: string[];
  onReset: () => void;
}) {
  const unlockedSet = new Set(unlocked);
  const unlockedCount = ACHIEVEMENTS.filter((a) =>
    unlockedSet.has(a.id),
  ).length;

  return (
    <main className="relative z-2 flex w-full max-w-3xl flex-1 flex-col items-center py-6">
      <div className="w-full">
        <div className="mb-5">
          <h2 className="text-2xl font-black text-[#303030]">Achievements</h2>
          <p className="text-sm font-bold text-[#303030]/60">
            {unlockedCount} / {ACHIEVEMENTS.length} unlocked
          </p>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          {ACHIEVEMENTS.map((def) => {
            const isUnlocked = unlockedSet.has(def.id);
            return (
              <div
                key={def.id}
                className={`flex items-center gap-3 rounded-xl px-3 py-2.5 ${
                  isUnlocked ? "bg-[#FFF8F0]" : "bg-[#F9EFE3] opacity-50"
                }`}
              >
                <span
                  className={`flex h-10 w-10 shrink-0 items-center justify-center ${
                    isUnlocked ? "bg-[#FBB04C]" : "bg-[#303030]/15"
                  } text-[#303030]`}
                >
                  {ACHIEVEMENT_ICONS[def.icon]}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-extrabold text-[#303030]">
                    {def.title}
                  </span>
                  <span className="block truncate text-xs font-semibold text-[#303030]/60">
                    {def.desc}
                  </span>
                </span>
                <span
                  className={`shrink-0 text-[10px] font-bold uppercase tracking-widest ${
                    isUnlocked ? "text-[#303030]" : "text-[#303030]/40"
                  }`}
                >
                  {isUnlocked ? "Unlocked" : "Locked"}
                </span>
              </div>
            );
          })}
        </div>

        <div className="mt-6 flex justify-center">
          <button
            type="button"
            onClick={() => {
              if (window.confirm("Reset all achievements?")) onReset();
            }}
            className="cursor-pointer rounded-xl bg-[#FF8B7B] px-6 py-2.5 text-sm font-extrabold text-[#303030] transition-transform duration-150 hover:scale-105"
          >
            Reset achievements
          </button>
        </div>
      </div>
    </main>
  );
}
