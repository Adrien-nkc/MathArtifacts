import type { ReactNode } from "react";
import type { AchievementIcon as IconName } from "../game/achievements";

const svgProps = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2.25,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

export const ACHIEVEMENT_ICONS: Record<IconName, ReactNode> = {
  move: (
    <svg aria-hidden="true" width="20" height="20" {...svgProps}>
      <path d="M5 12h14" />
      <path d="m13 6 6 6-6 6" />
    </svg>
  ),
  fusion: (
    <svg aria-hidden="true" width="20" height="20" {...svgProps}>
      <path d="M13 2 4.5 13.5H11L9.5 22 19 10h-6.5L13 2z" />
    </svg>
  ),
  "fusion-10": (
    <svg aria-hidden="true" width="20" height="20" {...svgProps}>
      <path d="m12 3 9 5-9 5-9-5 9-5z" />
      <path d="m3 12 9 5 9-5" />
      <path d="m3 17 9 5 9-5" />
    </svg>
  ),
  "combo-2": (
    <svg aria-hidden="true" width="20" height="20" {...svgProps}>
      <path d="m7 6 4.5 6L7 18" />
      <path d="m13.5 6 4.5 6-4.5 6" />
    </svg>
  ),
  "combo-5": (
    <svg aria-hidden="true" width="20" height="20" {...svgProps}>
      <path d="M4 20v-6" />
      <path d="M9.5 20V8" />
      <path d="M15 20v-10" />
      <path d="M20 20V4" />
    </svg>
  ),
  solve: (
    <svg aria-hidden="true" width="20" height="20" {...svgProps}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  ),
  "solve-5": (
    <svg aria-hidden="true" width="20" height="20" {...svgProps}>
      <path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.9L12 3.5z" />
    </svg>
  ),
  swap: (
    <svg aria-hidden="true" width="20" height="20" {...svgProps}>
      <path d="M8 3 4 7l4 4" />
      <path d="M4 7h16" />
      <path d="m16 21 4-4-4-4" />
      <path d="M20 17H4" />
    </svg>
  ),
  custom: (
    <svg aria-hidden="true" width="20" height="20" {...svgProps}>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
    </svg>
  ),
  tutorial: (
    <svg aria-hidden="true" width="20" height="20" {...svgProps}>
      <path d="m2.5 9 9.5-4.5L21.5 9 12 13.5 2.5 9z" />
      <path d="M6.5 11.5V16c0 1.3 2.5 2.8 5.5 2.8s5.5-1.5 5.5-2.8v-4.5" />
      <path d="M21.5 9v5" />
    </svg>
  ),
  negate: (
    <svg aria-hidden="true" width="20" height="20" {...svgProps}>
      <path d="M12 4v16" />
      <path d="M5 12h14" />
    </svg>
  ),
  undo: (
    <svg aria-hidden="true" width="20" height="20" {...svgProps}>
      <path d="M8 5 4 9l4 4" />
      <path d="M4 9h9a6 6 0 1 1 0 12h-3" />
    </svg>
  ),
};
