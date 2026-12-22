# AGENTS.md

## Project

A browser game where players solve linear equations in x by
dragging tiles across the equals sign, with magnet-style fusion
animations. Modes: Levels and Write your own equation.

Stack: React, TypeScript, Vite, Tailwind, MathLive (input),
KaTeX (math rendering), Mafs (artifacts).

Key files:

- src/game/equationEngine.ts: move, fusion and expand logic
- src/game/EquationGame.tsx: game UI and animations
- src/game/dragVisuals.ts: drag visuals
- src/game/equationEngine.test.ts: logic tests
- src/sandbox/: infinite whiteboard Sandbox tab (canvasMath.ts, sessionState.ts, EquationCard.tsx, SandboxInput.tsx, Sandbox.tsx, sandbox.test.ts)
- src/components/PixelCat.tsx: Damian, the virtual assistant
- src/index.css: global styles
- public/effect.wav, double-effect.wav, swap-effect.wav: sounds

To save tokens: start with the files above that relate to the
task and read others only if needed. Don't read whole large
files when a search is enough.

## Checks (run after every change)

1. node --experimental-strip-types src/game/equationEngine.test.ts
2. npm run lint
3. npm run build

All must pass. Report the results.
For every bug fix, add a test to src/game/equationEngine.test.ts.
Never delete or weaken a test to make it pass.
Visuals aren't covered by these checks: say so, or check in a
browser.

## Maths rules (do not break)

- Every move keeps the same solution.
- Added or subtracted terms change sign when they cross.
- A multiplier or divisor crosses only if it applies to its
  entire side. Never multiply other terms automatically.
- Block illegal moves and name the term to move first.
- Show restrictions such as x ≠ 1. Never divide by zero.
- A move changes only what it affects. Keep x/3 as written.
- Never show an implied 1, such as -1(x - 1), or "..." in place
  of a term.
- Show the unsimplified step before fusing it.
- The drag preview must match the result.

## Game rules (do not break)

- Typed equations load exactly as written. Nothing fuses or
  cancels on a fresh equation (first load, no moves).
- After a move, like terms auto-fuse everywhere, including
  inside brackets and fractions. Hard fusions stay manual.
- Cancelling a common factor is manual only: the player drags
  one factor onto its match. Never automatic.
- Swap never fuses.
- Terms inside brackets and numerators can be selected,
  hovered and fused. Moving one out stays blocked, with a
  message.
- No extra brackets after any move, expand, split or cancel.
- Undo and Reset restore exactly the original look.

## Visual rules

- Flat and minimal. Palette only:
  cream #F9EFE3, orange #FBB04C, coral #FF8B7B,
  periwinkle #7482C4, charcoal #303030.
  Warm greys for term backgrounds are the existing exception.
- Numbers are orange tiles, x terms are coral, brackets are
  periwinkle. A white border only on a bracket inside another
  bracket.
- Animation frames, static states, Undo and Reset must use the
  SAME tile rendering. Never render terms separately in
  animations.
- Hover outlines only the innermost hovered tile.
- A dragged term disappears from its original spot the instant
  the drag starts. If dropped back or illegal, it returns at once.
- The drag preview stays full size.

## Working style

- Change only what was asked. Don't add features.
- For a bug, find the root cause first and say what it is.
- Ask if a request conflicts with the rules above.
- Do not run npm run dev.
