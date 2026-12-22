import "mathlive";
import { MathfieldElement } from "mathlive";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { MathTex } from "../components/MathTex";
import {
  ChatCustomLayout,
  type ChatMessageData,
} from "../components/ChatCustomLayout";
import { PixelCat } from "../components/PixelCat";
import { Sandbox } from "../sandbox/Sandbox";
import { createPortal } from "react-dom";
import {
  cloneDragTile,
  computeEquationScale,
  hideDragSource,
  shouldShowLeadingSign,
  termTileClass,
} from "./dragVisuals";
import {
  applyFusion,
  bracketFactor,
  canSplitDenominator,
  canSplitFraction,
  checkSolvedSide,
  cloneState,
  collapseSplitConstFractions,
  distributeDivisor,
  expandBracket,
  findFusionCandidate,
  guardSolutionPreserved,
  isNegOneF,
  isOneF,
  isSplitFractionTile,
  LEVELS,
  locateTerm,
  manualFusionCheck,
  moveBracketOnlyAcrossEquals,
  moveDivisorAcrossEquals,
  moveMultiplierAcrossEquals,
  moveTermAcrossEquals,
  negateEquationSides,
  parseLatexEquation,
  splitFraction,
  swapEquationSides,
  tapToFactoriseOrCombine,
  type EquationState,
  type Frac,
  type FusionCandidate,
  type MoveOutcome,
  type Side,
  type SideName,
  type Term,
  type TermLocation,
} from "./equationEngine";
import {
  initialGameStats,
  nextFusionMultiplier,
  statsAfterFusion,
  statsAfterMove,
  statsAfterMoveWithoutFusion,
  statsAfterUndo,
  statsReset,
  type GameStats,
} from "./gameStats";

type DragKind =
  | "term"
  | "multiplier"
  | "divisor"
  | "bracket-only"
  | "numterm"
  | "inner";

interface DragPayload {
  kind: DragKind;
  fromSide: SideName;
  termId?: string;
  bracketId?: string;
  fractionId?: string;
  factorId?: string;
  isGroup?: boolean;
  tex: string;
  tileColor: string;
}

interface FusionHover {
  targetId: string;
  candidate: FusionCandidate | null;
  reason: string | null;
}

interface ActiveDrag {
  payload: DragPayload;
  ghostHtml: string;
  ghostScale: number;
  sourceEl: HTMLElement;
  restoreSource?: () => void;
  startX: number;
  startY: number;
  x: number;
  y: number;
  isDragging: boolean;
  equalsX: number | null;
  bracketRect: DOMRect | null;
  fusionHover: FusionHover | null;
}

function collectTermIds(terms: Term[], out: Set<string>) {
  for (const t of terms) {
    out.add(t.id);
    if (t.kind === "bracket") collectTermIds(t.inner, out);
    if (t.kind === "fraction") {
      collectTermIds(t.num, out);
      collectTermIds(t.den, out);
    }
  }
}

function collectEquationIds(eq: EquationState): Set<string> {
  const ids = new Set<string>();
  collectTermIds(eq.left.terms, ids);
  collectTermIds(eq.right.terms, ids);
  return ids;
}

function pointInRect(x: number, y: number, r: DOMRect | null): boolean {
  if (!r) return false;
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

/** Where the dragged piece lives for fusion purposes, or null if it can't fuse. */
function payloadTermRef(
  eq: EquationState,
  payload: DragPayload,
): TermLocation | null {
  if (payload.kind === "term" && payload.termId) {
    const loc = locateTerm(eq, payload.termId);
    return loc && loc.role === "top" ? loc : null;
  }
  if (payload.kind === "multiplier" && payload.factorId) {
    return {
      side: payload.fromSide,
      role: "factor",
      termId: payload.factorId,
      bracketId: payload.bracketId,
    };
  }
  if (
    payload.kind === "multiplier" &&
    payload.termId &&
    !payload.factorId &&
    !payload.bracketId
  ) {
    // Coefficient pill of a lone x term: draggable onto its x to fuse into a fraction.
    return { side: payload.fromSide, role: "coeff", termId: payload.termId };
  }
  if (payload.kind === "divisor" && payload.fractionId) {
    const fr = eq[payload.fromSide].terms.find(
      (t) => t.id === payload.fractionId && t.kind === "fraction",
    );
    if (fr && fr.kind === "fraction" && fr.den.length === 1) {
      return {
        side: payload.fromSide,
        role: "den",
        termId: fr.den[0].id,
        fractionId: fr.id,
      };
    }
    return null;
  }
  if (payload.kind === "numterm" && payload.termId && payload.fractionId) {
    const loc = locateTerm(eq, payload.termId);
    return loc && loc.fractionId === payload.fractionId ? loc : null;
  }
  if (payload.kind === "bracket-only" && payload.termId) {
    const loc = locateTerm(eq, payload.termId);
    return loc;
  }
  if (payload.kind === "inner" && payload.termId && payload.bracketId) {
    const loc = locateTerm(eq, payload.termId);
    return loc && loc.role === "inner" && loc.bracketId === payload.bracketId
      ? loc
      : null;
  }
  return null;
}

/** True when termId is a lone x term with a non-integer coefficient (has a coeff pill). */
function isLoneFractionalX(
  eq: EquationState,
  side: SideName,
  termId: string,
): boolean {
  const terms = eq[side].terms;
  return (
    terms.length === 1 &&
    terms[0].id === termId &&
    terms[0].kind === "x" &&
    terms[0].coeff.d !== 1
  );
}

/** Hit-tests the element under the pointer and validates it as a fusion partner. */
function computeFusionHover(
  eq: EquationState,
  payload: DragPayload,
  x: number,
  y: number,
): FusionHover | null {
  const dragged = payloadTermRef(eq, payload);
  if (!dragged) return null;
  const el = document.elementFromPoint(x, y);
  const targetId = el?.closest("[data-fid]")?.getAttribute("data-fid");
  if (!targetId) return null;
  if (targetId === dragged.termId && dragged.role !== "coeff") {
    // A lone fractional-coeff x dropped on its own tile group (its coeff
    // pill) is the reverse coeffx fusion; anything else self-dropping is not.
    if (
      !(
        dragged.role === "top" &&
        isLoneFractionalX(eq, dragged.side, dragged.termId)
      )
    ) {
      return null;
    }
  }
  const targetRaw = locateTerm(eq, targetId);
  if (!targetRaw) return null;
  // When dragging a bracket factor onto another bracket factor inside the same
  // fraction, dropping anywhere on the matching factor's inner terms should
  // still target that enclosing bracket factor so cancel feels effortless.
  let resolvedTargetId = targetId;
  let target = targetRaw;
  if (
    payload.kind === "bracket-only" &&
    dragged.fractionId &&
    targetRaw.fractionId === dragged.fractionId &&
    targetRaw.role === "inner" &&
    targetRaw.bracketId
  ) {
    const enclosing = locateTerm(eq, targetRaw.bracketId);
    if (enclosing) {
      target = enclosing;
      resolvedTargetId = enclosing.termId;
    }
  }
  const check = manualFusionCheck(eq, dragged, target);
  return {
    targetId: resolvedTargetId,
    candidate: check.ok ? check.candidate : null,
    reason: check.ok ? null : check.reason,
  };
}

function computeDropOutcome(
  eq: EquationState,
  drag: ActiveDrag,
): MoveOutcome | null {
  const { payload, x, y, equalsX, bracketRect } = drag;

  // 1. Check if dropped onto its own fixed bracket rect (to expand)
  if (
    payload.kind === "multiplier" &&
    payload.bracketId &&
    pointInRect(x, y, bracketRect)
  ) {
    return guardSolutionPreserved(
      eq,
      expandBracket(eq, payload.fromSide, payload.bracketId),
    );
  }

  // 2. Check if crossed the fixed equalsX coordinate
  if (equalsX === null) return null;
  const droppedSide: SideName = x < equalsX ? "left" : "right";

  if (droppedSide === payload.fromSide) {
    return null;
  }

  let raw: MoveOutcome | null = null;
  if (
    (payload.kind === "term" ||
      payload.kind === "numterm" ||
      payload.kind === "inner") &&
    payload.termId
  ) {
    raw = moveTermAcrossEquals(eq, payload.fromSide, payload.termId);
  } else if (payload.kind === "multiplier" && payload.termId) {
    raw = moveMultiplierAcrossEquals(eq, payload.fromSide, payload.termId);
  } else if (payload.kind === "bracket-only" && payload.bracketId) {
    raw = moveBracketOnlyAcrossEquals(eq, payload.fromSide, payload.bracketId);
  } else if (payload.kind === "divisor" && payload.fractionId) {
    raw = moveDivisorAcrossEquals(eq, payload.fromSide, payload.fractionId);
  }

  return raw ? guardSolutionPreserved(eq, raw) : null;
}

const BURST_PARTICLES = [
  { px: "-22px", py: "-18px", color: "#7482C4" },
  { px: "24px", py: "-16px", color: "#F9EFE3" },
  { px: "-20px", py: "20px", color: "#F9EFE3" },
  { px: "22px", py: "18px", color: "#7482C4" },
];

function FusionBurst() {
  return (
    <span className="pointer-events-none absolute left-1/2 top-1/2 z-20">
      <span className="anim-fuse-ring absolute h-12 w-12 rounded-full border-2 border-[#7482C4]" />
      {BURST_PARTICLES.map((p, idx) => (
        <span
          key={idx}
          style={
            {
              "--px": p.px,
              "--py": p.py,
              backgroundColor: p.color,
            } as React.CSSProperties
          }
          className="anim-fuse-particle absolute h-2 w-2 rounded-full"
        />
      ))}
    </span>
  );
}

function playSound(src: string, fallbackSrc?: string, volume = 1) {
  try {
    const audio = new Audio(src);
    audio.volume = volume;
    if (fallbackSrc) {
      audio.addEventListener(
        "error",
        () => playSound(fallbackSrc, undefined, volume),
        {
          once: true,
        },
      );
    }
    const p = audio.play();
    if (p && typeof p.catch === "function") {
      p.catch(() => {});
    }
  } catch {
    // Ignore if sound file is missing or playback is blocked
  }
}

export function fracToTex(f: Frac, showSign: boolean): string {
  const prefix = f.n < 0 ? "-" : showSign ? "+" : "";
  const absN = Math.abs(f.n);
  if (f.d === 1) return `${prefix}${absN}`;
  return `${prefix}\\dfrac{${absN}}{${f.d}}`;
}

export function xToTex(coeff: Frac, showSign: boolean): string {
  const prefix = coeff.n < 0 ? "-" : showSign ? "+" : "";
  if (isOneF(coeff) || isNegOneF(coeff)) {
    return `${prefix}x`;
  }
  return `${fracToTex(coeff, showSign)}x`;
}

interface MathLiveInputProps {
  value: string;
  onChange: (latex: string) => void;
  onSubmit: () => void;
  compact?: boolean;
  clearKey?: number;
}

export function MathLiveInput({
  value,
  onChange,
  onSubmit,
  compact = false,
  clearKey,
}: MathLiveInputProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const mfRef = useRef<MathfieldElement | null>(null);
  const onChangeRef = useRef(onChange);
  const onSubmitRef = useRef(onSubmit);
  const initialValueRef = useRef(value);
  const compactRef = useRef(compact);

  useEffect(() => {
    onChangeRef.current = onChange;
    onSubmitRef.current = onSubmit;
  }, [onChange, onSubmit]);

  useEffect(() => {
    if (clearKey === undefined) return;
    if (mfRef.current && mfRef.current.value !== "") {
      mfRef.current.value = "";
    }
  }, [clearKey]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const mf = new MathfieldElement();
    mfRef.current = mf;
    mf.value = initialValueRef.current;
    mf.smartFence = true;
    mf.smartSuperscript = true;
    mf.mathVirtualKeyboardPolicy = "manual";
    mf.style.width = "100%";
    mf.style.backgroundColor = "transparent";
    mf.style.color = "#303030";
    mf.style.fontSize = compactRef.current
      ? "1.25rem"
      : "clamp(1.5rem, 4vw, 2.5rem)";
    mf.style.fontWeight = "700";
    mf.style.border = "none";
    mf.style.outline = "none";
    mf.style.padding = "0";

    const handleInput = () => {
      onChangeRef.current(mf.value);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Enter") {
        e.preventDefault();
        onSubmitRef.current();
      }
    };

    mf.addEventListener("input", handleInput);
    mf.addEventListener("keydown", handleKeyDown);
    host.replaceChildren(mf);
    mf.focus();

    return () => {
      mf.removeEventListener("input", handleInput);
      mf.removeEventListener("keydown", handleKeyDown);
      mfRef.current = null;
      host.replaceChildren();
    };
  }, []);

  if (compact) {
    return (
      <div
        onClick={() => mfRef.current?.focus()}
        className="flex min-h-8 w-full cursor-text items-center bg-transparent"
      >
        <div ref={hostRef} className="w-full" />
      </div>
    );
  }

  return (
    <div
      onClick={() => mfRef.current?.focus()}
      className="box-border flex min-h-[128px] w-full cursor-text items-center rounded-2xl border-[3px] border-[#303030] bg-[#F9EFE3] px-5 py-3"
    >
      <div ref={hostRef} className="w-full" />
    </div>
  );
}

const TUTORIAL_LATEX = "\\frac{2(x - 1) + 4}{3} = x - 2";

function createTutorialInitial(): EquationState {
  const res = parseLatexEquation(TUTORIAL_LATEX);
  if (res.ok) return res.state;
  return LEVELS[0].initial();
}

interface TutorialStage {
  key: string;
  text: string;
  targetIds: string[];
  destTarget?:
    | { kind: "across"; toSide: SideName }
    | { kind: "bracket"; bracketId: string };
}

function TutorialCircle() {
  return (
    <span
      aria-hidden="true"
      data-tutorial-source="true"
      className="pointer-events-none absolute -inset-2 rounded-full border-[3px] border-dashed border-[#FF8B7B] motion-safe:animate-pulse"
    />
  );
}

