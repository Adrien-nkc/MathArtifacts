import { ACHIEVEMENT_ICONS } from "./achievementIcons";
import {
  isLevelUnlocked,
  type LevelProgress,
} from "../game/levelProgress";

function LockIcon() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.25"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

export function LevelSelect({
  levels,
  progress,
  currentIdx,
  onSelect,
}: {
  levels: { id: number; title: string }[];
  progress: LevelProgress;
  currentIdx: number;
  onSelect: (idx: number) => void;
}) {
  return (
    <main className="relative z-2 flex w-full max-w-4xl flex-1 flex-col items-center py-6">
      <div className="w-full">
        <div className="mb-5">
          <h2 className="text-2xl font-black text-[#303030]">Levels</h2>
          <p className="text-sm font-bold text-[#303030]/60">
            {progress.completed.length} / {levels.length} completed
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {levels.map((lvl, idx) => {
            const levelNumber = idx + 1;
            const unlocked = isLevelUnlocked(progress, levelNumber);
            const completed = progress.completed.includes(levelNumber);
            const isCurrent = idx === currentIdx;
            return (
              <button
                key={lvl.id}
                type="button"
                disabled={!unlocked}
                onClick={() => onSelect(idx)}
                className={`flex items-center gap-3 rounded-xl border-2 px-4 py-3 text-left transition ${
                  unlocked
                    ? "cursor-pointer border-[#303030]/10 bg-[#FFF8F0] hover:ring-4 hover:ring-[#303030]/20"
                    : "cursor-not-allowed border-transparent bg-[#F9EFE3] opacity-50"
                } ${isCurrent ? "border-[#303030]" : ""}`}
              >
                <span
                  className={`flex h-11 w-11 shrink-0 items-center justify-center text-lg font-black ${
                    unlocked ? "bg-[#FBB04C] text-[#303030]" : "bg-[#303030]/10 text-[#303030]/50"
                  }`}
                >
                  {lvl.id}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-extrabold text-[#303030]">
                    {lvl.title}
                  </span>
                  <span className="block text-[10px] font-bold uppercase tracking-widest text-[#303030]/50">
                    {isCurrent
                      ? "Current"
                      : completed
                        ? "Completed"
                        : unlocked
                          ? "Unlocked"
                          : "Locked"}
                  </span>
                </span>
                <span className="shrink-0 text-[#303030]">
                  {!unlocked ? (
                    <LockIcon />
                  ) : completed ? (
                    ACHIEVEMENT_ICONS.solve
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </main>
  );
}
