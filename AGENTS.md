# AGENTS.md

## Project

A browser game where players solve linear equations in x by
dragging tiles across the equals sign, with magnet-style fusion
animations. It has two modes: Levels and Write your own equation.

Stack: React, TypeScript, Vite, Tailwind, MathLive (input),
KaTeX (math rendering), Mafs (artifacts).

Key files:

- src/game/EquationGame.tsx: game UI
- src/game/equationEngine.test.ts: move logic tests
- src/index.css: global styles
- public/effect.wav: impact sound, added by the owner

## Checks (run after every change)

1. node --experimental-strip-types src/game/equationEngine.test.ts
2. npm run lint
3. npm run build

All tests must pass with no lint or build errors. Report the
results. Add a test for every bug you fix.
For every bug fix, add tests to equationsEngine.test.ts and run
all tests. Never delete or weaken a test to make it pass.
These checks do not test visuals: check UI changes in a browser,
or say that you couldn't.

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

## Design

Flat and minimal. Palette only:
cream #F9EFE3, orange #FBB04C, coral #FF8B7B,
periwinkle #7482C4, charcoal #303030.
Warm greys for term backgrounds are the existing exception.

## Working style

- Change only what was asked. Don't add features.
- Ask if a request conflicts with the maths rules.
- Do not run npm run dev.