function getTutorialStage(eq: EquationState): TutorialStage {
  const solved = checkSolvedSide(eq);
  if (solved) {
    if (solved.negativeX) {
      return {
        key: "negate",
        text: "That's correct! But... I would reccomend you to tap the circled ×(−1) button to make the whole equation positive.",
        targetIds: ["__negate__"],
      };
    }
    if (solved.xSide === "right") {
      return {
        key: "swap",
        text: "Woohoo! You got x all by itself on the right! Tap the circled Swap button (⇄) to put x on the left.",
        targetIds: ["__swap__"],
      };
    }
    return {
      key: "done",
      text: "Purr-fect! You solved it and learned every move! Try Levels 1–5 or write your own equation anytime.",
      targetIds: [],
    };
  }

  const fracSide: SideName | null = eq.left.terms.some(
    (t) => t.kind === "fraction",
  )
    ? "left"
    : eq.right.terms.some((t) => t.kind === "fraction")
      ? "right"
      : null;
  const fracTerm =
    fracSide !== null
      ? eq[fracSide].terms.find((t) => t.kind === "fraction")
      : undefined;
  if (fracTerm && fracTerm.kind === "fraction" && fracSide) {
    const denTarget =
      fracTerm.den.length === 1 && fracTerm.den[0].kind === "const"
        ? fracTerm.den[0].id
        : `div:${fracTerm.id}`;
    return {
      key: "fraction",
      text: "Welcome! I'm Damian, your virtual assistant. Drag the circled 3 across = to multiply the whole other side!",
      targetIds: [denTarget],
      destTarget: {
        kind: "across",
        toSide: fracSide === "left" ? "right" : "left",
      },
    };
  }

  const bracketTerm =
    eq.left.terms.find((t) => t.kind === "bracket") ??
    eq.right.terms.find((t) => t.kind === "bracket");
  if (bracketTerm && bracketTerm.kind === "bracket") {
    const firstFactor = bracketTerm.factors[0];
    return {
      key: "bracket",
      text: "Nice! Now drag the circled multiplier onto its blue bracket to expand it.",
      targetIds: firstFactor ? [firstFactor.id] : [bracketTerm.id],
      destTarget: { kind: "bracket", bracketId: bracketTerm.id },
    };
  }

  const leftX = eq.left.terms.find((t) => t.kind === "x");
  const rightX = eq.right.terms.find((t) => t.kind === "x");
  if (leftX && rightX) {
    return {
      key: "group_x",
      text: "Looking good! Drag the circled x term across = to group all x terms on one side.",
      targetIds: [rightX.id],
      destTarget: { kind: "across", toSide: "left" },
    };
  }

  const xSide = leftX ? eq.left : eq.right;
  const constOnXSide = xSide.terms.find((t) => t.kind === "const");
  const xOnXSide = xSide.terms.find((t) => t.kind === "x");
  const targetId = constOnXSide
    ? constOnXSide.id
    : xOnXSide &&
        xOnXSide.kind === "x" &&
        xSide.terms.length === 1 &&
        !isOneF(xOnXSide.coeff) &&
        !isNegOneF(xOnXSide.coeff)
      ? `coeff:${xOnXSide.id}`
      : xOnXSide?.id;

  return {
    key: "isolate_x",
    text: "Almost there! Drag the circled number across = to get x all by itself.",
    targetIds: targetId ? [targetId] : [],
    destTarget: targetId
      ? { kind: "across", toSide: leftX ? "right" : "left" }
      : undefined,
  };
}

export function EquationGame() {
  const [levelIdx, setLevelIdx] = useState(0);
  const [mode, setMode] = useState<
    "levels" | "custom" | "tutorial" | "chat" | "sandbox"
  >("levels");
  const [chatMessages, setChatMessages] = useState<ChatMessageData[]>([
    {
      id: "preset-welcome",
      role: "assistant",
      content: "Hey! Send a message below to test that the chat is working.",
    },
  ]);
  const [customLatex, setCustomLatex] = useState("");
  const [customInitial, setCustomInitial] = useState<EquationState | null>(
    null,
  );
  const [customError, setCustomError] = useState<string | null>(null);
  const level = LEVELS[levelIdx];

  const [equation, setEquation] = useState<EquationState>(() =>
    level.initial(),
  );
  const [history, setHistory] = useState<
    { state: EquationState; stats: GameStats; negate?: "on" | "off" }[]
  >([]);
  const [stats, setStats] = useState<GameStats>(initialGameStats);
  const [hasMoved, setHasMoved] = useState(false);
  const [eqScale, setEqScale] = useState(1);
  const [warning, setWarning] = useState<string | null>(null);
  const [snapErrorId, setSnapErrorId] = useState<string | null>(null);
  const [fusing, setFusing] = useState<FusionCandidate | null>(null);
  const [swapping, setSwapping] = useState(false);
  const [swapVars, setSwapVars] = useState<{ dx: number; dy: number }>({
    dx: 160,
    dy: 100,
  });
  const [revealId, setRevealId] = useState<string | null>(null);
  const [hoveredTarget, setHoveredTarget] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [drag, setDrag] = useState<ActiveDrag | null>(null);
  const [comboMult, setComboMult] = useState(0);
  const [comboPos, setComboPos] = useState<{ x: number; y: number } | null>(
    null,
  );
  const [eqOffset, setEqOffset] = useState(0);
  const [eqOffsetReady, setEqOffsetReady] = useState(false);
  const [counterClear, setCounterClear] = useState(true);
  const [fusionNonce, setFusionNonce] = useState(0);
  const [fusionPending, setFusionPending] = useState(false);
  const [splitting, setSplitting] = useState(false);
  const [splitHint, setSplitHint] = useState<{ x: number; y: number } | null>(
    null,
  );
  const [splitAnim, setSplitAnim] = useState<
    Record<string, { x: number; d: number }>
  >({});
  const [showTileColors, setShowTileColors] = useState(true);
  const [termColors, setTermColors] = useState({
    const: "#FBB04C",
    x: "#FF8B7B",
    bracket: "#7482C4",
  });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsPos, setSettingsPos] = useState<{
    top: number;
    right: number;
  } | null>(null);
  const settingsBtnRef = useRef<HTMLButtonElement | null>(null);
  const [damianAnswer, setDamianAnswer] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState("");
  const [tutorialFusionIntro, setTutorialFusionIntro] = useState<
    "pending" | "showing" | "dismissed"
  >("pending");
  const [tutorialArrow, setTutorialArrow] = useState<{
    d: string;
    headPoints: string;
  } | null>(null);
  const modeRef = useRef(mode);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  // Term colours are exposed as CSS variables on <html> so every tile —
  // including the drag ghost portalled to document.body — picks them up.
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--tile-const", termColors.const);
    root.style.setProperty("--tile-x", termColors.x);
    root.style.setProperty("--tile-bracket", termColors.bracket);
    return () => {
      root.style.removeProperty("--tile-const");
      root.style.removeProperty("--tile-x");
      root.style.removeProperty("--tile-bracket");
    };
  }, [termColors]);

  // Close the colour settings menu on outside click or Escape.
  useEffect(() => {
    if (!settingsOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const menu = document.getElementById("eq-settings-menu");
      const btn = settingsBtnRef.current;
      if (
        menu &&
        !menu.contains(e.target as Node) &&
        btn &&
        !btn.contains(e.target as Node)
      ) {
        setSettingsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSettingsOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [settingsOpen]);

  const equalsRef = useRef<HTMLDivElement | null>(null);
  const leftSideRef = useRef<HTMLDivElement | null>(null);
  const rightSideRef = useRef<HTMLDivElement | null>(null);
  const eqContainerRef = useRef<HTMLDivElement | null>(null);
  const counterRef = useRef<HTMLDivElement | null>(null);
  const mainRef = useRef<HTMLElement | null>(null);
  const topAreaRef = useRef<HTMLDivElement | null>(null);
  const eqRowRef = useRef<HTMLDivElement | null>(null);
  const warningTimerRef = useRef<number | null>(null);
  const swapTimerRef = useRef<number | null>(null);
  const dragRef = useRef<ActiveDrag | null>(null);
  const pendingMoveRef = useRef(false);
  const manualFusionRef = useRef<FusionCandidate | null>(null);
  const manualPreStatsRef = useRef<GameStats | null>(null);
  const splitActiveRef = useRef(false);
  const splitConstIdsRef = useRef<Set<string> | null>(null);
  const splitSideRef = useRef<SideName | null>(null);
  const splitClearTimerRef = useRef<number | null>(null);
  const splitFailsafeRef = useRef<number | null>(null);
  const splitBubbleRef = useRef<HTMLDivElement | null>(null);
  const justSwappedRef = useRef(false);
  const negateOnRef = useRef(false);
  const statsRef = useRef(stats);
  const mutedRef = useRef(muted);
  useEffect(() => {
    statsRef.current = stats;
  }, [stats]);
  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  const solvedResult = checkSolvedSide(equation);
  const solvedValue = solvedResult?.value ?? null;
  const blankMode = mode === "chat" || mode === "sandbox";
  const gameVisible = !(mode === "custom" && customInitial === null);
  const showSolvedBanner =
    !blankMode &&
    gameVisible &&
    solvedResult !== null &&
    fusing === null &&
    findFusionCandidate(equation) === null;

  const tutorialStage = useMemo(() => {
    if (mode !== "tutorial") return null;
    if (tutorialFusionIntro === "showing") {
      return {
        key: "fusion_intro",
        text: "Look at that! Like terms fuse together automatically when they're on the same side. On custom equations you can manually fuse terms together!",
        targetIds: [],
      };
    }
    return getTutorialStage(equation);
  }, [mode, equation, tutorialFusionIntro]);
  const showTutorialCircle =
    mode === "tutorial" && !drag?.isDragging && !fusing && !swapping;
  const tutorialTargets = useMemo(
    () =>
      new Set(
        showTutorialCircle && tutorialStage ? tutorialStage.targetIds : [],
      ),
    [showTutorialCircle, tutorialStage],
  );

  // Meow once when the player enters the tutorial.
  const wasTutorialRef = useRef(false);
  useEffect(() => {
    const isTutorial = mode === "tutorial";
    if (isTutorial && !wasTutorialRef.current && !mutedRef.current) {
      playSound("/cat-meow.mp3");
    }
    wasTutorialRef.current = isTutorial;
  }, [mode]);

  // A new Damian instruction replaces any previous test reply.
  useEffect(() => {
    setDamianAnswer(null);
  }, [tutorialStage?.key]);

  const showWarning = useCallback((msg: string, errorId?: string) => {
    setWarning(msg);
    if (errorId) {
      setSnapErrorId(errorId);
      window.setTimeout(() => setSnapErrorId(null), 350);
    }
    if (warningTimerRef.current) window.clearTimeout(warningTimerRef.current);
    warningTimerRef.current = window.setTimeout(() => {
      setWarning(null);
    }, 2600);
  }, []);

  const applyOutcome = useCallback(
    (outcome: MoveOutcome, errorId?: string) => {
      const checked = guardSolutionPreserved(equation, outcome);
      if (!checked.ok) {
        showWarning(checked.reason, errorId);
        return;
      }
      setHistory((prev) => [...prev, { state: equation, stats }]);
      setEquation(checked.state);
      setStats((s) => statsAfterMove(s));
      setHasMoved(true);
      setWarning(null);
      pendingMoveRef.current = true;
    },
    [equation, showWarning, stats],
  );

  const startManualFusion = useCallback(
    (candidate: FusionCandidate) => {
      if (fusing !== null || swapping || fusionPending) return;
      manualFusionRef.current = candidate;
      manualPreStatsRef.current = stats;
      setStats((s) => statsAfterMove(s));
      setHasMoved(true);
      setWarning(null);
      pendingMoveRef.current = true;
      setFusionPending(true);
      setFusionNonce((n) => n + 1);
    },
    [fusing, swapping, fusionPending, stats],
  );

  // Click-to-split: (a + b)/k -> a/k + b/k, then the normal fusion pass
  // simplifies each piece. Counts as one move; input stays blocked until the
  // split animation and every resulting fusion have finished.
  const startSplit = useCallback(
    (side: SideName, fractionId: string) => {
      if (
        splitting ||
        fusing !== null ||
        swapping ||
        fusionPending ||
        drag?.isDragging
      )
        return;
      const isMultiSplit = canSplitFraction(equation, side, fractionId);
      const res = isMultiSplit
        ? splitFraction(equation, side, fractionId)
        : (() => {
            const dist = distributeDivisor(equation, side, fractionId);
            if (!dist.ok) return dist;
            const prevIds = new Set(equation[side].terms.map((t) => t.id));
            const splitIds = dist.state[side].terms
              .filter((t) => !prevIds.has(t.id))
              .map((t) => t.id);
            return {
              ok: true as const,
              state: dist.state,
              splitIds,
            };
          })();
      if (!res.ok) {
        showWarning(res.reason);
        return;
      }
      const checked = guardSolutionPreserved(equation, {
        ok: true,
        state: res.state,
      });
      if (!checked.ok) {
        showWarning(checked.reason);
        return;
      }
      // Pieces start nearer the middle and slide outward, staggered.
      const mid = (res.splitIds.length - 1) / 2;
      const anim: Record<string, { x: number; d: number }> = {};
      res.splitIds.forEach((id, i) => {
        anim[id] = { x: Math.round((i - mid) * -30), d: i * 70 };
      });
      setSplitAnim(anim);
      window.setTimeout(() => setSplitAnim({}), 950);
      splitActiveRef.current = true;
      splitConstIdsRef.current = isMultiSplit ? new Set(res.splitIds) : null;
      splitSideRef.current = isMultiSplit ? side : null;
      setSplitting(true);
      // Failsafe: never leave input blocked if the sequence stalls.
      if (splitFailsafeRef.current) {
        window.clearTimeout(splitFailsafeRef.current);
      }
      splitFailsafeRef.current = window.setTimeout(() => {
        splitFailsafeRef.current = null;
        splitActiveRef.current = false;
        setSplitting(false);
      }, 8000);
      setSplitHint(null);
      setHistory((prev) => [...prev, { state: equation, stats }]);
      setEquation(checked.state);
      setStats((s) => statsAfterMove(s));
      setHasMoved(true);
      setWarning(null);
      pendingMoveRef.current = true;
      if (!mutedRef.current) {
        playSound("/place-effect.mp3", undefined, 0.5);
      }
    },
    [
      equation,
      splitting,
      fusing,
      swapping,
      fusionPending,
      drag?.isDragging,
      stats,
      showWarning,
    ],
  );

  const handleSwapSides = () => {
    if (
      drag?.isDragging ||
      fusing !== null ||
      swapping ||
      fusionPending ||
      splitting
    )
      return;
    const leftRect = leftSideRef.current?.getBoundingClientRect();
    const rightRect = rightSideRef.current?.getBoundingClientRect();
    const eqRect = equalsRef.current?.getBoundingClientRect();
    if (leftRect && rightRect && eqRect) {
      const cxL = leftRect.left + leftRect.width / 2;
      const cxR = rightRect.left + rightRect.width / 2;
      const dx = (cxR - cxL) / (eqScale || 1);
      const maxH =
        Math.max(leftRect.height, rightRect.height, eqRect.height) /
        (eqScale || 1);
      const dy = Math.min(Math.max(84, maxH * 0.72 + 28), 165);
      setSwapVars({ dx, dy });
    }
    setSwapping(true);
    setWarning(null);
    if (swapTimerRef.current) window.clearTimeout(swapTimerRef.current);
    swapTimerRef.current = window.setTimeout(() => {
      justSwappedRef.current = true;
      setHistory((prev) => [
        ...prev,
        { state: equation, stats: statsRef.current },
      ]);
      setEquation((prev) => swapEquationSides(prev));
      setHasMoved(true);
      setSwapping(false);
      if (!mutedRef.current) {
        playSound("/swap-effect.wav", undefined, 0.4);
      }
    }, 800);
  };

  const handleNegateSides = () => {
    if (
      drag?.isDragging ||
      fusing !== null ||
      swapping ||
      fusionPending ||
      splitting
    )
      return;
    // x(-1) toggles the sign of both sides: pressing again un-negates,
    // regardless of any swaps or moves in between.
    const togglingOff = negateOnRef.current;
    negateOnRef.current = !togglingOff;
    setHistory((prev) => [
      ...prev,
      {
        state: equation,
        stats: statsRef.current,
        negate: togglingOff ? "off" : "on",
      },
    ]);
    setEquation((prev) => negateEquationSides(prev));
    setHasMoved(true);
    setWarning(null);
    if (!mutedRef.current) {
      playSound(
        togglingOff
          ? "/undo-multiply-by-minus-1-sound-effect.mp3"
          : "/multiply-by-minus-1-sound-effect.mp3",
        undefined,
        togglingOff ? 0.5 : 1,
      );
    }
  };

  const selectLevel = (idx: number) => {
    if (swapTimerRef.current) window.clearTimeout(swapTimerRef.current);
    setSwapping(false);
    pendingMoveRef.current = false;
    clearPendingFusion();
    negateOnRef.current = false;
    setStats(statsReset());
    setLevelIdx(idx);
    setEquation(LEVELS[idx].initial());
    setHistory([]);
    setHasMoved(false);
    setWarning(null);
    setFusing(null);
    setComboMult(0);
  };

  const handleUndo = () => {
    if (history.length === 0) return;
    if (swapTimerRef.current) window.clearTimeout(swapTimerRef.current);
    setSwapping(false);
    pendingMoveRef.current = false;
    clearPendingFusion();
    const prev = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    if (prev.negate) negateOnRef.current = prev.negate === "off";
    setEquation(prev.state);
    setStats(statsAfterUndo(prev.stats));
    setWarning(null);
    setFusing(null);
  };

  const handleReset = () => {
    if (swapTimerRef.current) window.clearTimeout(swapTimerRef.current);
    setSwapping(false);
    pendingMoveRef.current = false;
    clearPendingFusion();
    negateOnRef.current = false;
    setStats(statsReset());
    setComboMult(0);
    if (mode === "custom" && customInitial) {
      setEquation(cloneState(customInitial));
    } else if (mode === "tutorial") {
      setEquation(createTutorialInitial());
    } else {
      setEquation(level.initial());
    }
    setHistory([]);
    setHasMoved(false);
    setWarning(null);
    setFusing(null);
    setTutorialFusionIntro("pending");
  };

  const handleStartCustom = () => {
    if (swapTimerRef.current) window.clearTimeout(swapTimerRef.current);
    setSwapping(false);
    pendingMoveRef.current = false;
    clearPendingFusion();
    const parsed = parseLatexEquation(customLatex);
    if (!parsed.ok) {
      setCustomError(parsed.reason);
      return;
    }
    setCustomError(null);
    setCustomInitial(parsed.state);
    setEquation(cloneState(parsed.state));
    negateOnRef.current = false;
    setStats(statsReset());
    setComboMult(0);
    setHistory([]);
    setHasMoved(false);
    setWarning(null);
    setFusing(null);
    setTutorialFusionIntro("pending");
  };

  const switchMode = (
    nextMode: "levels" | "custom" | "tutorial" | "chat" | "sandbox",
  ) => {
    if (swapTimerRef.current) window.clearTimeout(swapTimerRef.current);
    setSwapping(false);
    pendingMoveRef.current = false;
    clearPendingFusion();
    negateOnRef.current = false;
    setMode(nextMode);
    setWarning(null);
    setFusing(null);
    if (nextMode === "chat" || nextMode === "sandbox") {
      return;
    }
    setStats(statsReset());
    setComboMult(0);
    setHistory([]);
    setHasMoved(false);
    setTutorialFusionIntro("pending");
    if (nextMode === "levels") {
      setCustomError(null);
      setEquation(LEVELS[levelIdx].initial());
    } else if (nextMode === "tutorial") {
      setCustomError(null);
      setEquation(createTutorialInitial());
    } else {
      setCustomInitial(null);
      setCustomError(null);
    }
  };

  const handleChatSend = (text: string, files: File[]) => {
    const fileLabel =
      files.length > 0
        ? `${text ? "\n" : ""}[Attached: ${files.map((f) => f.name).join(", ")}]`
        : "";
    const userMsg: ChatMessageData = {
      id: `u-${Date.now()}`,
      role: "user",
      content: `${text}${fileLabel}`,
    };
    const replyMsg: ChatMessageData = {
      id: `a-${Date.now() + 1}`,
      role: "assistant",
      content: text
        ? `"${text}"${files.length > 0 ? ` (with ${files.length} attachment${files.length === 1 ? "" : "s"})` : ""}`
        : `Received ${files.length} attachment${files.length === 1 ? "" : "s"}.`,
    };
    setChatMessages((prev) => [...prev, userMsg, replyMsg]);
  };

  const clearPendingFusion = () => {
    manualFusionRef.current = null;
    manualPreStatsRef.current = null;
    setFusionPending(false);
    splitActiveRef.current = false;
    splitConstIdsRef.current = null;
    splitSideRef.current = null;
    if (splitClearTimerRef.current) {
      window.clearTimeout(splitClearTimerRef.current);
      splitClearTimerRef.current = null;
    }
    if (splitFailsafeRef.current) {
      window.clearTimeout(splitFailsafeRef.current);
      splitFailsafeRef.current = null;
    }
    setSplitting(false);
    setSplitHint(null);
    setSplitAnim({});
  };

  // 1-second wait, then 1.38s 5-stage magnetic fusion animation, then reveal (only after a player move)
  useEffect(() => {
    if (!hasMoved || drag?.isDragging) return;
    const manual = manualFusionRef.current;
    manualFusionRef.current = null;
    const wasSwap = justSwappedRef.current;
    justSwappedRef.current = false;
    // A swap only swaps sides: it must never trigger fusion by itself.
    const candidate =
      manual ?? (wasSwap ? null : findFusionCandidate(equation));
    if (manual) setFusionPending(false);
    if (!candidate) {
      setFusing(null);
      // A split sequence ends once no fusion candidate remains; keep input
      // blocked until the slide-apart animation has finished playing.
      if (splitActiveRef.current) {
        splitActiveRef.current = false;
        if (splitClearTimerRef.current) {
          window.clearTimeout(splitClearTimerRef.current);
        }
        splitClearTimerRef.current = window.setTimeout(() => {
          splitClearTimerRef.current = null;
          if (splitFailsafeRef.current) {
            window.clearTimeout(splitFailsafeRef.current);
            splitFailsafeRef.current = null;
          }
          const ids = splitConstIdsRef.current;
          const sSide = splitSideRef.current;
          splitConstIdsRef.current = null;
          splitSideRef.current = null;
          if (ids && sSide) {
            setEquation((cur) => {
              const collapsed = collapseSplitConstFractions(cur, sSide, ids);
              return collapsed.changed ? collapsed.state : cur;
            });
          }
          setSplitting(false);
        }, 600);
      }
      if (pendingMoveRef.current) {
        pendingMoveRef.current = false;
        setStats((s) => statsAfterMoveWithoutFusion(s));
      }
      return;
    }
    pendingMoveRef.current = false;

    let animTimer: number | null = null;
    let impactTimer: number | null = null;
    let revealTimer: number | null = null;
    const waitTimer = window.setTimeout(
      () => {
        const mult = nextFusionMultiplier(statsRef.current);
        const isCombo = mult >= 2;
        if (isCombo) {
          const eqRect = eqContainerRef.current?.getBoundingClientRect();
          const topBottom =
            topAreaRef.current?.getBoundingClientRect().bottom ?? 0;
          if (eqRect) {
            // When the counter is showing it occupies ~56px above the equation;
            // lift the badge above it so they never overlap.
            const counterZone = counterRef.current ? 56 : 0;
            const gap = 14;
            const badgeH = 44;
            const drift = 30;
            const minTop = topBottom + 8 + drift;
            const top = Math.max(
              minTop,
              eqRect.top - counterZone - gap - badgeH,
            );
            const halfW = 34;
            const cx = Math.min(
              Math.max(eqRect.left + eqRect.width / 2, halfW + 8),
              window.innerWidth - halfW - 8,
            );
            setComboPos({ x: cx, y: top });
          } else {
            setComboPos(null);
          }
        }
        setComboMult(isCombo ? mult : 0);
        setFusing(candidate);
        // Play impact sound at the exact moment the tiles hit (~75% of 1380ms)
        impactTimer = window.setTimeout(() => {
          if (!mutedRef.current) {
            playSound(
              isCombo ? "/double-effect.wav" : "/effect.wav",
              isCombo ? "/effect.wav" : undefined,
            );
          }
        }, 1035);
        animTimer = window.setTimeout(() => {
          setFusing(null);
          setComboMult(0);
          const res = applyFusion(equation, candidate);
          const checked = res.ok
            ? guardSolutionPreserved(equation, { ok: true, state: res.state })
            : res;
          if (checked.ok) {
            // A manual fusion counts as one move: restore the pre-move stats
            // snapshot so a single Undo reverses the whole thing.
            const preStats = manualPreStatsRef.current;
            manualPreStatsRef.current = null;
            setHistory((prev) => [
              ...prev,
              { state: equation, stats: preStats ?? statsRef.current },
            ]);
            let nextState = checked.state;
            const splitIds = splitConstIdsRef.current;
            const splitSide = splitSideRef.current;
            if (splitIds && splitSide) {
              const nextCand = findFusionCandidate(nextState);
              const moreSplitFracs =
                nextCand !== null &&
                nextCand.type === "fraction" &&
                splitIds.has(nextCand.fractionId);
              if (!moreSplitFracs) {
                const collapsed = collapseSplitConstFractions(
                  nextState,
                  splitSide,
                  splitIds,
                );
                if (collapsed.changed) nextState = collapsed.state;
                splitConstIdsRef.current = null;
                splitSideRef.current = null;
              }
            } else if (candidate.type === "fraction") {
              // Also collapse remaining splitPiece const fractions after Undo -> re-fuse.
              const nextCand = findFusionCandidate(nextState);
              if (nextCand === null || nextCand.type !== "fraction") {
                const collapsed = collapseSplitConstFractions(
                  nextState,
                  candidate.side,
                );
                if (collapsed.changed) nextState = collapsed.state;
              }
            }
            setStats((s) => statsAfterFusion(s));
            setEquation(nextState);
            setRevealId(res.ok ? res.resultId : null);
            revealTimer = window.setTimeout(() => setRevealId(null), 360);
            if (modeRef.current === "tutorial") {
              setTutorialFusionIntro((prev) =>
                prev === "pending" ? "showing" : prev,
              );
            }
          }
        }, 1380);
      },
      manual ? 0 : 1000,
    );

    return () => {
      manualPreStatsRef.current = null;
      window.clearTimeout(waitTimer);
      if (impactTimer) window.clearTimeout(impactTimer);
      if (animTimer) window.clearTimeout(animTimer);
      if (revealTimer) window.clearTimeout(revealTimer);
    };
  }, [equation, drag?.isDragging, hasMoved, fusionNonce]);

  // Pointer drag & tap lifecycle
  useEffect(() => {
    if (!drag) return;

    const handleMove = (e: PointerEvent) => {
      const current = dragRef.current;
      if (!current) return;
      const dx = e.clientX - current.startX;
      const dy = e.clientY - current.startY;
      const moved = current.isDragging || Math.hypot(dx, dy) >= 8;
      if (!current.isDragging && moved) {
        const isGroup =
          current.payload.isGroup || current.payload.kind === "bracket-only";
        current.restoreSource = hideDragSource(current.sourceEl, isGroup);
        if (!mutedRef.current) {
          playSound("/remove-effect.mp3", undefined, 0.5);
        }
      }
      const fusionHover = moved
        ? computeFusionHover(equation, current.payload, e.clientX, e.clientY)
        : null;
      const updated: ActiveDrag = {
        ...current,
        x: e.clientX,
        y: e.clientY,
        isDragging: moved,
        fusionHover,
      };
      dragRef.current = updated;
      setDrag(updated);
    };

    const clearDrag = () => {
      const current = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      setHoveredTarget(null);
      current?.restoreSource?.();
      return current;
    };

    const handleUp = () => {
      const current = clearDrag();
      if (!current) return;

      const { payload, isDragging } = current;

      // Tap gesture (did not drag)
      if (!isDragging) {
        if (payload.kind === "divisor" && payload.fractionId) {
          if (
            canSplitDenominator(equation, payload.fromSide, payload.fractionId)
          ) {
            startSplit(payload.fromSide, payload.fractionId);
          } else {
            applyOutcome(
              distributeDivisor(equation, payload.fromSide, payload.fractionId),
            );
          }
        } else if (payload.kind === "term" && payload.termId) {
          applyOutcome(
            tapToFactoriseOrCombine(equation, payload.fromSide, payload.termId),
            payload.termId,
          );
        }
        return;
      }

      // Drop gesture: uses exact same computeDropOutcome & frozen drop zones as live preview
      const fusion = computeFusionHover(
        equation,
        payload,
        current.x,
        current.y,
      );
      if (fusion?.candidate) {
        startManualFusion(fusion.candidate);
        return;
      }
      const outcome = computeDropOutcome(equation, current);
      if (outcome) {
        if (outcome.ok && !mutedRef.current) {
          playSound("/place-effect.mp3", undefined, 0.5);
        }
        applyOutcome(outcome, payload.termId);
        return;
      }
      if (fusion?.reason) {
        showWarning(fusion.reason, payload.termId);
      }
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", clearDrag);
    return () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", clearDrag);
    };
  }, [
    drag !== null,
    equation,
    applyOutcome,
    startManualFusion,
    startSplit,
    showWarning,
  ]);

  const startPointer = (e: React.PointerEvent, payload: DragPayload) => {
    e.stopPropagation();
    if (
      solvedValue !== null ||
      swapping ||
      fusionPending ||
      fusing !== null ||
      splitting
    )
      return;
    const eqRect = equalsRef.current?.getBoundingClientRect();
    const equalsX = eqRect ? eqRect.left + eqRect.width / 2 : null;
    const bracketEl = payload.bracketId
      ? document.querySelector(`[data-bracket-id="${payload.bracketId}"]`)
      : null;
    const bracketRect = bracketEl ? bracketEl.getBoundingClientRect() : null;
    const sourceEl = e.currentTarget as HTMLElement;

    const next: ActiveDrag = {
      payload,
      ghostHtml: cloneDragTile(sourceEl),
      ghostScale: eqScale,
      sourceEl,
      startX: e.clientX,
      startY: e.clientY,
      x: e.clientX,
      y: e.clientY,
      isDragging: false,
      equalsX,
      bracketRect,
      fusionHover: null,
    };
    dragRef.current = next;
    setDrag(next);
  };

  const isFusingTile = (id: string) => {
    if (!fusing) return false;
    if (fusing.type === "cancel")
      return fusing.numFactorId === id || fusing.denFactorId === id;
    if (fusing.type === "coeffx") return fusing.termId === id;
    if (fusing.type === "xfrac")
      return fusing.xId === id || fusing.fracId === id;
    if (fusing.type === "pair" || fusing.type === "product") {
      return fusing.firstId === id || fusing.secondId === id;
    }
    return fusing.numId === id || fusing.denId === id;
  };

  const isCancellingTile = (id: string) =>
    fusing !== null &&
    fusing.type === "cancel" &&
    (fusing.numFactorId === id || fusing.denFactorId === id);

  const fusingAnimClass = (id: string): string => {
    if (!fusing) return "";
    if (fusing.type === "cancel") {
      return fusing.numFactorId === id || fusing.denFactorId === id
        ? "anim-cancel-factor"
        : "";
    }
    if (fusing.type === "coeffx") {
      return fusing.termId === id ? "anim-fuse-left" : "";
    }
    if (fusing.type === "xfrac") {
      if (fusing.xId === id) return "anim-fuse-left";
      if (fusing.fracId === id) return "anim-fuse-right";
      return "";
    }
    if (fusing.type === "pair" || fusing.type === "product") {
      if (fusing.firstId === id) return "anim-fuse-left";
      if (fusing.secondId === id) return "anim-fuse-right";
    } else {
      if (fusing.numId === id) return "anim-fuse-down";
      if (fusing.denId === id) return "anim-fuse-up";
    }
    return "";
  };

  const isBurstAnchor = (id: string) =>
    fusing !== null &&
    (((fusing.type === "pair" || fusing.type === "product") &&
      fusing.secondId === id) ||
      (fusing.type === "coeffx" && fusing.termId === id) ||
      (fusing.type === "xfrac" && fusing.fracId === id) ||
      (fusing.type === "fraction" && fusing.fractionId === id));

  const isOwnHover = (e: React.PointerEvent) =>
    (e.target as HTMLElement).closest("[data-ftile]") === e.currentTarget;

  const renderInnerTerm = (
    t: Term,
    idx: number,
    sideName: SideName,
    extraAnim = "",
    parentHoverId?: string,
    hasBracketAncestor = false,
    inFraction = false,
    fusionFracId?: string,
    parentBracketId?: string,
    inProduct = false,
  ) => {
    const showSign = shouldShowLeadingSign(idx, inProduct);
    if (t.kind === "const" || t.kind === "x") {
      const isX = t.kind === "x";
      const fusingThis = isFusingTile(t.id);
      const shakeThis = snapErrorId === t.id;
      const tex =
        t.kind === "x"
          ? xToTex(t.coeff, showSign)
          : fracToTex(t.value, showSign);
      const cls = `relative rounded-xl text-[#303030] transition-all duration-300 ease-out ${
        showTileColors
          ? fusingThis
            ? "bg-[#7482C4] px-3 py-1.5"
            : isX
              ? "bg-[var(--tile-x)] px-3 py-1.5"
              : "bg-[var(--tile-const)] px-3 py-1.5"
          : "bg-transparent px-0.5 py-0.5"
      } ${extraAnim} ${revealId === t.id ? "anim-fuse-reveal" : ""} ${
        shakeThis ? "scale-95 opacity-70" : ""
      }`;
      if (fusionFracId || parentBracketId) {
        const hoverId = `ftile:${t.id}`;
        const payloadKind: DragKind = parentBracketId ? "inner" : "numterm";
        return (
          <span
            key={t.id}
            data-fid={t.id}
            data-ftile=""
            onPointerOver={(e) => {
              if (!isOwnHover(e)) return;
              e.stopPropagation();
              setHoveredTarget(hoverId);
            }}
            onPointerLeave={(e) => {
              e.stopPropagation();
              setHoveredTarget(parentHoverId ?? null);
            }}
            onPointerDown={(e) => {
              e.stopPropagation();
              startPointer(e, {
                kind: payloadKind,
                fromSide: sideName,
                fractionId: parentBracketId ? undefined : fusionFracId,
                bracketId: parentBracketId,
                termId: t.id,
                tex,
                tileColor: isX ? "#FF8B7B" : "#FBB04C",
              });
            }}
            className={`touch-none cursor-grab active:cursor-grabbing ${cls} ${
              fuseHoverRing(t.id) ||
              (hoveredTarget === hoverId ? "ring-4 ring-[#303030]" : "")
            }`}
          >
            <MathTex tex={tex} />
            {isBurstAnchor(t.id) && <FusionBurst />}
          </span>
        );
      }
      return (
        <span key={t.id} className={cls}>
          <MathTex tex={tex} />
          {isBurstAnchor(t.id) && <FusionBurst />}
        </span>
      );
    }
    if (t.kind === "bracket" && t.product) {
      const bf = bracketFactor(t);
      const isNegOne = isNegOneF(bf);
      const isPlainOne = isOneF(bf);
      const showNumericFactor = !isNegOne && !isPlainOne;
      const multiplierHoverId = `mult:${t.id}`;
      const startProductExpansion = (e: React.PointerEvent) =>
        startPointer(e, {
          kind: "multiplier",
          fromSide: sideName,
          termId: t.id,
          bracketId: t.id,
          tex: fracToTex(bf, showSign),
          tileColor: "#FBB04C",
        });
      return (
        <span
          key={t.id}
          className={`inline-flex flex-nowrap items-center transition-all duration-300 ease-out ${
            showTileColors ? "gap-1.5" : "gap-0.5"
          } ${extraAnim}`}
        >
          {(isNegOne || (isPlainOne && showSign)) && (
            <span
              data-ftile={inFraction && isNegOne ? "" : undefined}
              className={`rounded-lg px-0.5 font-black text-[#303030] ${
                inFraction && isNegOne
                  ? `touch-none cursor-grab active:cursor-grabbing ${
                      hoveredTarget === multiplierHoverId ? "ring-4 ring-[#303030]" : ""
                    }`
                  : ""
              }`}
              onPointerOver={
                inFraction && isNegOne
                  ? (e) => {
                      if (!isOwnHover(e)) return;
                      e.stopPropagation();
                      setHoveredTarget(multiplierHoverId);
                    }
                  : undefined
              }
              onPointerLeave={
                inFraction && isNegOne
                  ? (e) => {
                      e.stopPropagation();
                      setHoveredTarget(parentHoverId ?? null);
                    }
                  : undefined
              }
              onPointerDown={
                inFraction && isNegOne ? startProductExpansion : undefined
              }
            >
              {isNegOne ? "−" : "+"}
            </span>
          )}
          {showNumericFactor && (
            <span
              data-ftile={inFraction ? "" : undefined}
              onPointerOver={
                inFraction
                  ? (e) => {
                      if (!isOwnHover(e)) return;
                      e.stopPropagation();
                      setHoveredTarget(multiplierHoverId);
                    }
                  : undefined
              }
              onPointerLeave={
                inFraction
                  ? (e) => {
                      e.stopPropagation();
                      setHoveredTarget(parentHoverId ?? null);
                    }
                  : undefined
              }
              onPointerDown={inFraction ? startProductExpansion : undefined}
              className={`rounded-xl text-[#303030] transition-all duration-300 ease-out ${
                showTileColors
                  ? "bg-[var(--tile-const)] px-3 py-1.5"
                  : "bg-transparent px-0.5 py-0.5"
              } ${
                inFraction
                  ? `touch-none cursor-grab active:cursor-grabbing ${
                      hoveredTarget === multiplierHoverId ? "ring-4 ring-[#303030]" : ""
                    }`
                  : ""
              }`}
            >
              <MathTex tex={fracToTex(bf, showSign)} />
            </span>
          )}
          {t.inner.map((factorT, i) =>
            renderInnerTerm(
              factorT,
              i,
              sideName,
              fusingAnimClass(factorT.id),
              parentHoverId,
              false,
              inFraction,
              fusionFracId,
              undefined,
              true,
            ),
          )}
        </span>
      );
    }
    if (t.kind === "bracket") {
      const bf = bracketFactor(t);
      const isNegOne = isNegOneF(bf);
      const isPlainOne = isOneF(bf);
      const showNumericFactor = !isNegOne && !isPlainOne;
      const innerBracketHoverId = `inner-bracket:${t.id}`;
      const multiplierHoverId = `mult:${t.id}`;
      const hoverMultiplier = (e: React.PointerEvent) => {
        if (!isOwnHover(e)) return;
        e.stopPropagation();
        setHoveredTarget(multiplierHoverId);
      };
      const leaveMultiplier = (e: React.PointerEvent) => {
        e.stopPropagation();
        setHoveredTarget(parentHoverId ?? null);
      };
      const multiplierStyle = inFraction
        ? `touch-none cursor-grab active:cursor-grabbing ${
            hoveredTarget === multiplierHoverId ? "ring-4 ring-[#303030]" : ""
          }`
        : "";
      const startExpansion = (e: React.PointerEvent) =>
        startPointer(e, {
          kind: "multiplier",
          fromSide: sideName,
          bracketId: t.id,
          tex: fracToTex(bf, showSign),
          tileColor: "#FBB04C",
        });
      return (
        <span
          key={t.id}
          className={`inline-flex items-center transition-all duration-300 ease-out ${
            showTileColors ? "gap-1" : "gap-0"
          } ${extraAnim}`}
        >
          {(isNegOne || (isPlainOne && showSign)) && (
            <span
              data-ftile={inFraction && isNegOne ? "" : undefined}
              className={`rounded-lg px-0.5 font-black text-[#303030] ${isNegOne ? multiplierStyle : ""}`}
              onPointerOver={
                inFraction && isNegOne ? hoverMultiplier : undefined
              }
              onPointerLeave={
                inFraction && isNegOne ? leaveMultiplier : undefined
              }
              onPointerDown={
                inFraction && isNegOne ? startExpansion : undefined
              }
            >
              {isNegOne ? "−" : "+"}
            </span>
          )}
          {showNumericFactor && (
            <span
              data-ftile={inFraction ? "" : undefined}
              onPointerOver={inFraction ? hoverMultiplier : undefined}
              onPointerLeave={inFraction ? leaveMultiplier : undefined}
              onPointerDown={inFraction ? startExpansion : undefined}
              className={`rounded-xl text-[#303030] transition-all duration-300 ease-out ${
                showTileColors
                  ? "bg-[var(--tile-const)] px-3 py-1.5"
                  : "bg-transparent px-0.5 py-0.5"
              } ${multiplierStyle}`}
            >
              <MathTex tex={fracToTex(bf, showSign)} />
            </span>
          )}
          <span
            data-bracket-id={t.id}
            data-fid={t.id}
            data-ftile=""
            onPointerOver={(e) => {
              if (!isOwnHover(e)) return;
              e.stopPropagation();
              setHoveredTarget(innerBracketHoverId);
            }}
            onPointerLeave={(e) => {
              e.stopPropagation();
              setHoveredTarget(parentHoverId ?? null);
            }}
            onPointerDown={(e) => {
              e.stopPropagation();
              setHoveredTarget(innerBracketHoverId);
              startPointer(e, {
                kind: "bracket-only",
                fromSide: sideName,
                termId: t.id,
                bracketId: t.id,
                fractionId: fusionFracId,
                isGroup: true,
                tex: "(x)",
                tileColor: "#7482C4",
              });
            }}
            className={`relative touch-none inline-flex cursor-grab items-center rounded-xl border-2 text-[#303030] transition-all duration-300 ease-out active:cursor-grabbing ${
              showTileColors
                ? `gap-1 ${hasBracketAncestor ? "border-[#F9EFE3]" : "border-transparent"} bg-[var(--tile-bracket)] px-2.5 py-1`
                : "gap-0.5 border-transparent bg-transparent px-0.5 py-0.5"
            } ${
              fuseHoverRing(t.id) ||
              (hoveredTarget === innerBracketHoverId
                ? "ring-4 ring-[#303030]"
                : "")
            }`}
          >
            <MathTex tex="(" />
            {t.inner.map((innerT, i) =>
              renderInnerTerm(
                innerT,
                i,
                sideName,
                fusingAnimClass(innerT.id),
                innerBracketHoverId,
                true,
                inFraction,
                undefined,
                t.id,
              ),
            )}
            <MathTex tex=")" />
            {isCancellingTile(t.id) && (
              <span aria-hidden="true" className="anim-cancel-slash pointer-events-none" />
            )}
          </span>
        </span>
      );
    }
    if (t.kind === "fraction") {
      const fracSign = t.sign ?? 1;
      const showFracPrefix = fracSign === -1 || showSign;
      return (
        <span key={t.id} className="inline-flex items-center gap-1.5">
          {showFracPrefix && (
            <span className="font-black text-[#303030]">
              {fracSign === -1 ? "−" : "+"}
            </span>
          )}
          <span className="inline-flex flex-col items-center gap-1.5">
            <span className="flex flex-nowrap items-center justify-center gap-1">
              {t.num.map((nt, i) =>
                renderInnerTerm(
                  nt,
                  i,
                  sideName,
                  fusingAnimClass(nt.id),
                  parentHoverId,
                  hasBracketAncestor,
                  true,
                  t.id,
                ),
              )}
            </span>
            <span className="h-0.5 w-full rounded-full bg-[#303030]" />
            <span className="flex flex-nowrap items-center justify-center gap-1">
              {t.den.map((dt, i) =>
                renderInnerTerm(
                  dt,
                  i,
                  sideName,
                  fusingAnimClass(dt.id),
                  parentHoverId,
                  hasBracketAncestor,
                  true,
                  t.id,
                ),
              )}
            </span>
          </span>
        </span>
      );
    }
    return null;
  };

  const renderTerm = (
    t: Term,
    idx: number,
    sideName: SideName,
    sideTermsCount: number,
  ) => {
    const showSign = idx > 0;
    const fusingThis = isFusingTile(t.id);
    const shakeThis = snapErrorId === t.id;

    const renderTermTile = ({
      id,
      kind,
      dragTex,
      content,
      isFusing,
      style,
      extraClass = "",
    }: {
      id: string;
      kind: "const" | "x";
      dragTex: string;
      content: React.ReactNode;
      isFusing: boolean;
      style?: React.CSSProperties;
      extraClass?: string;
    }) => (
      <button
        key={id}
        type="button"
        onPointerDown={(e) =>
          startPointer(e, {
            kind: "term",
            fromSide: sideName,
            termId: id,
            tex: dragTex,
            tileColor: kind === "x" ? "#FF8B7B" : "#FBB04C",
          })
        }
        className={`${termTileClass(kind, showTileColors, isFusing)} ${fusingAnimClass(id)} ${revealId === id ? "anim-fuse-reveal" : ""} ${
          shakeThis ? "scale-95 opacity-70" : ""
        } ${extraClass}`}
        style={style}
      >
        {content}
        {isBurstAnchor(id) && <FusionBurst />}
        {tutorialTargets.has(id) && <TutorialCircle />}
      </button>
    );

    if (t.kind === "const") {
      const splitInfo = splitAnim[t.id];
      return renderTermTile({
        id: t.id,
        kind: "const",
        dragTex: fracToTex(t.value, false),
        content: <MathTex tex={fracToTex(t.value, showSign)} />,
        isFusing: fusingThis,
        extraClass: splitInfo ? "anim-split-piece" : "",
        style: splitInfo
          ? ({
              "--split-x": `${splitInfo.x}px`,
              "--split-d": `${splitInfo.d}ms`,
            } as React.CSSProperties)
          : undefined,
      });
    }

    if (t.kind === "x") {
      const splitInfo = splitAnim[t.id];
      const hasCoeffPill =
        sideTermsCount === 1 && !isOneF(t.coeff) && !isNegOneF(t.coeff);
      const coeffFusing =
        fusing !== null && fusing.type === "coeffx" && fusing.termId === t.id;

      if (hasCoeffPill) {
        return (
          <div
            key={t.id}
            className={`flex items-center transition-all duration-300 ease-out ${
              showTileColors ? "gap-1" : "gap-0"
            }`}
          >
            <button
              type="button"
              onPointerDown={(e) =>
                startPointer(e, {
                  kind: "multiplier",
                  fromSide: sideName,
                  termId: t.id,
                  tex: fracToTex(t.coeff, false),
                  tileColor: "#FBB04C",
                })
              }
              style={
                splitInfo
                  ? ({
                      "--split-x": "15px",
                      "--split-d": "0ms",
                    } as React.CSSProperties)
                  : undefined
              }
              className={`relative touch-none cursor-grab rounded-2xl text-3xl font-bold text-[#303030] transition-all duration-300 ease-out hover:ring-4 hover:ring-[#303030] active:cursor-grabbing sm:text-5xl ${
                showTileColors
                  ? "bg-[var(--tile-const)] px-3.5 py-2.5 sm:px-4 sm:py-3"
                  : "bg-transparent px-0.5 py-1 sm:px-1 sm:py-1.5"
              } ${coeffFusing ? "anim-fuse-right bg-[#7482C4]" : ""} ${
                splitInfo ? "anim-split-piece" : ""
              }`}
            >
              <MathTex tex={fracToTex(t.coeff, false)} />
              {tutorialTargets.has(`coeff:${t.id}`) && <TutorialCircle />}
            </button>
            <button
              type="button"
              onPointerDown={(e) =>
                startPointer(e, {
                  kind: "term",
                  fromSide: sideName,
                  termId: t.id,
                  tex: xToTex(t.coeff, false),
                  tileColor: "#FF8B7B",
                })
              }
              style={
                splitInfo
                  ? ({
                      "--split-x": "-15px",
                      "--split-d": "70ms",
                    } as React.CSSProperties)
                  : undefined
              }
              className={`relative touch-none cursor-grab rounded-2xl text-3xl font-bold text-[#303030] transition-all duration-300 ease-out hover:ring-4 hover:ring-[#303030] active:cursor-grabbing sm:text-5xl ${
                showTileColors
                  ? "px-4 py-2.5 sm:px-5 sm:py-3"
                  : "px-0.5 py-1 sm:px-1 sm:py-1.5"
              } ${
                fusingThis
                  ? "bg-[#7482C4]"
                  : showTileColors
                    ? "bg-[var(--tile-x)]"
                    : "bg-transparent"
              } ${fusingAnimClass(t.id)} ${revealId === t.id ? "anim-fuse-reveal" : ""} ${
                splitInfo ? "anim-split-piece" : ""
              }`}
            >
              <MathTex tex="x" />
              {isBurstAnchor(t.id) && <FusionBurst />}
              {tutorialTargets.has(t.id) && <TutorialCircle />}
            </button>
          </div>
        );
      }

      return renderTermTile({
        id: t.id,
        kind: "x",
        dragTex: xToTex(t.coeff, false),
        content: <MathTex tex={xToTex(t.coeff, showSign)} />,
        isFusing: fusingThis,
        extraClass: splitInfo ? "anim-split-piece" : "",
        style: splitInfo
          ? ({
              "--split-x": `${splitInfo.x}px`,
              "--split-d": `${splitInfo.d}ms`,
            } as React.CSSProperties)
          : undefined,
      });
    }

    if (t.kind === "fraction") {
      const denId = t.den[0]?.id ?? "";
      const denFusing = isFusingTile(denId);
      const fracSign = t.sign ?? 1;
      const showFracPrefix = fracSign === -1 || showSign;
      const fracHoverId = `whole:${t.id}`;
      const divHoverId = `div:${t.id}`;
      const isSimpleDenConst = t.den.length === 1 && t.den[0].kind === "const";
      const numDraggable =
        t.num.length === 1 &&
        (t.num[0].kind === "const" || t.num[0].kind === "x");
      const denCanSplit = canSplitDenominator(equation, sideName, t.id);

      // Single shared render path for pieces created by click-to-split, driven
      // solely by `splitPiece` on the AST Term (so animation, idle, Undo, Reset,
      // Swap, and chained moves can never drift apart).
      if (isSplitFractionTile(t)) {
        const firstNum = t.num[0];
        const firstDen = t.den[0];
        if (
          firstDen.kind !== "const" ||
          (firstNum.kind !== "const" && firstNum.kind !== "x")
        ) {
          return null;
        }
        const isXPiece = firstNum.kind === "x";
        const numFusing = isFusingTile(firstNum.id);
        const denPartFusing = isFusingTile(firstDen.id);
        const pieceFusing =
          isFusingTile(t.id) || numFusing || denPartFusing;
        const prefix = fracSign === -1 ? "-" : showSign ? "+" : "";
        const numTex =
          firstNum.kind === "x"
            ? xToTex(firstNum.coeff, false)
            : fracToTex(firstNum.value, false);
        const denTex = fracToTex(firstDen.value, false);
        const pieceTex = `${prefix}\\dfrac{${numTex}}{${denTex}}`;
        const splitStyle = splitAnim[t.id]
          ? ({
              "--split-x": `${splitAnim[t.id].x}px`,
              "--split-d": `${splitAnim[t.id].d}ms`,
            } as React.CSSProperties)
          : undefined;
        const activelyFusingParts = numFusing || denPartFusing;
        return renderTermTile({
          id: t.id,
          kind: isXPiece ? "x" : "const",
          dragTex: pieceTex,
          isFusing: pieceFusing,
          style: splitStyle,
          extraClass: `${activelyFusingParts ? "inline-flex items-center gap-1" : ""} ${
            splitAnim[t.id] ? "anim-split-piece" : ""
          }`,
          content: activelyFusingParts ? (
            <>
              {showFracPrefix && (
                <MathTex tex={fracSign === -1 ? "-" : "+"} />
              )}
              <span className="relative inline-flex flex-col items-center gap-1 text-[0.75em] leading-none">
                <span
                  className={`rounded-lg px-1 leading-none ${
                    numFusing ? "bg-[#7482C4]" : ""
                  } ${fusingAnimClass(firstNum.id)}`}
                >
                  <MathTex tex={numTex} />
                </span>
                <span className="h-[2px] w-full rounded-full bg-[#303030]" />
                <span
                  className={`rounded-lg px-1 leading-none ${
                    denPartFusing ? "bg-[#7482C4]" : ""
                  } ${fusingAnimClass(firstDen.id)}`}
                >
                  <MathTex tex={denTex} />
                </span>
              </span>
            </>
          ) : (
            <MathTex tex={pieceTex} />
          ),
        });
      }

      return (
        <div
          key={t.id}
          onPointerOver={(e) => {
            e.stopPropagation();
            // Only the innermost hovered tile may be outlined: inner fusion
            // tiles (data-ftile) manage their own hover and suppress this.
            const target = e.target as HTMLElement;
            if (!target.closest("[data-ftile]")) {
              setHoveredTarget(fracHoverId);
            }
          }}
          onPointerLeave={() => setHoveredTarget(null)}
          onPointerDown={(e) => {
            setHoveredTarget(fracHoverId);
            startPointer(e, {
              kind: "term",
              fromSide: sideName,
              termId: t.id,
              isGroup: true,
              tex: "",
              tileColor: "#FBB04C",
            });
          }}
          className={`relative inline-flex touch-none cursor-grab items-center rounded-3xl transition-all duration-300 ease-out active:cursor-grabbing ${
            showTileColors
              ? `gap-2 ${isFusingTile(t.id) ? "bg-[#7482C4]" : "bg-[#303030]/10"} p-3 sm:p-3.5`
              : "gap-1 bg-transparent p-1 sm:p-1.5"
          } ${fusingAnimClass(t.id)} ${
            hoveredTarget === fracHoverId ? "ring-4 ring-[#303030]" : ""
          } ${shakeThis ? "scale-95 opacity-70" : ""} ${
            splitAnim[t.id] ? "anim-split-piece" : ""
          }`}
          style={
            splitAnim[t.id]
              ? ({
                  "--split-x": `${splitAnim[t.id].x}px`,
                  "--split-d": `${splitAnim[t.id].d}ms`,
                } as React.CSSProperties)
              : undefined
          }
        >
          {showFracPrefix && (
            <span className="text-3xl font-black text-[#303030] sm:text-5xl">
              {fracSign === -1 ? "−" : "+"}
            </span>
          )}
          <div className="relative inline-flex flex-col items-center gap-2">
            <div className="flex flex-nowrap items-center justify-center gap-1.5 text-2xl font-bold sm:text-4xl">
              {numDraggable
                ? t.num.map((nt) => (
                    <button
                      key={nt.id}
                      type="button"
                      data-fid={nt.id}
                      data-ftile=""
                      onPointerOver={(e) => {
                        if (!isOwnHover(e)) return;
                        e.stopPropagation();
                        setHoveredTarget(`ftile:${nt.id}`);
                      }}
                      onPointerLeave={(e) => {
                        e.stopPropagation();
                        setHoveredTarget(fracHoverId);
                      }}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        startPointer(e, {
                          kind: "numterm",
                          fromSide: sideName,
                          fractionId: t.id,
                          termId: nt.id,
                          tex: "",
                          tileColor: "#FBB04C",
                        });
                      }}
                      className={`relative touch-none cursor-grab rounded-xl text-[#303030] transition-all duration-300 ease-out active:cursor-grabbing ${
                        showTileColors ? "px-3 py-1.5" : "px-1 py-0.5"
                      } ${
                        isFusingTile(nt.id)
                          ? "bg-[#7482C4]"
                          : showTileColors
                            ? nt.kind === "x"
                              ? "bg-[var(--tile-x)]"
                              : "bg-[var(--tile-const)]"
                            : "bg-transparent"
                      } ${fusingAnimClass(nt.id)} ${
                        revealId === nt.id ? "anim-fuse-reveal" : ""
                      } ${
                        fuseHoverRing(nt.id) ||
                        (hoveredTarget === `ftile:${nt.id}`
                          ? "ring-4 ring-[#303030]"
                          : "")
                      }`}
                    >
                      {nt.kind === "const" ? (
                        <MathTex tex={fracToTex(nt.value, false)} />
                      ) : nt.kind === "x" ? (
                        <MathTex tex={xToTex(nt.coeff, false)} />
                      ) : null}
                      {tutorialTargets.has(nt.id) && <TutorialCircle />}
                    </button>
                  ))
                : t.num.map((nt, i) =>
                    renderInnerTerm(
                      nt,
                      i,
                      sideName,
                      fusingAnimClass(nt.id),
                      fracHoverId,
                      false,
                      true,
                      t.id,
                    ),
                  )}
            </div>
            <div className="h-1 w-full rounded-full bg-[#303030]" />
            <button
              type="button"
              data-fid={isSimpleDenConst ? t.den[0].id : undefined}
              data-ftile=""
              onPointerOver={(e) => {
                if (!isOwnHover(e)) return;
                e.stopPropagation();
                setHoveredTarget(divHoverId);
              }}
              onPointerEnter={(e) => {
                e.stopPropagation();
                setHoveredTarget(divHoverId);
                if (denCanSplit) {
                  setSplitHint({ x: e.clientX, y: e.clientY });
                }
              }}
              onPointerMove={(e) => {
                if (denCanSplit) positionSplitBubble(e.clientX, e.clientY);
              }}
              onPointerLeave={(e) => {
                e.stopPropagation();
                setHoveredTarget(fracHoverId);
                setSplitHint(null);
              }}
              onPointerDown={(e) => {
                e.stopPropagation();
                setHoveredTarget(divHoverId);
                setSplitHint(null);
                startPointer(e, {
                  kind: "divisor",
                  fromSide: sideName,
                  fractionId: t.id,
                  isGroup: !isSimpleDenConst,
                  tex: "",
                  tileColor: "#FBB04C",
                });
              }}
              className={`relative touch-none flex ${
                denCanSplit ? "cursor-pointer" : "cursor-grab"
              } flex-nowrap items-center justify-center rounded-2xl text-2xl font-bold text-[#303030] transition-all duration-300 ease-out ${
                denCanSplit ? "" : "active:cursor-grabbing"
              } sm:text-4xl ${
                isSimpleDenConst
                  ? `${showTileColors ? "gap-1.5 px-4 py-2 sm:px-5 sm:py-2.5" : "gap-0.5 px-1 py-0.5 sm:px-1.5 sm:py-1"} ${
                      denFusing
                        ? "bg-[#7482C4]"
                        : showTileColors
                          ? "bg-[var(--tile-const)]"
                          : "bg-transparent"
                    } ${fusingAnimClass(denId)}`
                  : t.den.length === 1 &&
                      t.den[0].kind === "bracket" &&
                      !t.den[0].product &&
                      isOneF(bracketFactor(t.den[0]))
                    ? "gap-0 bg-transparent p-0"
                    : `${showTileColors ? "gap-1.5 bg-[#303030]/10 px-3 py-2" : "gap-0.5 bg-transparent px-1 py-0.5"}`
              } ${
                fuseHoverRing(isSimpleDenConst ? t.den[0].id : "") ||
                (hoveredTarget === divHoverId &&
                !(
                  t.den.length === 1 &&
                  t.den[0].kind === "bracket" &&
                  !t.den[0].product &&
                  isOneF(bracketFactor(t.den[0]))
                )
                  ? "ring-4 ring-[#303030]"
                  : "")
              }`}
            >
              {isSimpleDenConst && t.den[0].kind === "const" ? (
                <MathTex tex={fracToTex(t.den[0].value, false)} />
              ) : (
                t.den.map((dt, i) =>
                  renderInnerTerm(
                    dt,
                    i,
                    sideName,
                    fusingAnimClass(dt.id),
                    divHoverId,
                    false,
                    true,
                    t.id,
                  ),
                )
              )}
              {tutorialTargets.has(
                isSimpleDenConst ? t.den[0].id : `div:${t.id}`,
              ) && <TutorialCircle />}
            </button>
            {isBurstAnchor(t.id) && <FusionBurst />}
          </div>
        </div>
      );
    }

    // Product bracket (e.g. 2(x+1)(x+3) or (x+1)(x+2)): render each factor
    // as a normal periwinkle bracket with NO wrapper border, wrapper parens, or ×.
    if (t.product) {
      const isPlainNegOne =
        t.factors.length === 1 && isNegOneF(t.factors[0].value);
      const isPlainOne = t.factors.length === 1 && isOneF(t.factors[0].value);
      const visibleFactors = !isPlainNegOne && !isPlainOne ? t.factors : [];
      return (
        <div
          key={t.id}
          data-bracket-id={t.id}
          className={`flex flex-nowrap items-center text-2xl font-bold transition-all duration-300 ease-out sm:text-4xl ${
            showTileColors ? "gap-1.5" : "gap-0.5"
          } ${shakeThis ? "scale-95 opacity-70" : ""}`}
        >
          {(isPlainNegOne || (isPlainOne && showSign)) && (
            <button
              type="button"
              data-ftile=""
              onPointerOver={(e) => {
                if (!isOwnHover(e)) return;
                e.stopPropagation();
                setHoveredTarget(`mult:${t.factors[0].id}`);
              }}
              onPointerLeave={(e) => {
                e.stopPropagation();
                setHoveredTarget(null);
              }}
              onPointerDown={(e) => {
                e.stopPropagation();
                setHoveredTarget(`mult:${t.factors[0].id}`);
                startPointer(e, {
                  kind: "multiplier",
                  fromSide: sideName,
                  termId: t.id,
                  bracketId: t.id,
                  tex: isPlainNegOne ? "-" : "+",
                  tileColor: "#FBB04C",
                });
              }}
              className={`relative touch-none cursor-grab rounded-xl px-2 py-1 text-3xl font-black text-[#303030] transition-all sm:text-5xl ${
                hoveredTarget === `mult:${t.factors[0].id}`
                  ? "ring-4 ring-[#303030]"
                  : ""
              }`}
            >
              {isPlainNegOne ? "−" : "+"}
            </button>
          )}
          {visibleFactors.map((f, fIdx) => {
            const multHoverId = `mult:${f.id}`;
            const fFusing = isFusingTile(f.id);
            return (
              <button
                key={f.id}
                type="button"
                data-fid={f.id}
                data-ftile=""
                onPointerOver={(e) => {
                  if (!isOwnHover(e)) return;
                  e.stopPropagation();
                  setHoveredTarget(multHoverId);
                }}
                onPointerLeave={(e) => {
                  e.stopPropagation();
                  setHoveredTarget(null);
                }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setHoveredTarget(multHoverId);
                  startPointer(e, {
                    kind: "multiplier",
                    fromSide: sideName,
                    termId: t.id,
                    bracketId: t.id,
                    factorId: f.id,
                    tex: fracToTex(f.value, fIdx === 0 && showSign),
                    tileColor: "#FBB04C",
                  });
                }}
                className={`relative touch-none cursor-grab rounded-2xl text-3xl font-bold text-[#303030] transition-all duration-300 ease-out active:cursor-grabbing sm:text-5xl ${
                  showTileColors
                    ? "px-3.5 py-2.5 sm:px-4 sm:py-3"
                    : "px-0.5 py-1 sm:px-1 sm:py-1.5"
                } ${
                  fFusing
                    ? "bg-[#7482C4]"
                    : showTileColors
                      ? "bg-[var(--tile-const)]"
                      : "bg-transparent"
                } ${fusingAnimClass(f.id)} ${
                  revealId === f.id ? "anim-fuse-reveal" : ""
                } ${
                  fuseHoverRing(f.id) ||
                  (hoveredTarget === multHoverId ? "ring-4 ring-[#303030]" : "")
                }`}
              >
                <MathTex tex={fracToTex(f.value, fIdx === 0 && showSign)} />
                {isBurstAnchor(f.id) && <FusionBurst />}
              </button>
            );
          })}
          {t.inner.map((factorT, i) =>
            renderInnerTerm(
              factorT,
              i,
              sideName,
              fusingAnimClass(factorT.id),
              undefined,
              false,
              false,
              undefined,
              undefined,
              true,
            ),
          )}
        </div>
      );
    }

    // Bracket term: outer touchable outline (whole term), factors (multiplier), blue bracket (bracket-only)
    const isPlainNegOne =
      t.factors.length === 1 && isNegOneF(t.factors[0].value);
    const isPlainOne = t.factors.length === 1 && isOneF(t.factors[0].value);
    const visibleFactors = !isPlainNegOne && !isPlainOne ? t.factors : [];
    const wholeHoverId = `whole:${t.id}`;
    const bracketHoverId = `bracket:${t.id}`;
    const bracketSplitInfo = splitAnim[t.id];

    return (
      <div
        key={t.id}
        onPointerOver={(e) => {
          e.stopPropagation();
          const target = e.target as HTMLElement;
          if (!target.closest("[data-ftile]")) {
            setHoveredTarget(wholeHoverId);
          }
        }}
        onPointerLeave={() => setHoveredTarget(null)}
        onPointerDown={(e) => {
          setHoveredTarget(wholeHoverId);
          startPointer(e, {
            kind: "term",
            fromSide: sideName,
            termId: t.id,
            isGroup: true,
            tex: "(\\dots)",
            tileColor: "#7482C4",
          });
        }}
        className={`touch-none flex cursor-grab items-center rounded-3xl transition-all duration-300 ease-out active:cursor-grabbing ${
          showTileColors
            ? "gap-1.5 bg-[#303030]/10 p-3 sm:p-3.5"
            : "gap-0.5 bg-transparent p-1 sm:p-1.5"
        } ${
          hoveredTarget === wholeHoverId ? "ring-4 ring-[#303030]" : ""
        } ${shakeThis ? "scale-95 opacity-70" : ""}`}
      >
        {(isPlainNegOne || (isPlainOne && showSign)) && (
          <button
            type="button"
            data-ftile=""
            onPointerOver={(e) => {
              if (!isOwnHover(e)) return;
              e.stopPropagation();
              setHoveredTarget(`mult:${t.factors[0].id}`);
            }}
            onPointerLeave={(e) => {
              e.stopPropagation();
              setHoveredTarget(wholeHoverId);
            }}
            onPointerDown={(e) => {
              e.stopPropagation();
              setHoveredTarget(`mult:${t.factors[0].id}`);
              startPointer(e, {
                kind: "multiplier",
                fromSide: sideName,
                termId: t.id,
                bracketId: t.id,
                tex: isPlainNegOne ? "-" : "+",
                tileColor: "#FBB04C",
              });
            }}
            className={`relative touch-none cursor-grab rounded-xl px-2 py-1 text-3xl font-black text-[#303030] transition-all sm:text-5xl ${
              hoveredTarget === `mult:${t.factors[0].id}`
                ? "ring-4 ring-[#303030]"
                : ""
            }`}
          >
            {isPlainNegOne ? "−" : "+"}
            {tutorialTargets.has(t.factors[0].id) && <TutorialCircle />}
          </button>
        )}
        {visibleFactors.map((f, fIdx) => {
          const multHoverId = `mult:${f.id}`;
          const fFusing = isFusingTile(f.id);
          return (
            <div
              key={f.id}
              style={
                bracketSplitInfo
                  ? ({
                      "--split-x": "15px",
                      "--split-d": "0ms",
                    } as React.CSSProperties)
                  : undefined
              }
              className={`flex items-center gap-1.5 ${
                bracketSplitInfo ? "anim-split-piece" : ""
              }`}
            >
              {fIdx > 0 && (
                <span className="text-2xl font-black text-[#303030] sm:text-3xl">
                  ×
                </span>
              )}
              <button
                type="button"
                data-fid={f.id}
                data-ftile=""
                onPointerOver={(e) => {
                  if (!isOwnHover(e)) return;
                  e.stopPropagation();
                  setHoveredTarget(multHoverId);
                }}
                onPointerLeave={(e) => {
                  e.stopPropagation();
                  setHoveredTarget(wholeHoverId);
                }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setHoveredTarget(multHoverId);
                  startPointer(e, {
                    kind: "multiplier",
                    fromSide: sideName,
                    termId: t.id,
                    bracketId: t.id,
                    factorId: f.id,
                    tex: fracToTex(f.value, fIdx === 0 && showSign),
                    tileColor: "#FBB04C",
                  });
                }}
                className={`relative touch-none cursor-grab rounded-2xl text-3xl font-bold text-[#303030] transition-all duration-300 ease-out active:cursor-grabbing sm:text-5xl ${
                  showTileColors
                    ? "px-3.5 py-2.5 sm:px-4 sm:py-3"
                    : "px-0.5 py-1 sm:px-1 sm:py-1.5"
                } ${
                  fFusing
                    ? "bg-[#7482C4]"
                    : showTileColors
                      ? "bg-[var(--tile-const)]"
                      : "bg-transparent"
                } ${fusingAnimClass(f.id)} ${
                  revealId === f.id ? "anim-fuse-reveal" : ""
                } ${
                  fuseHoverRing(f.id) ||
                  (hoveredTarget === multHoverId ? "ring-4 ring-[#303030]" : "")
                }`}
              >
                <MathTex tex={fracToTex(f.value, fIdx === 0 && showSign)} />
                {isBurstAnchor(f.id) && <FusionBurst />}
                {tutorialTargets.has(f.id) && <TutorialCircle />}
              </button>
            </div>
          );
        })}

        <div
          data-bracket-id={t.id}
          data-ftile=""
          style={
            bracketSplitInfo
              ? ({
                  "--split-x": "-15px",
                  "--split-d": "70ms",
                } as React.CSSProperties)
              : undefined
          }
          onPointerOver={(e) => {
            if (!isOwnHover(e)) return;
            e.stopPropagation();
            setHoveredTarget(bracketHoverId);
          }}
          onPointerLeave={(e) => {
            e.stopPropagation();
            setHoveredTarget(wholeHoverId);
          }}
          onPointerDown={(e) => {
            e.stopPropagation();
            setHoveredTarget(bracketHoverId);
            startPointer(e, {
              kind: "bracket-only",
              fromSide: sideName,
              termId: t.id,
              bracketId: t.id,
              tex: "(x)",
              tileColor: "#7482C4",
            });
          }}
          className={`touch-none flex cursor-grab items-center rounded-2xl text-2xl font-bold text-[#303030] transition-all duration-300 ease-out active:cursor-grabbing sm:text-4xl ${
            showTileColors
              ? "gap-1.5 bg-[var(--tile-bracket)] px-3 py-2 sm:px-4 sm:py-2.5"
              : "gap-0.5 bg-transparent px-1 py-0.5 sm:px-1.5 sm:py-1"
          } ${bracketSplitInfo ? "anim-split-piece" : ""} ${hoveredTarget === bracketHoverId ? "ring-4 ring-[#303030]" : ""}`}
        >
          <MathTex tex="(" />
          {t.inner.map((innerT, i) =>
            renderInnerTerm(
              innerT,
              i,
              sideName,
              fusingAnimClass(innerT.id),
              bracketHoverId,
              true,
              false,
              undefined,
              t.id,
            ),
          )}
          <MathTex tex=")" />
        </div>
      </div>
    );
  };

  const fuseHoverRing = (id: string) =>
    drag?.fusionHover?.candidate && drag.fusionHover.targetId === id
      ? "ring-4 ring-[#7482C4] ring-offset-2 ring-offset-[#F9EFE3]"
      : "";

  // Position the "Click to split" bubble next to the cursor, clamped on-screen.
  const positionSplitBubble = (x: number, y: number) => {
    const el = splitBubbleRef.current;
    if (!el) return;
    const w = el.offsetWidth || 170;
    const h = el.offsetHeight || 64;
    el.style.left = `${Math.min(Math.max(8, x + 14), window.innerWidth - w - 8)}px`;
    el.style.top = `${Math.min(Math.max(8, y - h - 12), window.innerHeight - h - 8)}px`;
  };

  const renderSide = (
    side: Side,
    sideName: SideName,
    previewHighlight?: Set<string>,
  ) => {
    return (
      <div
        className={`flex flex-nowrap items-center justify-center whitespace-nowrap transition-all duration-300 ease-out ${
          showTileColors ? "gap-2 sm:gap-3" : "gap-1 sm:gap-1.5"
        }`}
      >
        {side.terms.map((t, i) => {
          const isNew = previewHighlight && !previewHighlight.has(t.id);
          return (
            <div
              key={t.id}
              data-fid={t.id}
              className={
                isNew || fuseHoverRing(t.id)
                  ? "rounded-2xl ring-4 ring-[#7482C4] ring-offset-2 ring-offset-[#F9EFE3]"
                  : ""
              }
            >
              {renderTerm(t, i, sideName, side.terms.length)}
            </div>
          );
        })}
      </div>
    );
  };

  const dragPreviewOutcome =
    drag?.isDragging && !drag.fusionHover?.candidate
      ? computeDropOutcome(equation, drag)
      : null;
  const isIllegalHover = dragPreviewOutcome !== null && !dragPreviewOutcome.ok;
  const displayedEquation = dragPreviewOutcome?.ok
    ? dragPreviewOutcome.state
    : equation;
  const existingIds = dragPreviewOutcome?.ok
    ? collectEquationIds(equation)
    : undefined;
  const activeWarning = isIllegalHover ? dragPreviewOutcome.reason : warning;
  const ghostVisible =
    drag?.isDragging === true &&
    dragPreviewOutcome?.ok !== true &&
    !drag?.fusionHover?.candidate;

  useLayoutEffect(() => {
    const updateArrow = () => {
      const destTarget =
        showTutorialCircle && tutorialStage && "destTarget" in tutorialStage
          ? tutorialStage.destTarget
          : undefined;
      const wrapEl = eqContainerRef.current;
      if (!destTarget || !wrapEl) {
        setTutorialArrow(null);
        return;
      }
      const srcEl = wrapEl.querySelector<HTMLElement>(
        '[data-tutorial-source="true"]',
      );
      if (!srcEl) {
        setTutorialArrow(null);
        return;
      }
      const wrapRect = wrapEl.getBoundingClientRect();
      const srcRect = srcEl.getBoundingClientRect();
      const sx = srcRect.left - wrapRect.left + srcRect.width / 2;
      const sy = srcRect.bottom - wrapRect.top + 4;

      let ex = sx;
      let ey = sy;
      if (destTarget.kind === "across") {
        const eqEl = equalsRef.current;
        if (!eqEl) {
          setTutorialArrow(null);
          return;
        }
        const eqRect = eqEl.getBoundingClientRect();
        ex =
          (destTarget.toSide === "right"
            ? eqRect.right + 20
            : eqRect.left - 20) - wrapRect.left;
        ey = eqRect.bottom - wrapRect.top + 6;
      } else {
        const brEl = wrapEl.querySelector<HTMLElement>(
          `[data-bracket-id="${destTarget.bracketId}"]`,
        );
        if (!brEl) {
          setTutorialArrow(null);
          return;
        }
        const brRect = brEl.getBoundingClientRect();
        ex = brRect.left - wrapRect.left + brRect.width * 0.35;
        ey = brRect.bottom - wrapRect.top + 6;
      }

      const cx = (sx + ex) / 2;
      const arcDrop = Math.min(72, Math.max(38, Math.abs(ex - sx) * 0.28));
      const cy = Math.max(sy, ey) + arcDrop;
      const d = `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`;

      const angle = Math.atan2(ey - cy, ex - cx);
      const wing = 14;
      const x1 = ex + wing * Math.cos(angle + Math.PI - 0.55);
      const y1 = ey + wing * Math.sin(angle + Math.PI - 0.55);
      const x2 = ex + wing * Math.cos(angle + Math.PI + 0.55);
      const y2 = ey + wing * Math.sin(angle + Math.PI + 0.55);
      const headPoints = `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${ex.toFixed(1)} ${ey.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
      setTutorialArrow({ d, headPoints });
    };

    updateArrow();
    const raf = window.requestAnimationFrame(updateArrow);
    const rowEl = eqRowRef.current;
    const ro =
      typeof ResizeObserver !== "undefined" && rowEl
        ? new ResizeObserver(updateArrow)
        : null;
    if (ro && rowEl) ro.observe(rowEl);
    rowEl?.addEventListener("transitionend", updateArrow);
    window.addEventListener("resize", updateArrow);
    return () => {
      window.cancelAnimationFrame(raf);
      ro?.disconnect();
      rowEl?.removeEventListener("transitionend", updateArrow);
      window.removeEventListener("resize", updateArrow);
    };
  }, [showTutorialCircle, tutorialStage, equation, eqScale, showTileColors]);

  // Anchor the equation's vertical centre at 50vh (the SOLVED sign's centre).
  // Recomputed whenever the equation box or the space above it changes.
  useLayoutEffect(() => {
    const recalc = () => {
      const eqEl = eqContainerRef.current;
      const mainEl = mainRef.current;
      if (!eqEl || !mainEl) return;
      const eqH = eqEl.getBoundingClientRect().height;
      const padTop = parseFloat(getComputedStyle(mainEl).paddingTop) || 0;
      const contentTop =
        mainEl.getBoundingClientRect().top + window.scrollY + padTop;
      const targetTop = window.innerHeight / 2 - eqH / 2;
      const offset = Math.max(0, targetTop - contentTop);
      setEqOffset(offset);
      const topEl = topAreaRef.current;
      if (topEl) {
        // Counter sits 32px above the equation and is ~24px tall; hide it
        // rather than let it overlap the restriction notice on short screens.
        const counterTop = contentTop + offset - 32 - 24;
        const topBottom = topEl.getBoundingClientRect().bottom + window.scrollY;
        setCounterClear(showSolvedBanner || counterTop >= topBottom + 4);
      }
    };
    recalc();
    let raf = 0;
    if (!eqOffsetReady) {
      raf = window.requestAnimationFrame(() => setEqOffsetReady(true));
    }
    window.addEventListener("resize", recalc);
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", recalc);
    };
  }, [
    displayedEquation,
    eqScale,
    mode,
    customInitial,
    warning,
    showSolvedBanner,
    eqOffsetReady,
  ]);

  useLayoutEffect(() => {
    if (mode === "custom" && customInitial === null) return;
    const recalc = () => {
      const container = eqContainerRef.current;
      const row = eqRowRef.current;
      if (!container || !row) return;
      const avail = container.clientWidth - 16;
      const natural = row.scrollWidth;
      setEqScale(computeEquationScale(avail, natural));
    };
    recalc();
    window.addEventListener("resize", recalc);
    return () => window.removeEventListener("resize", recalc);
  }, [displayedEquation, mode, customInitial, showTileColors]);

  return (
    <div
      className={`flex w-full select-none flex-col items-center justify-between bg-[#F9EFE3] px-4 text-[#303030] sm:px-8 ${
        blankMode ? "h-screen overflow-hidden pt-6 pb-4" : "min-h-screen py-6"
      }`}
    >
      {/* Top header + status slot */}
      <div
        ref={topAreaRef}
        className="relative z-[2] flex w-full max-w-5xl flex-col items-center gap-3"
      >
        <header className="flex w-full flex-wrap items-center justify-between gap-x-6 gap-y-2 bg-[#F9EFE3]">
          <div className="flex flex-wrap items-center gap-5">
            <button
              type="button"
              disabled={swapping}
              onClick={() => switchMode("levels")}
              className={`cursor-pointer py-1.5 text-sm font-bold text-[#303030] disabled:cursor-not-allowed disabled:opacity-50 ${
                mode === "levels"
                  ? "underline decoration-2 underline-offset-4"
                  : "opacity-70 hover:opacity-100"
              }`}
            >
              Levels
            </button>
            <button
              type="button"
              disabled={swapping}
              onClick={() => switchMode("custom")}
              className={`cursor-pointer py-1.5 text-sm font-bold text-[#303030] disabled:cursor-not-allowed disabled:opacity-50 ${
                mode === "custom"
                  ? "underline decoration-2 underline-offset-4"
                  : "opacity-70 hover:opacity-100"
              }`}
            >
              Write your own equation
            </button>
            <button
              type="button"
              disabled={swapping}
              onClick={() => switchMode("tutorial")}
              className={`cursor-pointer py-1.5 text-sm font-bold text-[#303030] disabled:cursor-not-allowed disabled:opacity-50 ${
                mode === "tutorial"
                  ? "underline decoration-2 underline-offset-4"
                  : "opacity-70 hover:opacity-100"
              }`}
            >
              Tutorial
            </button>
            <button
              type="button"
              disabled={swapping}
              onClick={() => switchMode("chat")}
              className={`cursor-pointer py-1.5 text-sm font-bold text-[#303030] disabled:cursor-not-allowed disabled:opacity-50 ${
                mode === "chat"
                  ? "underline decoration-2 underline-offset-4"
                  : "opacity-70 hover:opacity-100"
              }`}
            >
              Chat
            </button>
            <button
              type="button"
              disabled={swapping}
              onClick={() => switchMode("sandbox")}
              className={`cursor-pointer py-1.5 text-sm font-bold text-[#303030] disabled:cursor-not-allowed disabled:opacity-50 ${
                mode === "sandbox"
                  ? "underline decoration-2 underline-offset-4"
                  : "opacity-70 hover:opacity-100"
              }`}
            >
              Sandbox
            </button>
          </div>

          {!blankMode && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={history.length === 0 || swapping || splitting}
                onClick={handleUndo}
                className="cursor-pointer bg-transparent px-3 py-2 text-sm font-bold text-[#303030] transition-transform duration-150 ease-in hover:scale-105 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:scale-100"
              >
                Undo
              </button>
              <button
                type="button"
                disabled={swapping || splitting}
                onClick={handleReset}
                className="cursor-pointer bg-transparent px-3 py-2 text-sm font-bold text-[#303030] transition-transform duration-150 ease-in hover:scale-105 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:scale-100"
              >
                Reset
              </button>
              <button
                type="button"
                disabled={swapping}
                onClick={() => setMuted((m) => !m)}
                aria-pressed={muted}
                className="cursor-pointer bg-transparent px-3 py-2 text-sm font-bold text-[#303030] transition-transform duration-150 ease-in hover:scale-105 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:scale-100"
              >
                {muted ? "Unmute" : "Mute"}
              </button>
              <button
                type="button"
                disabled={swapping}
                onClick={() => setShowTileColors((c) => !c)}
                aria-pressed={!showTileColors}
                aria-label={
                  showTileColors ? "Hide tile colours" : "Show tile colours"
                }
                title={
                  showTileColors ? "Hide tile colours" : "Show tile colours"
                }
                className={`cursor-pointer bg-transparent p-2 text-[#303030] transition-all duration-150 ease-in hover:scale-105 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:scale-100 ${
                  showTileColors ? "opacity-100" : "opacity-45"
                }`}
              >
                <svg
                  aria-hidden="true"
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill={showTileColors ? "currentColor" : "none"}
                  stroke="currentColor"
                  strokeWidth="2.25"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect x="4" y="4" width="16" height="16" rx="4" />
                  {!showTileColors && <path d="M4 20 20 4" />}
                </svg>
              </button>
              <button
                type="button"
                ref={settingsBtnRef}
                disabled={swapping}
                onClick={() => {
                  if (settingsOpen) {
                    setSettingsOpen(false);
                    return;
                  }
                  const rect = settingsBtnRef.current?.getBoundingClientRect();
                  if (rect) {
                    setSettingsPos({
                      top: Math.min(rect.bottom + 8, window.innerHeight - 280),
                      right: window.innerWidth - rect.right,
                    });
                  }
                  setSettingsOpen(true);
                }}
                aria-label="Equation colours"
                title="Equation colours"
                aria-expanded={settingsOpen}
                className="cursor-pointer bg-transparent p-2 text-[#303030] transition-transform duration-150 ease-in hover:scale-105 hover:rotate-40 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:scale-100"
              >
                <svg
                  aria-hidden="true"
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                </svg>
              </button>
            </div>
          )}
        </header>

        {!blankMode && (
          <div className="flex min-h-10 flex-wrap items-center justify-center gap-3">
            {equation.restrictions.length > 0 && (() => {
              const xVals = equation.restrictions
                .filter((r) => r.startsWith("x ≠ "))
                .map((r) => r.slice(4));
              const others = equation.restrictions.filter(
                (r) => !r.startsWith("x ≠ "),
              );
              const badges =
                xVals.length > 0
                  ? [`x ≠ ${xVals.join(", ")}`, ...others]
                  : others;
              return badges.map((r) => (
                <span
                  key={r}
                  className="rounded-xl bg-[#303030] px-3.5 py-2.5 text-xl font-bold text-[#F9EFE3]"
                >
                  {r}
                </span>
              ));
            })()}
            {activeWarning && (
              <div className="rounded-xl bg-[#FF8B7B] px-4 py-2 text-sm font-bold text-[#303030]">
                {activeWarning}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Center of attention: chat OR sandbox OR input screen OR live equation */}
      {mode === "sandbox" ? (
        <main className="relative z-[1] -mx-4 -mb-4 flex min-h-0 w-[calc(100%+2rem)] flex-1 flex-col overflow-hidden pt-2 sm:-mx-8 sm:w-[calc(100%+4rem)]">
          <Sandbox />
        </main>
      ) : mode === "chat" ? (
        <main className="relative z-[2] flex min-h-0 w-full max-w-5xl flex-1 flex-col overflow-hidden pt-2">
          <ChatCustomLayout
            messages={chatMessages}
            onSend={handleChatSend}
            assistantAvatar={<PixelCat className="h-9 w-11" />}
            emptyTitle="Chat"
            emptySubtitle="Send a message to test the chat."
          />
        </main>
      ) : mode === "custom" && customInitial === null ? (
        <main className="flex w-full max-w-xl flex-col items-center justify-center gap-5 py-6">
          <div className="text-4xl font-bold text-[#303030]">
            LET'S GET INTO IT
          </div>
          <MathLiveInput
            value={customLatex}
            onChange={(nextLatex) => {
              setCustomLatex(nextLatex);
              if (customError) setCustomError(null);
            }}
            onSubmit={handleStartCustom}
          />
          {customError && (
            <div className="rounded-xl bg-[#FF8B7B] px-4 py-2 text-center text-sm font-bold text-[#303030]">
              {customError}
            </div>
          )}

          <button
            type="button"
            onClick={handleStartCustom}
            className="cursor-pointer rounded-xl bg-[#303030] px-8 py-3 text-base font-extrabold text-[#F9EFE3] transition-transform duration-150 ease-in hover:scale-105"
          >
            Start
          </button>
        </main>
      ) : (
        <main
          ref={mainRef}
          className="relative z-[2] flex w-full max-w-5xl flex-1 flex-col items-center justify-start py-6"
        >
          <div
            className={`relative w-full ${
              eqOffsetReady
                ? "transition-[margin-top] duration-200"
                : "invisible"
            }`}
            style={{ marginTop: eqOffset }}
          >
            {!showSolvedBanner && counterClear && (
              <div
                ref={counterRef}
                className={`pointer-events-none absolute bottom-full left-1/2 z-10 mb-8 flex -translate-x-1/2 items-center gap-4 whitespace-nowrap text-sm font-bold text-[#303030] transition-all duration-150 ${
                  swapping ? "invisible opacity-0" : "opacity-100"
                }`}
              >
                <span>Moves: {stats.moves}</span>
                {stats.bestCombo >= 2 && (
                  <span>Best combo: x{stats.bestCombo}</span>
                )}
              </div>
            )}
            <div
              ref={eqContainerRef}
              className={`flex w-full items-center justify-center rounded-3xl px-2 py-4 transition-all duration-200 ${
                swapping ? "overflow-visible" : "overflow-hidden"
              } ${isIllegalHover ? "ring-4 ring-inset ring-[#FF8B7B]" : ""}`}
            >
              <div
                ref={eqRowRef}
                style={
                  {
                    transform: `scale(${eqScale})`,
                    transformOrigin: "center center",
                    "--swap-dx": `${swapVars.dx}px`,
                    "--swap-dy": `${swapVars.dy}px`,
                  } as React.CSSProperties
                }
                className="inline-flex flex-nowrap items-center justify-center gap-4 whitespace-nowrap transition-transform duration-150 sm:gap-8"
              >
                <div
                  ref={leftSideRef}
                  className={swapping ? "anim-swap-over" : ""}
                >
                  {renderSide(displayedEquation.left, "left", existingIds)}
                </div>

                <div
                  ref={equalsRef}
                  className={`px-2 text-4xl font-black text-[#303030] sm:text-6xl ${
                    swapping ? "anim-swap-eq" : ""
                  }`}
                >
                  =
                </div>

                <div
                  ref={rightSideRef}
                  className={swapping ? "anim-swap-under" : ""}
                >
                  {renderSide(displayedEquation.right, "right", existingIds)}
                </div>
              </div>
            </div>
            {tutorialArrow && (
              <svg
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-[20] h-full w-full overflow-visible"
              >
                <path
                  d={tutorialArrow.d}
                  fill="none"
                  stroke="#FF8B7B"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeDasharray="10 8"
                  className="anim-tutorial-arrow"
                />
                <path
                  d={tutorialArrow.headPoints}
                  fill="none"
                  stroke="#FF8B7B"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}
          </div>

          <div className="mt-8 flex items-center justify-center gap-4">
            <button
              type="button"
              onClick={handleSwapSides}
              disabled={
                drag?.isDragging || fusing !== null || swapping || fusionPending
              }
              aria-label="Swap sides"
              title="Swap sides"
              className="relative cursor-pointer bg-transparent p-3 text-[#303030] transition-all duration-150 ease-in hover:scale-105 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:scale-100"
              style={{
                opacity: swapping ? 0 : undefined,
                visibility: swapping ? "hidden" : undefined,
              }}
            >
              <svg
                aria-hidden="true"
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.25"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M8 3 4 7l4 4" />
                <path d="M4 7h16" />
                <path d="m16 21 4-4-4-4" />
                <path d="M20 17H4" />
              </svg>
              {tutorialTargets.has("__swap__") && <TutorialCircle />}
            </button>

            <button
              type="button"
              onClick={handleNegateSides}
              disabled={
                drag?.isDragging || fusing !== null || swapping || fusionPending
              }
              aria-label="Multiply both sides by -1"
              title="Multiply both sides by −1"
              className="relative cursor-pointer bg-transparent p-3 text-lg font-black text-[#303030] transition-all duration-150 ease-in hover:scale-105 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:scale-100"
              style={{
                opacity: swapping ? 0 : undefined,
                visibility: swapping ? "hidden" : undefined,
              }}
            >
              ×(−1)
              {tutorialTargets.has("__negate__") && <TutorialCircle />}
            </button>
          </div>

          {mode === "tutorial" && tutorialStage && (
            <div className="mt-5 flex max-w-lg items-end gap-3 px-2">
              <PixelCat className="h-16 w-20 shrink-0 sm:h-20 sm:w-24" />
              <div className="flex flex-1 flex-col gap-2 rounded-2xl border-2 border-[#303030] bg-[#FFF8F0] px-4 py-3 text-[#303030]">
                <p className="text-sm font-bold leading-snug sm:text-base">
                  {damianAnswer ?? tutorialStage.text}
                </p>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-bold text-[#303030]/60">
                    Damian
                  </span>
                  {tutorialFusionIntro === "showing" ? (
                    <button
                      type="button"
                      onClick={() => setTutorialFusionIntro("dismissed")}
                      className="cursor-pointer rounded-xl bg-[#303030] px-3 py-1 text-xs font-bold text-[#F9EFE3] transition-transform duration-150 hover:scale-105"
                    >
                      Got it
                    </button>
                  ) : tutorialStage.targetIds.length > 0 ? (
                    <span className="rounded-lg bg-[#FBB04C] px-2.5 py-0.5 text-xs font-extrabold text-[#303030]">
                      Your turn!
                    </span>
                  ) : null}
                </div>
                <form
                  className="flex items-center gap-2 border-t border-[#303030]/15 pt-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const msg = replyDraft.trim();
                    if (!msg) return;
                    setDamianAnswer(
                      `Purr-fect! You said "${msg}". (test reply)`,
                    );
                    setReplyDraft("");
                  }}
                >
                  <input
                    type="text"
                    value={replyDraft}
                    onChange={(e) => setReplyDraft(e.target.value)}
                    placeholder="Reply"
                    className="min-w-0 flex-1 bg-transparent px-1 py-1 text-xs font-bold text-[#303030] placeholder:text-[#303030]/50 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="cursor-pointer text-xs font-extrabold text-[#303030] underline-offset-2 transition-colors hover:text-[#7482C4] hover:underline"
                  >
                    Send
                  </button>
                </form>
              </div>
            </div>
          )}

          {showSolvedBanner && solvedResult && (
            <div
              className={`mt-8 flex flex-col items-center justify-center gap-4 rounded-2xl px-6 py-4 text-[#303030] transition-all duration-150 ${
                swapping ? "invisible opacity-0" : "opacity-100"
              }`}
            >
              {solvedResult.xSide === "left" && !solvedResult.negativeX ? (
                <span className="flex items-center gap-2 text-xl font-extrabold sm:text-2xl">
                  <span>Solved:</span>
                  <MathTex
                    tex={`x = ${fracToTex(solvedResult.value, false)}`}
                  />
                </span>
              ) : solvedResult.negativeX && solvedResult.xSide === "right" ? (
                <div className="flex flex-col items-center text-center">
                  <span className="text-base font-extrabold sm:text-lg">
                    Correct... but it's backwards and negative.
                  </span>
                  <span className="text-xs font-semibold opacity-80 sm:text-sm">
                    "By an unwritten rule, x likes to go first. It's much
                    cleaner when the whole equation is positive. Try ×(−1) and
                    Swap!"
                  </span>
                </div>
              ) : solvedResult.negativeX ? (
                <div className="flex flex-col items-center text-center">
                  <span className="text-base font-extrabold sm:text-lg">
                    Correct... but you left x negative.
                  </span>
                  <span className="text-xs font-semibold opacity-80 sm:text-sm">
                    "By an unwritten rule, it's much cleaner if the whole
                    equation is positive rather than solving for −x. Try the
                    ×(−1) button!"
                  </span>
                </div>
              ) : (
                <div className="flex flex-col items-center text-center">
                  <span className="text-base font-extrabold sm:text-lg">
                    Correct... but you have not solved the equation in the
                    "correct" order.
                  </span>
                  <span className="flex flex-wrap items-center justify-center gap-1 text-xs font-semibold opacity-80 sm:text-sm">
                    <span>"We know that</span>
                    <MathTex
                      tex={`${fracToTex(solvedResult.value, false)} = x`}
                    />
                    <span>
                      . Yet, by an unwritten rule, x likes to go first."
                    </span>
                  </span>
                </div>
              )}
              <div className="text-center text-sm font-bold">
                Solved in {stats.moves} {stats.moves === 1 ? "move" : "moves"}
                {stats.bestCombo >= 2 && ` · Best combo: x${stats.bestCombo}`}
              </div>
              {mode === "tutorial" ? (
                <button
                  type="button"
                  onClick={() => switchMode("levels")}
                  className="cursor-pointer rounded-xl bg-[#303030] px-4 py-2 text-sm font-bold text-[#F9EFE3] transition-transform duration-200 hover:scale-110"
                >
                  Start Levels
                </button>
              ) : mode === "custom" ? (
                <button
                  type="button"
                  onClick={() => {
                    pendingMoveRef.current = false;
                    clearPendingFusion();
                    negateOnRef.current = false;
                    setStats(statsReset());
                    setComboMult(0);
                    setCustomInitial(null);
                    setHistory([]);
                    setWarning(null);
                    setFusing(null);
                  }}
                  className="cursor-pointer rounded-xl bg-[#303030] px-4 py-2 text-sm font-bold text-[#F9EFE3] transition-transform duration-200 hover:scale-110"
                >
                  New Equation
                </button>
              ) : levelIdx < LEVELS.length - 1 ? (
                <button
                  type="button"
                  onClick={() => selectLevel(levelIdx + 1)}
                  className="cursor-pointer rounded-xl bg-[#303030] px-4 py-2 text-sm font-bold text-[#F9EFE3] transition-transform duration-200 hover:scale-110"
                >
                  Next Level
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => selectLevel(0)}
                  className="cursor-pointer rounded-xl bg-[#303030] px-4 py-2 text-sm font-bold text-[#F9EFE3]"
                >
                  Play Again
                </button>
              )}
            </div>
          )}
        </main>
      )}

      {/* SOLVED backdrop behind the equation */}
      {showSolvedBanner &&
        solvedResult &&
        createPortal(
          <div className="pointer-events-none fixed inset-0 z-[1] flex items-center justify-center">
            <span
              className="anim-solved-bg block font-black tracking-tight text-[#303030]"
              style={{ fontSize: "min(21vw, 42vh)", lineHeight: 1 }}
            >
              {solvedResult.xSide === "left" && !solvedResult.negativeX
                ? "SOLVED"
                : "SOLVED?"}
            </span>
          </div>,
          document.body,
        )}

      {/* Combo multiplier badge, portalled outside the equation so nothing clips it */}
      {comboMult >= 2 &&
        comboPos &&
        createPortal(
          <div
            className="pointer-events-none fixed z-[100]"
            style={{
              left: comboPos.x,
              top: comboPos.y,
              transform: "translateX(-50%)",
            }}
          >
            <span className="anim-combo-x2 block text-center text-2xl font-black text-[#303030] sm:text-3xl">
              x{comboMult}
            </span>
          </div>,
          document.body,
        )}

      {/* Floating clone of the dragged tile (hidden while the preview has placed it) */}
      {drag?.isDragging && (
        <div
          className="pointer-events-none fixed left-0 top-0 z-50"
          style={{
            transform: `translate(${drag.x}px, ${drag.y}px) scale(${drag.ghostScale}) translate(-50%, -55%)`,
            transformOrigin: "top left",
          }}
        >
          <div
            className={`transition-opacity duration-100 ${
              ghostVisible ? "opacity-90" : "opacity-0"
            }`}
            dangerouslySetInnerHTML={{ __html: drag.ghostHtml }}
          />
        </div>
      )}

      {/* Centered level buttons (hidden in Write your own equation / Chat / Sandbox mode) */}
      {!blankMode && (
        <footer className="relative z-[2] flex min-h-9 items-center justify-center">
          {mode === "levels" && (
            <div className="flex items-center gap-1.5">
              {LEVELS.map((lvl, idx) => (
                <button
                  key={lvl.id}
                  type="button"
                  disabled={swapping}
                  onClick={() => selectLevel(idx)}
                  className={`h-9 w-9 cursor-pointer rounded-xl text-sm font-extrabold transition disabled:cursor-not-allowed disabled:opacity-40 ${
                    idx === levelIdx
                      ? "bg-[#303030] text-[#F9EFE3]"
                      : "bg-[#FBB04C] text-[#303030] opacity-75 hover:opacity-100"
                  }`}
                >
                  {lvl.id}
                </button>
              ))}
            </div>
          )}
        </footer>
      )}

      {/* "Click to split" hint bubble said by the cat; follows the cursor */}
      {splitHint &&
        !drag &&
        !fusing &&
        !swapping &&
        !splitting &&
        solvedValue === null &&
        createPortal(
          <div
            ref={splitBubbleRef}
            className="pointer-events-none fixed z-[130]"
            style={{
              left: Math.min(
                Math.max(8, splitHint.x + 14),
                window.innerWidth - 190,
              ),
              top: Math.min(
                Math.max(8, splitHint.y - 76),
                window.innerHeight - 84,
              ),
            }}
          >
            <div className="flex items-end gap-1.5">
              <PixelCat className="h-9 w-11 shrink-0" />
              <div className="relative rounded-xl border-2 border-[#303030] bg-[#FFF8F0] px-3 py-1.5 text-xs font-bold text-[#303030]">
                Click to split
                <span className="absolute -left-1.5 bottom-2.5 h-2.5 w-2.5 rotate-45 border-b-2 border-l-2 border-[#303030] bg-[#FFF8F0]" />
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* Equation colour settings menu */}
      {settingsOpen &&
        settingsPos &&
        createPortal(
          <div
            id="eq-settings-menu"
            className="fixed z-[120] w-60 rounded-2xl border-2 border-[#303030] bg-[#F9EFE3] p-4 text-[#303030]"
            style={{ top: settingsPos.top, right: settingsPos.right }}
          >
            <div className="mb-2 text-xs font-extrabold uppercase tracking-wide opacity-70">
              Equation colours
            </div>
            {(
              [
                ["Numbers", "const"],
                ["x terms", "x"],
                ["Brackets", "bracket"],
              ] as const
            ).map(([label, key]) => (
              <div
                key={key}
                className="flex items-center justify-between gap-3 py-1.5 text-sm font-bold"
              >
                {label}
                <input
                  type="color"
                  value={termColors[key]}
                  onChange={(e) =>
                    setTermColors((c) => ({ ...c, [key]: e.target.value }))
                  }
                  className="eq-color-input h-8 w-12 cursor-pointer appearance-none rounded-lg border-0 bg-transparent p-0"
                />
              </div>
            ))}
            <button
              type="button"
              onClick={() =>
                setTermColors({
                  const: "#FBB04C",
                  x: "#FF8B7B",
                  bracket: "#7482C4",
                })
              }
              className="mt-2 w-full cursor-pointer rounded-xl bg-[#303030] px-3 py-2 text-xs font-bold text-[#F9EFE3] transition-transform duration-150 hover:scale-[1.02]"
            >
              Restore defaults
            </button>
          </div>,
          document.body,
        )}
    </div>
  );
}
