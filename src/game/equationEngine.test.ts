function assertEqual<T>(actual: T, expected: T, msg = '') {
  if (actual !== expected) {
    throw new Error(`${msg ? `${msg}: ` : ''}expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`)
  }
}

function assertOk(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg)
}
import {
  applyFusion,
  bracketFactor,
  canDistributeBracketFraction,
  canSplitDenominator,
  canSplitFraction,
  checkSolvedSide,
  cloneState,
  collapseSplitConstFractions,
  distributeDivisor,
  eqF,
  expandBracket,
  findFusionCandidate,
  frac,
  guardSolutionPreserved,
  isNegOneF,
  isOneF,
  isSplitFractionTile,
  locateTerm,
  manualFusionCheck,
  moveBracketOnlyAcrossEquals,
  moveDivisorAcrossEquals,
  moveMultiplierAcrossEquals,
  moveTermAcrossEquals,
  negateEquationSides,
  parseLatexEquation,
  solveLinearEquation,
  splitFraction,
  swapEquationSides,
  type EquationState,
  type Term,
} from './equationEngine.ts'
import {
  initialGameStats,
  nextFusionMultiplier,
  statsAfterFusion,
  statsAfterMove,
  statsAfterMoveWithoutFusion,
  statsAfterUndo,
  statsReset,
} from './gameStats.ts'
import {
  cloneDragTile,
  computeEquationScale,
  hideDragSource,
  shouldShowLeadingSign,
  termTileClass,
} from './dragVisuals.ts'

const TEST_LATEX = '5-\\frac{2(x-3)}{4}=\\frac{x}{3}-(x-1)'

function formatTerm(t: Term, idx: number): string {
  const plus = idx > 0 ? '+ ' : ''
  if (t.kind === 'const') {
    const s = t.value.n < 0 ? (idx > 0 ? '- ' : '-') : plus
    const abs = t.value.d === 1 ? `${Math.abs(t.value.n)}` : `${Math.abs(t.value.n)}/${t.value.d}`
    return `${s}${abs}`
  }
  if (t.kind === 'x') {
    const s = t.coeff.n < 0 ? (idx > 0 ? '- ' : '-') : plus
    const body =
      isOneF(t.coeff) || isNegOneF(t.coeff)
        ? 'x'
        : t.coeff.d === 1
          ? `${Math.abs(t.coeff.n)}x`
          : `${Math.abs(t.coeff.n)}/${t.coeff.d}x`
    return `${s}${body}`
  }
  if (t.kind === 'bracket') {
    const bf = bracketFactor(t)
    if (t.product) {
      const inner = t.inner.map((it) => formatTerm(it, 0)).join('')
      if (isNegOneF(bf)) return `${idx > 0 ? '- ' : '-'}${inner}`
      if (isOneF(bf)) return `${plus}${inner}`
      const s = bf.n < 0 ? (idx > 0 ? '- ' : '-') : plus
      const abs = bf.d === 1 ? `${Math.abs(bf.n)}` : `${Math.abs(bf.n)}/${bf.d}`
      return `${s}${abs}${inner}`
    }
    const inner = t.inner.map((it, i) => formatTerm(it, i)).join(' ')
    if (isNegOneF(bf)) {
      return `${idx > 0 ? '- ' : '-'}(${inner})`
    }
    if (isOneF(bf)) {
      return `${plus}(${inner})`
    }
    const s = bf.n < 0 ? (idx > 0 ? '- ' : '-') : plus
    const abs = bf.d === 1 ? `${Math.abs(bf.n)}` : `${Math.abs(bf.n)}/${bf.d}`
    return `${s}${abs}(${inner})`
  }
  const numStr = t.num.map((nt, i) => formatTerm(nt, i)).join(' ')
  const denStr = t.den.map((dt, i) => formatTerm(dt, i)).join(' ')
  const fSign = t.sign ?? 1
  const s = fSign === -1 ? (idx > 0 ? '- ' : '-') : plus
  return `${s}${numStr}/${denStr}`
}

function formatEq(eq: EquationState): string {
  const l = eq.left.terms.map((t, i) => formatTerm(t, i)).join(' ')
  const r = eq.right.terms.map((t, i) => formatTerm(t, i)).join(' ')
  return `${l} = ${r}`
}

function assertSolutionIsMinus33(eq: EquationState) {
  const sol = solveLinearEquation(eq)
  if (!sol) throw new Error('Equation must remain linear with a unique solution')
  assertOk(eqF(sol, frac(-33)), `Expected solution x = -33, got ${sol.n}/${sol.d}`)
}

function loadFresh(): EquationState {
  const parsed = parseLatexEquation(TEST_LATEX)
  if (!parsed.ok) throw new Error('Test equation must parse')
  return parsed.state
}

let passed = 0
let failed = 0

function runTest(name: string, fn: () => void) {
  try {
    fn()
    console.log(`PASS: ${name}`)
    passed += 1
  } catch (err) {
    console.error(`FAIL: ${name}`)
    console.error(' ', err instanceof Error ? err.message : err)
    failed += 1
  }
}

// Test 1
runTest('1. Load: shows exactly as typed, nothing fused', () => {
  const eq = loadFresh()
  assertEqual(formatEq(eq), '5 - 2(x - 3)/4 = x/3 - (x - 1)')
  assertEqual(findFusionCandidate(eq), null)
  assertSolutionIsMinus33(eq)
})

// Test 2
runTest('2. Drag 4 right: blocked with exact message', () => {
  const eq = loadFresh()
  const frac4 = eq.left.terms[1]
  assertEqual(frac4.kind, 'fraction')
  const res = guardSolutionPreserved(eq, moveDivisorAcrossEquals(eq, 'left', frac4.id))
  assertEqual(res.ok, false)
  if (!res.ok) {
    assertEqual(res.reason, 'Move the 5 first. 4 only divides the fraction.')
  }
})

// Test 3
runTest('3. Drag 3 left: blocked with -(x - 1) message', () => {
  const eq = loadFresh()
  const frac3 = eq.right.terms[0]
  assertEqual(frac3.kind, 'fraction')
  const res = guardSolutionPreserved(eq, moveDivisorAcrossEquals(eq, 'right', frac3.id))
  assertEqual(res.ok, false)
  if (!res.ok) {
    assertEqual(res.reason, 'Move the -(x - 1) first. 3 only divides the fraction.')
  }
})

// Test 4
runTest('4. Drag -2(x-3)/4 right -> 5 = x/3 - (x - 1) + 2(x - 3)/4', () => {
  const eq = loadFresh()
  const frac4 = eq.left.terms[1]
  const res = guardSolutionPreserved(eq, moveTermAcrossEquals(eq, 'left', frac4.id))
  assertEqual(res.ok, true)
  if (res.ok) {
    assertEqual(formatEq(res.state), '5 = x/3 - (x - 1) + 2(x - 3)/4')
    assertSolutionIsMinus33(res.state)
  }
})

// Test 5
runTest('5. Drag -(x-1) left -> 5 - 2(x - 3)/4 + (x - 1) = x/3', () => {
  const eq = loadFresh()
  const br = eq.right.terms[1]
  const res = guardSolutionPreserved(eq, moveTermAcrossEquals(eq, 'right', br.id))
  assertEqual(res.ok, true)
  if (res.ok) {
    assertEqual(formatEq(res.state), '5 - 2(x - 3)/4 + (x - 1) = x/3')
    assertSolutionIsMinus33(res.state)
  }
})

// Test 6
runTest('6. Drag 5 right -> -2(x - 3)/4 = x/3 - (x - 1) - 5', () => {
  const eq = loadFresh()
  const five = eq.left.terms[0]
  const res = guardSolutionPreserved(eq, moveTermAcrossEquals(eq, 'left', five.id))
  assertEqual(res.ok, true)
  if (res.ok) {
    assertEqual(formatEq(res.state), '-2(x - 3)/4 = x/3 - (x - 1) - 5')
    assertEqual(findFusionCandidate(res.state), null, 'Should not auto-fuse x/3 or 2(x-3)/4')
    assertSolutionIsMinus33(res.state)
  }
})

// Test 7
runTest('7. After test 6, drag 4 right -> -2(x - 3) = 4(x/3 - (x - 1) - 5)', () => {
  const eq = loadFresh()
  const s1 = moveTermAcrossEquals(eq, 'left', eq.left.terms[0].id)
  assertEqual(s1.ok, true)
  if (!s1.ok) return
  const frac4 = s1.state.left.terms[0]
  const s2 = guardSolutionPreserved(s1.state, moveDivisorAcrossEquals(s1.state, 'left', frac4.id))
  assertEqual(s2.ok, true)
  if (s2.ok) {
    assertEqual(formatEq(s2.state), '-2(x - 3) = 4(x/3 - (x - 1) - 5)')
    assertSolutionIsMinus33(s2.state)
  }
})

// Test 8
runTest('8. Expand -(x-1) -> -x + 1', () => {
  const eq = loadFresh()
  const br = eq.right.terms[1]
  const res = guardSolutionPreserved(eq, expandBracket(eq, 'right', br.id))
  assertEqual(res.ok, true)
  if (res.ok) {
    assertEqual(formatEq(res.state), '5 - 2(x - 3)/4 = x/3 - x + 1')
    assertSolutionIsMinus33(res.state)
  }
})

// Test 9
runTest('9. Full solve: ends at x = -33', () => {
  let eq = loadFresh()
  const step = (out: ReturnType<typeof moveTermAcrossEquals>) => {
    const checked = guardSolutionPreserved(eq, out)
    assertEqual(checked.ok, true, checked.ok ? '' : checked.reason)
    if (checked.ok) {
      eq = checked.state
      assertSolutionIsMinus33(eq)
    }
  }
  const fuseAll = () => {
    let cand = findFusionCandidate(eq)
    while (cand) {
      const f = applyFusion(eq, cand)
      assertEqual(f.ok, true)
      if (f.ok) eq = f.state
      cand = findFusionCandidate(eq)
    }
  }

  // Move 5 right -> -2(x-3)/4 = x/3 - (x-1) - 5
  step(moveTermAcrossEquals(eq, 'left', eq.left.terms[0].id))
  // Move 4 right -> -2(x-3) = 4(x/3 - (x-1) - 5)
  step(moveDivisorAcrossEquals(eq, 'left', eq.left.terms[0].id))
  // Expand -2(x-3) -> -2x + 6
  step(expandBracket(eq, 'left', eq.left.terms[0].id))
  // Expand 4(...) -> 4x/3 - 4(x-1) - 20
  step(expandBracket(eq, 'right', eq.right.terms[0].id))
  // Distribute /3 on 4x/3 -> 4/3 x
  step(distributeDivisor(eq, 'right', eq.right.terms[0].id))
  // Expand -4(x-1) -> -4x + 4
  step(expandBracket(eq, 'right', eq.right.terms[1].id))
  fuseAll()
  // Move x-term from right to left
  const rx = eq.right.terms.find((t) => t.kind === 'x')!
  step(moveTermAcrossEquals(eq, 'right', rx.id))
  fuseAll()
  // Move +6 from left to right
  const lc = eq.left.terms.find((t) => t.kind === 'const')!
  step(moveTermAcrossEquals(eq, 'left', lc.id))
  fuseAll()
  // Move coefficient (2/3) across to divide -22
  step(moveMultiplierAcrossEquals(eq, 'left', eq.left.terms[0].id))
  fuseAll()

  const solved = checkSolvedSide(eq)
  if (!solved) throw new Error(`Expected solved, got ${formatEq(eq)}`)
  assertEqual(solved.xSide, 'left')
  assertOk(eqF(solved.value, frac(-33)), 'Expected x = -33')
})

// Test 10
runTest('10. Undo goes back one step; Reset restores typed equation', () => {
  const initial = loadFresh()
  const history: EquationState[] = []
  let eq = cloneState(initial)

  const res = moveTermAcrossEquals(eq, 'left', eq.left.terms[0].id)
  assertEqual(res.ok, true)
  if (res.ok) {
    history.push(eq)
    eq = res.state
  }
  assertEqual(formatEq(eq), '-2(x - 3)/4 = x/3 - (x - 1) - 5')

  // Undo
  eq = history.pop()!
  assertEqual(formatEq(eq), formatEq(initial))

  // Move again then Reset
  const res2 = moveTermAcrossEquals(eq, 'right', eq.right.terms[1].id)
  assertEqual(res2.ok, true)
  if (res2.ok) eq = res2.state
  eq = cloneState(initial)
  assertEqual(formatEq(eq), '5 - 2(x - 3)/4 = x/3 - (x - 1)')
})

// Test 11: 12/(x - 1) = 4
runTest('11. 12/(x - 1) = 4: accepted with x ≠ 1 and solves to 4 = x', () => {
  const parsed = parseLatexEquation('\\frac{12}{x-1}=4')
  assertEqual(parsed.ok, true)
  if (!parsed.ok) return
  let eq = parsed.state
  assertEqual(eq.restrictions.join(','), 'x ≠ 1')

  const fuseAll = () => {
    let cand = findFusionCandidate(eq)
    while (cand) {
      const f = applyFusion(eq, cand)
      assertEqual(f.ok, true)
      if (f.ok) eq = f.state
      cand = findFusionCandidate(eq)
    }
  }

  // Move (x - 1) right -> 12 = 4(x - 1)
  const s1 = guardSolutionPreserved(eq, moveDivisorAcrossEquals(eq, 'left', eq.left.terms[0].id))
  assertEqual(s1.ok, true)
  if (!s1.ok) return
  eq = s1.state
  assertEqual(eq.restrictions.join(','), 'x ≠ 1')

  // Expand 4(x - 1) -> 12 = 4x - 4
  const s2 = guardSolutionPreserved(eq, expandBracket(eq, 'right', eq.right.terms[0].id))
  assertEqual(s2.ok, true)
  if (!s2.ok) return
  eq = s2.state

  // Move -4 left -> 12 + 4 = 4x -> 16 = 4x
  const rc = eq.right.terms.find((t) => t.kind === 'const')!
  const s3 = guardSolutionPreserved(eq, moveTermAcrossEquals(eq, 'right', rc.id))
  assertEqual(s3.ok, true)
  if (!s3.ok) return
  eq = s3.state
  fuseAll()

  // Move 4 left -> 16/4 = x -> 4 = x
  const s4 = guardSolutionPreserved(eq, moveMultiplierAcrossEquals(eq, 'right', eq.right.terms[0].id))
  assertEqual(s4.ok, true)
  if (!s4.ok) return
  eq = s4.state
  fuseAll()

  const solved = checkSolvedSide(eq)
  if (!solved) throw new Error(`Expected solved, got ${formatEq(eq)}`)
  assertEqual(solved.xSide, 'right')
  assertOk(eqF(solved.value, frac(4)), 'Expected 4 = x')
  assertEqual(eq.restrictions.join(','), 'x ≠ 1')
})

// Test 12: 12/(x - 1) + 2 = 6
runTest('12. 12/(x - 1) + 2 = 6: accepted with x ≠ 1 and solves to 4 = x', () => {
  const parsed = parseLatexEquation('12/(x-1)+2=6')
  assertEqual(parsed.ok, true)
  if (!parsed.ok) return
  let eq = parsed.state
  assertEqual(eq.restrictions.join(','), 'x ≠ 1')

  const fuseAll = () => {
    let cand = findFusionCandidate(eq)
    while (cand) {
      const f = applyFusion(eq, cand)
      assertEqual(f.ok, true)
      if (f.ok) eq = f.state
      cand = findFusionCandidate(eq)
    }
  }

  // Move +2 right -> 12/(x - 1) = 6 - 2 -> 4
  const s1 = guardSolutionPreserved(eq, moveTermAcrossEquals(eq, 'left', eq.left.terms[1].id))
  assertEqual(s1.ok, true)
  if (!s1.ok) return
  eq = s1.state
  fuseAll()

  // Move (x - 1) right -> 12 = 4(x - 1)
  const s2 = guardSolutionPreserved(eq, moveDivisorAcrossEquals(eq, 'left', eq.left.terms[0].id))
  assertEqual(s2.ok, true)
  if (!s2.ok) return
  eq = s2.state

  // Expand 4(x - 1) -> 12 = 4x - 4
  const s3 = guardSolutionPreserved(eq, expandBracket(eq, 'right', eq.right.terms[0].id))
  assertEqual(s3.ok, true)
  if (!s3.ok) return
  eq = s3.state

  // Move -4 left -> 16 = 4x
  const rc = eq.right.terms.find((t) => t.kind === 'const')!
  const s4 = guardSolutionPreserved(eq, moveTermAcrossEquals(eq, 'right', rc.id))
  assertEqual(s4.ok, true)
  if (!s4.ok) return
  eq = s4.state
  fuseAll()

  // Move 4 left -> 4 = x
  const s5 = guardSolutionPreserved(eq, moveMultiplierAcrossEquals(eq, 'right', eq.right.terms[0].id))
  assertEqual(s5.ok, true)
  if (!s5.ok) return
  eq = s5.state
  fuseAll()

  const solved = checkSolvedSide(eq)
  if (!solved) throw new Error(`Expected solved, got ${formatEq(eq)}`)
  assertEqual(solved.xSide, 'right')
  assertOk(eqF(solved.value, frac(4)), 'Expected 4 = x')
  assertEqual(eq.restrictions.join(','), 'x ≠ 1')
})

// Test 13: x/(x - 1) = 1
runTest('13. x/(x - 1) = 1: rejected (no solution)', () => {
  const parsed = parseLatexEquation('\\frac{x}{x-1}=1')
  assertEqual(parsed.ok, false)
  if (!parsed.ok) {
    assertOk(parsed.reason.toLowerCase().includes('no solution'), `Unexpected reason: ${parsed.reason}`)
  }
})

// Test 14: 1/x = x
runTest('14. 1/x = x: rejected (not linear)', () => {
  const parsed = parseLatexEquation('\\frac{1}{x}=x')
  assertEqual(parsed.ok, false)
  if (!parsed.ok) {
    assertOk(parsed.reason.toLowerCase().includes('not linear'), `Unexpected reason: ${parsed.reason}`)
  }
})

// Test 15: Fractional & integer solved-state detection
runTest('15. Solved-state detection for 3x=8, 3x=7, 2x=10, 4x=12', () => {
  const cases = [
    { latex: '3x=8', expected: frac(8, 3) },
    { latex: '3x=7', expected: frac(7, 3) },
    { latex: '2x=10', expected: frac(5) },
    { latex: '4x=12', expected: frac(3) },
  ]
  for (const c of cases) {
    const parsed = parseLatexEquation(c.latex)
    assertEqual(parsed.ok, true, `Failed to parse ${c.latex}`)
    if (!parsed.ok) continue
    let eq = parsed.state
    const moved = guardSolutionPreserved(
      eq,
      moveMultiplierAcrossEquals(eq, 'left', eq.left.terms[0].id),
    )
    assertEqual(moved.ok, true, `Failed to move coeff in ${c.latex}`)
    if (!moved.ok) continue
    eq = moved.state

    let cand = findFusionCandidate(eq)
    while (cand) {
      const f = applyFusion(eq, cand)
      assertEqual(f.ok, true)
      if (f.ok) eq = f.state
      cand = findFusionCandidate(eq)
    }

    const solved = checkSolvedSide(eq)
    if (!solved) throw new Error(`Expected ${c.latex} to be solved, got ${formatEq(eq)}`)
    assertEqual(solved.xSide, 'left')
    assertOk(eqF(solved.value, c.expected), `Expected ${c.expected.n}/${c.expected.d}, got ${solved.value.n}/${solved.value.d}`)
  }
})

// Test 15: move counter and fusion combo multipliers
runTest('15. Move counter: legal moves count, fusions and swaps do not', () => {
  let s = initialGameStats
  assertEqual(s.moves, 0)
  s = statsAfterMove(s)
  s = statsAfterMove(s)
  assertEqual(s.moves, 2, 'each legal move adds 1')
  s = statsAfterFusion(s)
  assertEqual(s.moves, 2, 'a fusion must not count as a move')
})

runTest('16. Combos: multiplier rises each consecutive fusion, no limit', () => {
  let s = initialGameStats
  assertEqual(nextFusionMultiplier(s), 1, 'first fusion is x1 (no badge)')
  s = statsAfterFusion(s)
  assertEqual(nextFusionMultiplier(s), 2)
  s = statsAfterMove(s) // a move that fuses keeps the streak
  s = statsAfterFusion(s)
  assertEqual(s.streak, 2)
  assertEqual(s.bestCombo, 2, 'x2 sets the best combo')
  s = statsAfterFusion(s) // chained fusion straight after
  assertEqual(s.streak, 3)
  assertEqual(s.bestCombo, 3, 'x3 raises the best combo')
  assertEqual(nextFusionMultiplier(s), 4, 'no limit on the multiplier')
})

runTest('17. Combos: move without fusion ends streak, keeps best', () => {
  let s = initialGameStats
  s = statsAfterFusion(s)
  s = statsAfterMove(s)
  s = statsAfterFusion(s) // x2
  s = statsAfterMove(s)
  s = statsAfterMoveWithoutFusion(s)
  assertEqual(s.streak, 0, 'move without fusion ends the streak')
  assertEqual(s.bestCombo, 2, 'best combo survives')
  assertEqual(s.moves, 2, 'moves are unaffected')
  assertEqual(nextFusionMultiplier(s), 1, 'next fusion starts at x1 again')
})

runTest('18. Undo restores previous moves and best, ends streak', () => {
  let s = initialGameStats
  s = statsAfterMove(s) // move 1 -> moves 1
  const snapshot = s // history entry stores stats before the action
  s = statsAfterFusion(s) // x1
  s = statsAfterMove(s) // move 2 -> moves 2
  s = statsAfterFusion(s) // x2 -> best 2
  const undone = statsAfterUndo(snapshot)
  assertEqual(undone.moves, 1, 'undo subtracts the move')
  assertEqual(undone.bestCombo, 0, 'undo restores the previous best')
  assertEqual(undone.streak, 0, 'undo ends the streak')
})

runTest('19. Reset clears moves, streak and best combo', () => {
  let s = initialGameStats
  s = statsAfterMove(s)
  s = statsAfterFusion(s)
  s = statsAfterMove(s)
  s = statsAfterFusion(s)
  const r = statsReset()
  assertEqual(r.moves, 0)
  assertEqual(r.streak, 0)
  assertEqual(r.bestCombo, 0)
})

// Test 20: existing reduced fractions must not fuse or count toward combos
runTest('20. Reduced fractions like 1/2 never become fusion candidates', () => {
  const parsed = parseLatexEquation('x+\\frac{1}{2}=3')
  assertEqual(parsed.ok, true)
  if (!parsed.ok) return
  assertEqual(findFusionCandidate(parsed.state), null)

  const reducible = parseLatexEquation('x+\\frac{4}{2}=3')
  assertEqual(reducible.ok, true)
  if (!reducible.ok) return
  const cand = findFusionCandidate(reducible.state)
  assertOk(cand !== null && cand.type === 'fraction', '4/2 must still fuse')
})

// Test 21: the reported equation keeps its fractions untouched and solves to x = 2
runTest('21. \\frac{\\frac{x}{2}-3(x-1)}{4}+\\frac{2x+5}{3}=x+\\frac{1}{2} solves to x = 2 with no stray fusion', () => {
  const parsed = parseLatexEquation(
    '\\frac{\\frac{x}{2}-3(x-1)}{4}+\\frac{2x+5}{3}=x+\\frac{1}{2}',
  )
  assertEqual(parsed.ok, true)
  if (!parsed.ok) return
  assertEqual(
    findFusionCandidate(parsed.state),
    null,
    'the pre-existing 1/2 must not fuse by itself',
  )

  // Drag (2x + 5)/3 across the equals sign
  const smallFrac = parsed.state.left.terms.find(
    (t) =>
      t.kind === 'fraction' &&
      t.den.length === 1 &&
      t.den[0].kind === 'const',
  )!
  const mv = guardSolutionPreserved(
    parsed.state,
    moveTermAcrossEquals(parsed.state, 'left', smallFrac.id),
  )
  assertEqual(mv.ok, true)
  if (!mv.ok) return
  assertEqual(
    findFusionCandidate(mv.state),
    null,
    'moving another term must not wake the untouched 1/2',
  )

  const sol = solveLinearEquation(mv.state)
  if (!sol) throw new Error('Equation must remain linear with a unique solution')
  assertOk(eqF(sol, frac(2)), `Expected x = 2, got ${sol.n}/${sol.d}`)
})

// Test 22: expanding distributes one level only; number products fuse after the delay
runTest('22. Expand 4(x + 1/2 - (2x+5)/3) keeps 4(2x+5)/3 grouped, then 4/2 fuses to 2', () => {
  const parsed = parseLatexEquation('4(x + \\frac{1}{2} - \\frac{2x+5}{3})=1')
  assertEqual(parsed.ok, true)
  if (!parsed.ok) return
  const br = parsed.state.left.terms.find((t) => t.kind === 'bracket')!
  const res = guardSolutionPreserved(
    parsed.state,
    expandBracket(parsed.state, 'left', br.id),
  )
  assertEqual(res.ok, true)
  if (!res.ok) return
  assertEqual(
    formatEq(res.state),
    '4x + 4/2 - 4(2x + 5)/3 = 1',
    'inner (2x + 5) must stay grouped, not flattened to 8x + 20',
  )

  // The product of two numbers fuses into a single term
  const cand = findFusionCandidate(res.state)
  assertOk(cand !== null && cand.type === 'fraction', '4/2 must be a fusion candidate')
  const fused = applyFusion(res.state, cand!)
  assertEqual(fused.ok, true)
  if (fused.ok) {
    assertEqual(formatEq(fused.state), '4x + 2 - 4(2x + 5)/3 = 1')
  }
})

// Test 23: manual fusion on x = 2 + 5 — locate, validate, apply; swap keeps the pair unfused
runTest('23. x = 2 + 5: manual fusion combines the numbers, swap never fuses', () => {
  const parsed = parseLatexEquation('x = 2 + 5')
  assertEqual(parsed.ok, true)
  if (!parsed.ok) return
  const eq = parsed.state
  assertEqual(eq.right.terms.length, 2, 'typed equation must stay unfused')

  // Swap only swaps sides — the pair remains a pending fusion candidate
  const swapped = swapEquationSides(eq)
  assertEqual(formatEq(swapped), '2 + 5 = x')
  const candAfterSwap = findFusionCandidate(swapped)
  assertOk(candAfterSwap !== null, 'swap must not fuse or remove the pair')

  // Locate both numbers on the right side
  const [n1, n2] = eq.right.terms
  const loc1 = locateTerm(eq, n1.id)
  const loc2 = locateTerm(eq, n2.id)
  assertEqual(loc1?.role, 'top')
  assertEqual(loc2?.role, 'top')
  assertEqual(loc1?.side, 'right')

  // Dragging either number onto the other is a valid pair fusion
  const check = manualFusionCheck(eq, loc1!, loc2!)
  assertEqual(check.ok, true)
  if (!check.ok) return
  assertEqual(check.candidate.type, 'pair')
  const fused = applyFusion(eq, check.candidate)
  assertEqual(fused.ok, true)
  if (fused.ok) {
    assertEqual(formatEq(fused.state), 'x = 7')
  }
})

// Test 24: manual fusion validates like terms, rejects mismatches, fuses fraction num/den
runTest('24. Manual fusion: 3x + 2x fuses, 2x onto 5 rejected, 8/2 fuses', () => {
  const parsed = parseLatexEquation('3x + 2x = 8/2')
  assertEqual(parsed.ok, true)
  if (!parsed.ok) return
  const eq = parsed.state

  // x + x like terms
  const xs = eq.left.terms.filter((t) => t.kind === 'x')
  assertEqual(xs.length, 2)
  const xCheck = manualFusionCheck(
    eq,
    locateTerm(eq, xs[0].id)!,
    locateTerm(eq, xs[1].id)!,
  )
  assertEqual(xCheck.ok, true)
  if (xCheck.ok) {
    const fused = applyFusion(eq, xCheck.candidate)
    assertEqual(fused.ok, true)
    if (fused.ok) {
      assertEqual(formatEq(fused.state), '5x = 8/2')
    }
  }

  // const onto x is invalid
  const fracTerm = eq.right.terms.find((t) => t.kind === 'fraction')!
  const numLoc = locateTerm(eq, fracTerm.kind === 'fraction' ? fracTerm.num[0].id : '')!
  const bad = manualFusionCheck(eq, locateTerm(eq, xs[0].id)!, numLoc)
  // different sides -> rejected
  assertEqual(bad.ok, false)

  // Same-side const vs x: build 2x + 5 on the left by moving? Simpler: parse directly.
  const parsed2 = parseLatexEquation('2x + 5 = 1')
  assertEqual(parsed2.ok, true)
  if (!parsed2.ok) return
  const eq2 = parsed2.state
  const xTerm = eq2.left.terms.find((t) => t.kind === 'x')!
  const cTerm = eq2.left.terms.find((t) => t.kind === 'const')!
  const mixed = manualFusionCheck(
    eq2,
    locateTerm(eq2, xTerm.id)!,
    locateTerm(eq2, cTerm.id)!,
  )
  assertEqual(mixed.ok, false)
  if (!mixed.ok) {
    assertOk(mixed.reason.length > 0, 'invalid pair must give a reason')
  }

  // 8/2: numerator onto denominator fuses the fraction
  const fr = eq.right.terms.find((t) => t.kind === 'fraction')!
  assertEqual(fr.kind, 'fraction')
  if (fr.kind !== 'fraction') return
  const numId = fr.num[0].id
  const denId = fr.den[0].id
  const fracCheck = manualFusionCheck(
    eq,
    locateTerm(eq, numId)!,
    locateTerm(eq, denId)!,
  )
  assertEqual(fracCheck.ok, true)
  if (fracCheck.ok) {
    assertEqual(fracCheck.candidate.type, 'fraction')
    const fusedFrac = applyFusion(eq, fracCheck.candidate)
    assertEqual(fusedFrac.ok, true)
    if (fusedFrac.ok) {
      assertEqual(formatEq(fusedFrac.state), '3x + 2x = 4')
    }
  }
})

// Test 25: dragging +2 onto 1 and 1 onto +2 must each fuse exactly once — no leftover term
runTest('25. 5x - 4 = 2x + 1 + 2: manual fusion removes both originals, keeps x = 7/3', () => {
  const parsed = parseLatexEquation('5x - 4 = 2x + 1 + 2')
  assertEqual(parsed.ok, true)
  if (!parsed.ok) return
  const eq = parsed.state
  const solBefore = solveLinearEquation(eq)
  assertOk(solBefore !== null && eqF(solBefore, frac(7, 3)), 'expected x = 7/3')

  const consts = eq.right.terms.filter((t) => t.kind === 'const')
  assertEqual(consts.length, 2, 'right side must have two separate numbers')
  const [one, two] = consts

  // Same steps as a real drag: hover preview (validation only, no mutation),
  // then drop applies the fusion candidate.
  for (const [dragged, target] of [
    [two, one], // drag +2 onto 1
    [one, two], // drag 1 onto +2
  ] as const) {
    const before = formatEq(eq)
    const check = manualFusionCheck(
      eq,
      locateTerm(eq, dragged.id)!,
      locateTerm(eq, target.id)!,
    )
    assertEqual(check.ok, true, 'valid pair must be accepted')
    if (!check.ok) continue
    // The preview must not change the equation
    assertEqual(formatEq(eq), before, 'preview must not mutate the equation')

    const fused = applyFusion(eq, check.candidate)
    assertEqual(fused.ok, true)
    if (!fused.ok) continue
    assertEqual(
      formatEq(fused.state),
      '5x - 4 = 2x + 3',
      'both originals must be replaced by exactly one result',
    )
    const rightConsts = fused.state.right.terms.filter(
      (t) => t.kind === 'const',
    )
    assertEqual(rightConsts.length, 1, 'no leftover number may remain')
    const guarded = guardSolutionPreserved(eq, {
      ok: true,
      state: fused.state,
    })
    assertEqual(guarded.ok, true, 'fusion must preserve the solution')
  }
})

runTest('26. Negative x (-8 = -x, -x = -8) counts as solved and negateEquationSides flips signs', () => {
  const p1 = parseLatexEquation('-8 = -x')
  assertEqual(p1.ok, true)
  if (!p1.ok) return
  const s1 = checkSolvedSide(p1.state)
  assertOk(s1 !== null, 'Expected -8 = -x to be solved')
  if (s1) {
    assertEqual(s1.xSide, 'right')
    assertEqual(s1.negativeX, true)
    assertOk(eqF(s1.value, frac(8)), `Expected x = 8, got ${s1.value.n}/${s1.value.d}`)
  }

  const negated = negateEquationSides(p1.state)
  const guarded = guardSolutionPreserved(p1.state, { ok: true, state: negated })
  assertEqual(guarded.ok, true, 'negateEquationSides must preserve solution')
  const s2 = checkSolvedSide(negated)
  assertOk(s2 !== null, 'Expected 8 = x to be solved')
  if (s2) {
    assertEqual(s2.xSide, 'right')
    assertEqual(s2.negativeX, false)
    assertOk(eqF(s2.value, frac(8)), `Expected x = 8, got ${s2.value.n}/${s2.value.d}`)
  }

  const p2 = parseLatexEquation('-x = -8')
  assertEqual(p2.ok, true)
  if (!p2.ok) return
  const s3 = checkSolvedSide(p2.state)
  assertOk(s3 !== null, 'Expected -x = -8 to be solved')
  if (s3) {
    assertEqual(s3.xSide, 'left')
    assertEqual(s3.negativeX, true)
    assertOk(eqF(s3.value, frac(8)), `Expected x = 8, got ${s3.value.n}/${s3.value.d}`)
  }
})

runTest('27. -2x = -13: move -2 right shows -13/-2, fuses to 13/2, then solves', () => {
  const parsed = parseLatexEquation('-2x = -13')
  assertEqual(parsed.ok, true)
  if (!parsed.ok) return
  const eq0 = parsed.state
  const moved = guardSolutionPreserved(
    eq0,
    moveMultiplierAcrossEquals(eq0, 'left', eq0.left.terms[0].id),
  )
  assertEqual(moved.ok, true)
  if (!moved.ok) return
  assertEqual(formatEq(moved.state), 'x = -13/-2', 'must show -13/-2 before fusing')

  const cand = findFusionCandidate(moved.state)
  assertOk(cand !== null && cand.type === 'fraction', 'expected fraction fusion candidate for -13/-2')
  if (!cand) return

  const fused = applyFusion(moved.state, cand)
  assertEqual(fused.ok, true)
  if (!fused.ok) return
  assertEqual(formatEq(fused.state), 'x = 13/2', 'must fuse -13/-2 to 13/2')
  assertEqual(findFusionCandidate(fused.state), null, 'no further fusion after 13/2')

  const solved = checkSolvedSide(fused.state)
  assertOk(solved !== null, 'expected x = 13/2 to be solved')
  if (solved) {
    assertEqual(solved.xSide, 'left')
    assertEqual(solved.negativeX, false)
    assertOk(eqF(solved.value, frac(13, 2)), `Expected 13/2, got ${solved.value.n}/${solved.value.d}`)
  }
})

// Test 28: dividing a zero side still shows 0/k first, then fuses to 0 = solved
runTest('28. (25/13)x = 0: dragging 25/13 right shows x = 0/(25/13), then fuses to x = 0', () => {
  const parsed = parseLatexEquation('25x/13 = 0')
  assertEqual(parsed.ok, true)
  if (!parsed.ok) return
  const fracTerm = parsed.state.left.terms.find((t) => t.kind === 'fraction')!
  const distributed = distributeDivisor(parsed.state, 'left', fracTerm.id)
  assertEqual(distributed.ok, true)
  if (!distributed.ok) return
  const eq = distributed.state
  const xt = eq.left.terms.find((t) => t.kind === 'x')!
  assertOk(xt.kind === 'x' && eqF(xt.coeff, frac(25, 13)), 'expected (25/13)x')

  const moved = guardSolutionPreserved(
    eq,
    moveMultiplierAcrossEquals(eq, 'left', xt.id),
  )
  assertEqual(moved.ok, true)
  if (!moved.ok) return
  const rhs = moved.state.right.terms[0]
  assertEqual(rhs.kind, 'fraction', 'must show 0/(25/13) before fusing')
  if (rhs.kind !== 'fraction') return
  assertEqual(rhs.num.length, 1)
  assertEqual(rhs.den.length, 1)

  const cand = findFusionCandidate(moved.state)
  assertOk(cand !== null && cand.type === 'fraction', '0/(25/13) must auto-fuse')
  if (!cand) return
  const fused = applyFusion(moved.state, cand)
  assertEqual(fused.ok, true)
  if (!fused.ok) return
  assertEqual(formatEq(fused.state), 'x = 0')
  const solved = checkSolvedSide(fused.state)
  assertOk(solved !== null, 'expected x = 0 to be solved')
  if (solved) assertOk(eqF(solved.value, frac(0)), 'expected x = 0')
})

// Test 29: (1/13)x -> x/13 is a manual-only fusion; never automatic
runTest('29. (1/13)x = 2: coeff pill fuses onto x manually to x/13, never auto', () => {
  const parsed = parseLatexEquation('x/13 = 2')
  assertEqual(parsed.ok, true)
  if (!parsed.ok) return
  const fracTerm = parsed.state.left.terms.find((t) => t.kind === 'fraction')!
  const distributed = distributeDivisor(parsed.state, 'left', fracTerm.id)
  assertEqual(distributed.ok, true)
  if (!distributed.ok) return
  const eq = distributed.state
  assertEqual(formatEq(eq), '1/13x = 2')
  assertEqual(findFusionCandidate(eq), null, '(1/13)x must not fuse on its own')

  const xt = eq.left.terms.find((t) => t.kind === 'x')!
  const coeffLoc = { side: 'left' as const, role: 'coeff' as const, termId: xt.id }
  const xLoc = locateTerm(eq, xt.id)!

  // Dropping the coefficient on a different term is rejected
  const other = locateTerm(eq, eq.right.terms[0].id)!
  const bad = manualFusionCheck(eq, coeffLoc, other)
  assertEqual(bad.ok, false)

  const check = manualFusionCheck(eq, coeffLoc, xLoc)
  assertEqual(check.ok, true)
  if (!check.ok) return
  assertEqual(check.candidate.type, 'coeffx')
  const fused = applyFusion(eq, check.candidate)
  assertEqual(fused.ok, true)
  if (!fused.ok) return
  assertEqual(formatEq(fused.state), 'x/13 = 2')
  assertEqual(findFusionCandidate(fused.state), null, 'x/13 must not auto-fuse either')
  const sol = solveLinearEquation(fused.state)
  assertOk(sol !== null && eqF(sol, frac(26)), 'fusion must preserve x = 26')

  // Whole-number coefficients have nothing to fold
  const intParsed = parseLatexEquation('3x = 6')
  assertEqual(intParsed.ok, true)
  if (!intParsed.ok) return
  const ixt = intParsed.state.left.terms.find((t) => t.kind === 'x')!
  const intCheck = manualFusionCheck(
    intParsed.state,
    { side: 'left', role: 'coeff', termId: ixt.id },
    locateTerm(intParsed.state, ixt.id)!,
  )
  assertEqual(intCheck.ok, false)
})

// Test 30: x/n fractions auto-fuse with lone x terms on the same side
runTest('30. 2x = x/5 + 9: moving x/5 left fuses to (9/5)x = 9, solves to x = 5', () => {
  const parsed = parseLatexEquation('2x = x/5 + 9')
  assertEqual(parsed.ok, true)
  if (!parsed.ok) return
  const fracTerm = parsed.state.right.terms.find((t) => t.kind === 'fraction')!
  const moved = guardSolutionPreserved(
    parsed.state,
    moveTermAcrossEquals(parsed.state, 'right', fracTerm.id),
  )
  assertEqual(moved.ok, true)
  if (!moved.ok) return
  assertEqual(formatEq(moved.state), '2x - x/5 = 9')

  const cand = findFusionCandidate(moved.state)
  assertOk(cand !== null && cand.type === 'xfrac', 'expected xfrac fusion candidate')
  if (!cand) return
  const fused = applyFusion(moved.state, cand)
  assertEqual(fused.ok, true)
  if (!fused.ok) return
  assertEqual(formatEq(fused.state), '9/5x = 9')
  const sol = solveLinearEquation(fused.state)
  assertOk(sol !== null && eqF(sol, frac(5)), 'expected x = 5')

  // Finish the solve: drag the 9/5 coefficient across =
  const xt = fused.state.left.terms.find((t) => t.kind === 'x')!
  const divided = guardSolutionPreserved(
    fused.state,
    moveMultiplierAcrossEquals(fused.state, 'left', xt.id),
  )
  assertEqual(divided.ok, true)
  if (!divided.ok) return
  let eq = divided.state
  let c2 = findFusionCandidate(eq)
  while (c2) {
    const f = applyFusion(eq, c2)
    assertEqual(f.ok, true)
    if (f.ok) eq = f.state
    c2 = findFusionCandidate(eq)
  }
  const solved = checkSolvedSide(eq)
  assertOk(solved !== null, 'expected x = 5 to be solved')
  if (solved) assertOk(eqF(solved.value, frac(5)), 'expected x = 5')
})

// Test 31: typed 2x - x/13 = 0 loads unfused, then fuses to (25/13)x = 0
runTest('31. 2x - x/13 = 0: loads as written, xfrac fusion gives (25/13)x = 0', () => {
  const parsed = parseLatexEquation('2x - x/13 = 0')
  assertEqual(parsed.ok, true)
  if (!parsed.ok) return
  assertEqual(parsed.state.left.terms.length, 2, 'typed equation must stay unfused')

  const cand = findFusionCandidate(parsed.state)
  assertOk(cand !== null && cand.type === 'xfrac', 'expected xfrac fusion candidate')
  if (!cand) return
  const fused = applyFusion(parsed.state, cand)
  assertEqual(fused.ok, true)
  if (!fused.ok) return
  assertEqual(formatEq(fused.state), '25/13x = 0')
  const xt = fused.state.left.terms.find((t) => t.kind === 'x')!
  assertOk(xt.kind === 'x' && eqF(xt.coeff, frac(25, 13)), 'expected (25/13)x')
})

// Test 32: fractions with a constant part never xfrac-fuse
runTest('32. 2x = (x + 1)/5: no fusion candidate (fraction has a constant part)', () => {
  const parsed = parseLatexEquation('2x = (x + 1)/5')
  assertEqual(parsed.ok, true)
  if (!parsed.ok) return
  assertEqual(findFusionCandidate(parsed.state), null)
})

// Test 33: dragging x onto its own coeff pill fuses to x/13, same as the reverse
runTest('33. (1/13)x = 2: dragging x onto 1/13 also gives x/13', () => {
  const parsed = parseLatexEquation('x/13 = 2')
  assertEqual(parsed.ok, true)
  if (!parsed.ok) return
  const fracTerm = parsed.state.left.terms.find((t) => t.kind === 'fraction')!
  const distributed = distributeDivisor(parsed.state, 'left', fracTerm.id)
  assertEqual(distributed.ok, true)
  if (!distributed.ok) return
  const eq = distributed.state

  const xt = eq.left.terms.find((t) => t.kind === 'x')!
  const xLoc = locateTerm(eq, xt.id)!
  assertEqual(xLoc.role, 'top')

  const check = manualFusionCheck(eq, xLoc, xLoc)
  assertEqual(check.ok, true)
  if (!check.ok) return
  assertEqual(check.candidate.type, 'coeffx')
  const fused = applyFusion(eq, check.candidate)
  assertEqual(fused.ok, true)
  if (!fused.ok) return
  assertEqual(formatEq(fused.state), 'x/13 = 2')
  const sol = solveLinearEquation(fused.state)
  assertOk(sol !== null && eqF(sol, frac(26)), 'fusion must preserve x = 26')
})

runTest('34. Expand 3(2x - 5) in a numerator while keeping the fraction and other terms', () => {
  const parsed = parseLatexEquation('\\frac{3(2x-5)}{4} - \\frac{x+7}{6} = \\frac{5x-1}{3} + 2')
  if (!parsed.ok) throw new Error(parsed.reason)
  const eq = parsed.state
  const [fraction] = eq.left.terms
  if (fraction.kind !== 'fraction') throw new Error('Expected a fraction')
  const [bracket] = fraction.num
  assertEqual(bracket.kind, 'bracket')

  const result = guardSolutionPreserved(eq, expandBracket(eq, 'left', bracket.id))
  if (!result.ok) throw new Error(result.reason)
  const [expanded] = result.state.left.terms
  if (expanded.kind !== 'fraction') throw new Error('Expected the numerator to stay in its fraction')
  assertEqual(expanded.id, fraction.id)
  assertEqual(expanded.num.map(formatTerm).join(' '), '6x - 15')
  assertEqual(JSON.stringify(expanded.den), JSON.stringify(fraction.den))
  assertEqual(JSON.stringify(result.state.left.terms.slice(1)), JSON.stringify(eq.left.terms.slice(1)))
  assertEqual(JSON.stringify(result.state.right), JSON.stringify(eq.right))
  assertEqual(JSON.stringify(result.state.restrictions), JSON.stringify(eq.restrictions))
})

// Test 35: like terms inside a fraction numerator fuse after expanding a bracket
runTest('35. \\frac{2(x-1)+4}{3} = x - 2: expand then fuse -2 + 4 inside the numerator', () => {
  const parsed = parseLatexEquation('\\frac{2(x-1)+4}{3} = x - 2')
  assertEqual(parsed.ok, true)
  if (!parsed.ok) return
  const eq = parsed.state

  const [fraction] = eq.left.terms
  if (fraction.kind !== 'fraction') throw new Error('Expected a fraction')
  const [bracket] = fraction.num
  assertEqual(bracket.kind, 'bracket')

  const expandedRes = guardSolutionPreserved(
    eq,
    expandBracket(eq, 'left', bracket.id),
  )
  if (!expandedRes.ok) throw new Error(expandedRes.reason)
  const expanded = expandedRes.state

  // The expanded numerator must show the unsimplified step: 2x - 2 + 4
  const [ef] = expanded.left.terms
  if (ef.kind !== 'fraction') throw new Error('Expected the numerator to stay in its fraction')
  assertEqual(ef.num.map(formatTerm).join(' '), '2x - 2 + 4')
  assertEqual(JSON.stringify(ef.den), JSON.stringify(fraction.den))

  // Typed/expanded state may sit unfused until a move happens; the candidate
  // must be found inside the numerator, not at the top level.
  const cand = findFusionCandidate(expanded)
  assertOk(cand !== null, 'expected a fusion candidate inside the numerator')
  if (!cand) return
  assertEqual(cand.type, 'pair')
  if (cand.type !== 'pair') return
  assertEqual(cand.fractionId, ef.id)
  assertEqual(cand.part, 'num')
  assertEqual(cand.kind, 'const')

  const fused = applyFusion(expanded, cand)
  assertEqual(fused.ok, true)
  if (!fused.ok) return
  const [ff] = fused.state.left.terms
  if (ff.kind !== 'fraction') throw new Error('Expected the result to stay a fraction')
  assertEqual(ff.num.map(formatTerm).join(' '), '2x + 2')
  assertEqual(ff.den.map(formatTerm).join(' '), '3')

  // Manual fusion must give the same result, in either drag direction.
  const neg2 = ef.num.find((t) => t.kind === 'const' && t.value.n === -2)!
  const plus4 = ef.num.find((t) => t.kind === 'const' && t.value.n === 4)!
  for (const [dragged, target] of [
    [neg2, plus4],
    [plus4, neg2],
  ] as const) {
    const check = manualFusionCheck(
      expanded,
      locateTerm(expanded, dragged.id)!,
      locateTerm(expanded, target.id)!,
    )
    assertEqual(check.ok, true, 'numerator like terms must fuse manually')
    if (!check.ok) continue
    assertEqual(check.candidate.type, 'pair')
    if (check.candidate.type !== 'pair') continue
    assertEqual(check.candidate.fractionId, ef.id)
    assertEqual(check.candidate.part, 'num')
    const applied = applyFusion(expanded, check.candidate)
    assertEqual(applied.ok, true)
    if (applied.ok) {
      const [mf] = applied.state.left.terms
      if (mf.kind !== 'fraction') throw new Error('Expected the result to stay a fraction')
      assertEqual(mf.num.map(formatTerm).join(' '), '2x + 2')
    }
  }

  // The solution must be unchanged by the fusion.
  const solBefore = solveLinearEquation(expanded)
  const solAfter = solveLinearEquation(fused.state)
  assertOk(solBefore !== null && solAfter !== null, 'both states must be solvable')
  assertOk(eqF(solBefore!, solAfter!), 'fusion must preserve the solution')
})

// Test 36: click-to-split — (4x+5)/6 -> 4x/6 + 5/6 -> (2/3)x + 5/6
runTest('36. x = \\frac{4x+5}{6}: splitFraction splits, fusion reduces each piece', () => {
  const parsed = parseLatexEquation('x = \\frac{4x+5}{6}')
  assertEqual(parsed.ok, true)
  if (!parsed.ok) return
  const eq = parsed.state
  const solBefore = solveLinearEquation(eq)
  assertOk(solBefore !== null && eqF(solBefore, frac(5, 2)), 'expected x = 5/2')

  const fr = eq.right.terms.find((t) => t.kind === 'fraction')
  assertOk(fr !== undefined && fr.kind === 'fraction', 'expected a fraction')
  if (!fr || fr.kind !== 'fraction') return

  // Legality: multi-term numerator over a single nonzero constant denominator
  assertEqual(canSplitFraction(eq, 'right', fr.id), true)
  const single = parseLatexEquation('x = \\frac{4x}{6}')
  assertEqual(single.ok, true)
  if (single.ok) {
    const sFr = single.state.right.terms.find((t) => t.kind === 'fraction')
    assertOk(sFr !== undefined, 'expected a fraction')
    if (sFr) {
      assertEqual(canSplitFraction(single.state, 'right', sFr.id), false)
    }
  }

  // Split keeps the denominator unreduced: two fractions, 4x/6 and 5/6
  const split = splitFraction(eq, 'right', fr.id)
  assertEqual(split.ok, true)
  if (!split.ok) return
  assertEqual(split.state.right.terms.length, 2)
  const [f1, f2] = split.state.right.terms
  assertEqual(f1.kind, 'fraction')
  assertEqual(f2.kind, 'fraction')
  if (f1.kind !== 'fraction' || f2.kind !== 'fraction') return
  assertEqual(f1.num.length, 1)
  assertEqual(f1.num[0].kind, 'x')
  assertEqual(f1.den.length, 1)
  assertEqual(f1.den[0].kind, 'const')
  if (f1.den[0].kind === 'const') {
    assertEqual(f1.den[0].value.n, 6)
  }
  assertEqual(f2.num.length, 1)
  assertEqual(f2.num[0].kind, 'const')

  // Solution is preserved by the split itself
  const checked = guardSolutionPreserved(eq, { ok: true, state: split.state })
  assertEqual(checked.ok, true)

  // Auto-fusion then reduces 4x/6 -> (2/3)x; 5/6 is already reduced
  const cand = findFusionCandidate(split.state)
  assertOk(cand !== null, 'expected a reducible fraction candidate')
  if (!cand) return
  assertEqual(cand.type, 'fraction')
  const fused = applyFusion(split.state, cand)
  assertEqual(fused.ok, true)
  if (!fused.ok) return
  assertEqual(fused.state.right.terms.length, 2)
  const [r1, r2] = fused.state.right.terms
  assertEqual(r1.kind, 'x')
  if (r1.kind === 'x') {
    assertEqual(r1.coeff.n, 2)
    assertEqual(r1.coeff.d, 3)
  }
  assertEqual(r2.kind, 'fraction')
  // Nothing left to fuse
  assertEqual(findFusionCandidate(fused.state), null)
  const solAfter = solveLinearEquation(fused.state)
  assertOk(solAfter !== null && solBefore !== null, 'both states solvable')
  assertOk(eqF(solBefore!, solAfter!), 'split + fuse must preserve the solution')
})

runTest('A floating tile keeps the font and display of its source in a fraction', () => {
  const originalGetComputedStyle = globalThis.getComputedStyle
  const clone = { style: {}, outerHTML: '<span>3</span>' }
  const source = { cloneNode: () => clone } as unknown as HTMLElement
  const fractionTileStyle = { display: 'block', fontSize: '36px', fontWeight: '700', lineHeight: '40px' }
  globalThis.getComputedStyle = () => fractionTileStyle as CSSStyleDeclaration

  try {
    assertEqual(cloneDragTile(source), clone.outerHTML)
    assertEqual(JSON.stringify(clone.style), JSON.stringify(fractionTileStyle))
  } finally {
    globalThis.getComputedStyle = originalGetComputedStyle
  }
})

runTest('Drag source visibility changes with transitions disabled and restores its styles', () => {
  const originalGetComputedStyle = globalThis.getComputedStyle
  const style = { transitionProperty: 'all', visibility: '' }
  const source = { style } as HTMLElement
  const committed: string[] = []
  globalThis.getComputedStyle = () => ({
    getPropertyValue(property: string) {
      assertEqual(property, 'visibility')
      assertEqual(style.transitionProperty, 'none')
      committed.push(style.visibility)
      return style.visibility
    },
  }) as CSSStyleDeclaration

  try {
    const restore = hideDragSource(source)
    assertEqual(style.visibility, 'hidden')
    assertEqual(style.transitionProperty, 'all')
    restore()
    assertEqual(style.visibility, '')
    assertEqual(style.transitionProperty, 'all')
    assertEqual(JSON.stringify(committed), '["hidden",""]')
  } finally {
    globalThis.getComputedStyle = originalGetComputedStyle
  }
})

runTest('Dragging a group hides its entire subtree and restores its original styles', () => {
  const originalGetComputedStyle = globalThis.getComputedStyle
  const style = { transitionProperty: 'all', opacity: '', pointerEvents: '', visibility: '' }
  const source = { style } as HTMLElement
  const committed: string[] = []
  globalThis.getComputedStyle = () => ({
    getPropertyValue(property: string) {
      assertEqual(property, 'opacity')
      assertEqual(style.transitionProperty, 'none')
      committed.push(style.opacity)
      return style.opacity
    },
  }) as CSSStyleDeclaration

  try {
    const restore = hideDragSource(source, true)
    assertEqual(style.opacity, '0')
    assertEqual(style.pointerEvents, 'none')
    assertEqual(style.visibility, '')
    restore()
    assertEqual(style.opacity, '')
    assertEqual(style.pointerEvents, '')
    assertEqual(style.transitionProperty, 'all')
    assertEqual(JSON.stringify(committed), '["0",""]')
  } finally {
    globalThis.getComputedStyle = originalGetComputedStyle
  }
})

// Test 37: bracketed numerator (2x-2+4)/3 = x-2 fuses inside brackets and blocks moving inner terms out
runTest('37. (2x-2+4)/3 = x-2: fuses inside bracketed numerator and blocks moving inner terms', () => {
  const parsed = parseLatexEquation('(2x-2+4)/3 = x-2')
  assertEqual(parsed.ok, true)
  if (!parsed.ok) return
  const eq = parsed.state
  const solBefore = solveLinearEquation(eq)
  const [fr] = eq.left.terms
  assertEqual(fr.kind, 'fraction')
  if (fr.kind !== 'fraction') return
  const [br] = fr.num
  assertEqual(br.kind, 'bracket', 'numerator must stay wrapped in brackets on load')
  if (br.kind !== 'bracket') return
  assertEqual(br.inner.map(formatTerm).join(' '), '2x - 2 + 4')

  // Auto-fusion candidate must be found inside the bracket
  const cand = findFusionCandidate(eq)
  assertOk(cand !== null && cand.type === 'pair', 'expected pair fusion candidate inside bracket')
  if (!cand || cand.type !== 'pair') return
  assertEqual(cand.bracketId, br.id)
  assertEqual(cand.kind, 'const')

  const fused = applyFusion(eq, cand)
  assertEqual(fused.ok, true)
  if (!fused.ok) return
  const [ff] = fused.state.left.terms
  assertEqual(ff.kind, 'fraction')
  if (ff.kind !== 'fraction') return
  const [fb] = ff.num
  assertEqual(fb.kind, 'bracket', 'bracket must stay around (2x + 2)')
  if (fb.kind !== 'bracket') return
  assertEqual(fb.inner.map(formatTerm).join(' '), '2x + 2')

  // Manual fusion dragging -2 onto +4 (and reverse) must fuse identically
  const neg2 = br.inner.find((t) => t.kind === 'const' && t.value.n === -2)!
  const plus4 = br.inner.find((t) => t.kind === 'const' && t.value.n === 4)!
  for (const [dragged, target] of [
    [neg2, plus4],
    [plus4, neg2],
  ] as const) {
    const check = manualFusionCheck(
      eq,
      locateTerm(eq, dragged.id)!,
      locateTerm(eq, target.id)!,
    )
    assertEqual(check.ok, true, 'like terms inside bracket must fuse manually')
    if (!check.ok) continue
    const applied = applyFusion(eq, check.candidate)
    assertEqual(applied.ok, true)
    if (applied.ok) {
      const [mf] = applied.state.left.terms
      if (mf.kind !== 'fraction' || mf.num[0].kind !== 'bracket') {
        throw new Error('Expected bracketed numerator to remain intact')
      }
      assertEqual(mf.num[0].inner.map(formatTerm).join(' '), '2x + 2')
    }
  }

  // Moving -2 out of the bracketed numerator across = must stay BLOCKED and name 3
  const blockedNum = moveTermAcrossEquals(eq, 'left', neg2.id)
  assertEqual(blockedNum.ok, false)
  if (!blockedNum.ok) {
    assertOk(blockedNum.reason.includes('3'), `expected reason to name 3, got: ${blockedNum.reason}`)
  }

  // Moving -2 out of 5(x - 2) must stay BLOCKED and name 5(x - 2)
  const brEq = parseLatexEquation('5(x - 2) = 2x + 11')
  assertEqual(brEq.ok, true)
  if (brEq.ok && brEq.state.left.terms[0].kind === 'bracket') {
    const innerNeg2 = brEq.state.left.terms[0].inner.find((t) => t.kind === 'const')!
    const blockedBr = moveTermAcrossEquals(brEq.state, 'left', innerNeg2.id)
    assertEqual(blockedBr.ok, false)
    if (!blockedBr.ok) {
      assertOk(
        blockedBr.reason.includes('5(x - 2)'),
        `expected reason to name 5(x - 2), got: ${blockedBr.reason}`,
      )
    }
  }

  const solAfter = solveLinearEquation(fused.state)
  assertOk(solBefore !== null && solAfter !== null && eqF(solBefore, solAfter), 'solution must stay equal')
})

// Test 38: x = (4x+5)/6 (bracketed numerator) splits into 4x/6 + 5/6, fuses to (2/3)x + 5/6 (const tile)
runTest('38. x = (4x+5)/6: splits bracketed numerator, reduces 4x/6, collapses +5/6 to const tile', () => {
  const parsed = parseLatexEquation('x = (4x+5)/6')
  assertEqual(parsed.ok, true)
  if (!parsed.ok) return
  const eq = parsed.state
  const solBefore = solveLinearEquation(eq)
  const [fr] = eq.right.terms
  assertEqual(fr.kind, 'fraction')
  if (fr.kind !== 'fraction') return

  assertEqual(canSplitFraction(eq, 'right', fr.id), true, '(4x+5)/6 must be splittable')
  const split = splitFraction(eq, 'right', fr.id)
  assertEqual(split.ok, true)
  if (!split.ok) return
  assertEqual(split.state.right.terms.length, 2)
  assertEqual(formatEq(split.state), 'x = 4x/6 + 5/6')

  const cand = findFusionCandidate(split.state)
  assertOk(cand !== null && cand.type === 'fraction', '4x/6 must fuse')
  if (!cand) return
  const fused = applyFusion(split.state, cand)
  assertEqual(fused.ok, true)
  if (!fused.ok) return

  const collapsed = collapseSplitConstFractions(
    fused.state,
    'right',
    new Set(split.splitIds),
  )
  assertEqual(collapsed.changed, true, '5/6 from split must collapse into a single const tile')
  const [r1, r2] = collapsed.state.right.terms
  assertEqual(r1.kind, 'x')
  if (r1.kind === 'x') {
    assertOk(eqF(r1.coeff, frac(2, 3)), `expected 2/3x, got ${r1.coeff.n}/${r1.coeff.d}x`)
  }
  assertEqual(r2.kind, 'const', '+5/6 must become one const orange tile')
  if (r2.kind === 'const') {
    assertOk(eqF(r2.value, frac(5, 6)), `expected 5/6, got ${r2.value.n}/${r2.value.d}`)
  }
  const solAfter = solveLinearEquation(collapsed.state)
  assertOk(solBefore !== null && solAfter !== null && eqF(solBefore, solAfter), 'solution must stay 5/2')
})

// Test 39: 2(x-1)/3 and (2(x-1))/3 distribute denominator to (2/3)(x-1)
runTest('39. 2(x-1)/3 and (2(x-1))/3: distribute 3 gives (2/3)(x-1)', () => {
  for (const input of ['2(x-1)/3 = 1', '(2(x-1))/3 = 1']) {
    const parsed = parseLatexEquation(input)
    assertEqual(parsed.ok, true)
    if (!parsed.ok) continue
    const [fr] = parsed.state.left.terms
    assertEqual(fr.kind, 'fraction')
    if (fr.kind !== 'fraction') continue
    assertEqual(canSplitFraction(parsed.state, 'left', fr.id), false)
    assertEqual(canDistributeBracketFraction(parsed.state, 'left', fr.id), true)
    const dist = distributeDivisor(parsed.state, 'left', fr.id)
    assertEqual(dist.ok, true)
    if (!dist.ok) continue
    assertEqual(dist.state.left.terms.length, 1)
    const [br] = dist.state.left.terms
    assertEqual(br.kind, 'bracket')
    if (br.kind === 'bracket') {
      assertOk(eqF(bracketFactor(br), frac(2, 3)), `expected 2/3 factor for ${input}`)
    }
    assertEqual(formatEq(dist.state), '2/3(x - 1) = 1')
  }
})

// Test 40: Undo snapshot preserves splitIds and fraction fusion targets numId/denId
runTest('40. x = (4x+5)/6: splitIds match both pieces and fusion targets 4x numId & 6 denId', () => {
  const parsed = parseLatexEquation('x = (4x+5)/6')
  assertEqual(parsed.ok, true)
  if (!parsed.ok) return
  const fr = parsed.state.right.terms[0]
  assertEqual(fr.kind, 'fraction')
  if (fr.kind !== 'fraction') return

  const split = splitFraction(parsed.state, 'right', fr.id)
  assertEqual(split.ok, true)
  if (!split.ok) return

  // Both split fraction terms must be represented in splitIds so Undo restores
  // their single-tile coral/orange style instead of grey fraction blocks.
  const splitSet = new Set(split.splitIds)
  assertEqual(split.splitIds.length, 2)
  assertEqual(split.state.right.terms.length, 2)
  for (const t of split.state.right.terms) {
    assertOk(splitSet.has(t.id), `expected splitIds to include ${t.id}`)
  }

  // The fraction fusion candidate must point to the individual numerator (4x)
  // and denominator (6) ids so anim-fuse-down / anim-fuse-up slide them together.
  const [f1, f2] = split.state.right.terms
  assertOk(f1.kind === 'fraction' && f2.kind === 'fraction', 'expected two split fractions')
  if (f1.kind !== 'fraction' || f2.kind !== 'fraction') return

  const cand = findFusionCandidate(split.state)
  assertOk(cand !== null && cand.type === 'fraction', 'expected fraction fusion candidate for 4x/6')
  if (!cand || cand.type !== 'fraction') return
  assertEqual(cand.fractionId, f1.id)
  assertEqual(cand.numId, f1.num[0].id)
  assertEqual(cand.denId, f1.den[0].id)

  // Moving 4x/6 across = does not mutate the split fraction id, so restoring
  // splitIds on Undo brings back the exact same coral/orange tile style.
  const fused = applyFusion(split.state, cand)
  assertEqual(fused.ok, true)
  if (!fused.ok) return
  assertEqual(formatEq(fused.state), 'x = 2/3x + 5/6')
  // Wait: +5/6 is still in splitIds before collapsing
  assertOk(splitSet.has(f2.id), 'splitIds must keep +5/6 id for Undo restoration')
})

// Test 41: splitPiece lives on the AST Term so Undo, Swap, negate, and chained moves share the exact same tile style
runTest('41. splitPiece persists on Term across clone/Undo, Swap, negate, move, and collapse', () => {
  // Start with another move before splitting: 2x = (4x+5)/6 + 1 -> move +1 left
  const parsed = parseLatexEquation('2x = (4x+5)/6 + 1')
  assertEqual(parsed.ok, true)
  if (!parsed.ok) return
  const plus1 = parsed.state.right.terms.find((t) => t.kind === 'const')!
  const afterMove = moveTermAcrossEquals(parsed.state, 'right', plus1.id)
  assertEqual(afterMove.ok, true)
  if (!afterMove.ok) return

  const fr = afterMove.state.right.terms.find((t) => t.kind === 'fraction')!
  assertEqual(isSplitFractionTile(fr), false, 'unsplit fraction must not use split-tile style')

  const split = splitFraction(afterMove.state, 'right', fr.id)
  assertEqual(split.ok, true)
  if (!split.ok) return
  const [f1, f2] = split.state.right.terms
  assertEqual(isSplitFractionTile(f1), true, '4x/6 must render as a coral split tile')
  assertEqual(isSplitFractionTile(f2), true, '+5/6 must render as one orange split tile')

  // Normal unsplit simple fraction like x/3 must stay false
  const normal = parseLatexEquation('x/3 = 2')
  assertEqual(normal.ok, true)
  if (normal.ok) {
    assertEqual(isSplitFractionTile(normal.state.left.terms[0]), false, 'normal x/3 must not be marked splitPiece')
  }

  // Preserved across cloneState (Undo snapshot), swapEquationSides, negateEquationSides, and moveTermAcrossEquals
  const undoSnap = cloneState(split.state)
  assertOk(
    undoSnap.right.terms.every((t) => isSplitFractionTile(t)),
    'Undo snapshot must keep splitPiece on both 4x/6 and +5/6',
  )
  const swapped = swapEquationSides(split.state)
  assertOk(
    swapped.left.terms.every((t) => isSplitFractionTile(t)),
    'swapEquationSides must preserve splitPiece',
  )
  const negated = negateEquationSides(split.state)
  assertOk(
    negated.right.terms.every((t) => isSplitFractionTile(t)),
    'negateEquationSides must preserve splitPiece',
  )
  const movedSplit = moveTermAcrossEquals(split.state, 'right', f2.id)
  assertEqual(movedSplit.ok, true)
  if (movedSplit.ok) {
    const movedPiece = movedSplit.state.left.terms[movedSplit.state.left.terms.length - 1]
    assertEqual(isSplitFractionTile(movedPiece), true, 'moving a split piece across = must preserve splitPiece')
  }

  // Collapsing works purely from splitPiece (without needing transient splitIds) after Undo -> re-fuse
  const cand = findFusionCandidate(undoSnap)
  assertOk(cand !== null && cand.type === 'fraction', 'expected 4x/6 fusion candidate')
  if (!cand) return
  const fused = applyFusion(undoSnap, cand)
  assertEqual(fused.ok, true)
  if (!fused.ok) return
  const collapsed = collapseSplitConstFractions(fused.state, 'right')
  assertEqual(collapsed.changed, true, 'collapseSplitConstFractions must collapse splitPiece const without splitIds')
  assertEqual(collapsed.state.right.terms[1].kind, 'const', '+5/6 must collapse into one orange const tile')
})

// Test 42: split pieces share identical normal tile style rules across split, pause, Undo, Reset, and final
runTest('42. (3x+5)/2 = x+4: split pieces share normal tile font/size class from frame 1', () => {
  const constCls = termTileClass('const', true, false)
  const xCls = termTileClass('x', true, false)
  assertOk(constCls.includes('text-3xl') && constCls.includes('sm:text-5xl'), 'const tile must use text-3xl sm:text-5xl')
  assertOk(xCls.includes('text-3xl') && xCls.includes('sm:text-5xl'), 'x tile must use text-3xl sm:text-5xl')
  assertOk(constCls.includes('px-4 py-2.5 sm:px-5 sm:py-3'), 'const tile must use normal padding')
  assertOk(xCls.includes('px-4 py-2.5 sm:px-5 sm:py-3'), 'x tile must use normal padding')
  assertOk(constCls.includes('bg-[var(--tile-const)]'), 'const tile must use orange tile background')
  assertOk(xCls.includes('bg-[var(--tile-x)]'), 'x tile must use coral tile background')
  assertEqual(
    termTileClass('const', false, false),
    termTileClass('x', false, false),
    'minimal mode classes must match identically between const and x tiles',
  )
  assertOk(termTileClass('const', true, true).includes('bg-[#7482C4]'), 'fusing const tile must turn periwinkle')
  assertOk(termTileClass('x', true, true).includes('bg-[#7482C4]'), 'fusing x tile must turn periwinkle')

  const parsed = parseLatexEquation('(3x+5)/2 = x+4')
  assertEqual(parsed.ok, true)
  if (!parsed.ok) return
  const fr = parsed.state.left.terms[0]
  assertEqual(fr.kind, 'fraction')
  if (fr.kind !== 'fraction') return

  const split = splitFraction(parsed.state, 'left', fr.id)
  assertEqual(split.ok, true)
  if (!split.ok) return
  const [p1, p2] = split.state.left.terms
  assertEqual(isSplitFractionTile(p1), true, '3x/2 must use shared tile path from frame 1')
  assertEqual(isSplitFractionTile(p2), true, '+5/2 must use shared tile path from frame 1')
  assertEqual(findFusionCandidate(split.state), null, '3x/2 and +5/2 are already reduced')

  // Collapsing +5/2 turns it into a normal const tile with the exact same termTileClass
  const collapsed = collapseSplitConstFractions(split.state, 'left')
  assertEqual(collapsed.changed, true)
  assertEqual(collapsed.state.left.terms[1].kind, 'const')
  const undoSnap = cloneState(split.state)
  assertOk(undoSnap.left.terms.every((t) => isSplitFractionTile(t)), 'Undo keeps split tile style')
  assertEqual(isSplitFractionTile(parsed.state.left.terms[0]), false, 'Reset restores original fraction')
})

// Test 43: ((x+1)(x+2))/((x+1)(x+3)) = 2 — cancel first, solve to x = -4
runTest('43. ((x+1)(x+2))/((x+1)(x+3)) = 2: cancel first, restrictions x ≠ -1, -3, solves to x = -4', () => {
  const parsed = parseLatexEquation('((x+1)(x+2))/((x+1)(x+3)) = 2')
  assertEqual(parsed.ok, true, 'should accept cancelling rational equation')
  if (!parsed.ok) return
  const eq0 = parsed.state
  assertEqual(
    JSON.stringify(eq0.restrictions),
    JSON.stringify(['x ≠ -1', 'x ≠ -3']),
    'must carry both x ≠ -1 and x ≠ -3 from load',
  )
  // Manual only: never offered by findFusionCandidate
  assertEqual(findFusionCandidate(eq0), null, 'common factor must NEVER auto-cancel')

  const fr = eq0.left.terms[0]
  assertEqual(fr.kind, 'fraction')
  if (fr.kind !== 'fraction') return
  const numProd = fr.num[0]
  const denProd = fr.den[0]
  assertOk(numProd.kind === 'bracket' && numProd.product === true, 'num must be a product bracket')
  assertOk(denProd.kind === 'bracket' && denProd.product === true, 'den must be a product bracket')
  if (numProd.kind !== 'bracket' || denProd.kind !== 'bracket') return

  const numX1 = numProd.inner[0]
  const denX1 = denProd.inner[0]
  const check = manualFusionCheck(
    eq0,
    locateTerm(eq0, numX1.id)!,
    locateTerm(eq0, denX1.id)!,
  )
  assertEqual(check.ok, true, 'dragging (x+1) onto matching (x+1) must be allowed')
  if (!check.ok || check.candidate.type !== 'cancel') return

  const cancelled = applyFusion(eq0, check.candidate)
  assertEqual(cancelled.ok, true)
  if (!cancelled.ok) return
  assertEqual(
    JSON.stringify(cancelled.state.restrictions),
    JSON.stringify(['x ≠ -1', 'x ≠ -3']),
    'restrictions must remain after cancelling',
  )
  // Solve: (x+2)/(x+3) = 2 -> move (x+3) right -> x+2 = 2(x+3) -> expand -> solve x = -4
  const fr2 = cancelled.state.left.terms[0]
  const cleared = guardSolutionPreserved(
    cancelled.state,
    moveDivisorAcrossEquals(cancelled.state, 'left', fr2.id),
  )
  assertEqual(cleared.ok, true)
  if (!cleared.ok) return
  assertEqual(formatEq(cleared.state), 'x + 2 = 2(x + 3)', 'no extra brackets after moving denominator')
  const rhsBr = cleared.state.right.terms[0]
  const expanded = expandBracket(cleared.state, 'right', rhsBr.id)
  assertEqual(expanded.ok, true)
  if (!expanded.ok) return
  const sol = solveLinearEquation(expanded.state)
  assertOk(sol !== null && eqF(sol, frac(-4)), `expected x = -4, got ${sol ? `${sol.n}/${sol.d}` : 'null'}`)
})

// Test 44: move denominator first, block expanding while (x+1) is on both sides, move (x+1) back, cancel -> x = -4
runTest('44. ((x+1)(x+2))/((x+1)(x+3)) = 2: move denominator, block expand, move (x+1) back, cancel -> x = -4', () => {
  const parsed = parseLatexEquation('((x+1)(x+2))/((x+1)(x+3)) = 2')
  assertEqual(parsed.ok, true)
  if (!parsed.ok) return
  const eq0 = parsed.state
  const fr = eq0.left.terms[0]
  const cleared = guardSolutionPreserved(
    eq0,
    moveDivisorAcrossEquals(eq0, 'left', fr.id),
  )
  assertEqual(cleared.ok, true)
  if (!cleared.ok) return
  assertEqual(formatEq(cleared.state), '(x + 1)(x + 2) = 2(x + 1)(x + 3)')

  // Expanding on either side while (x+1) is on both sides must be blocked
  const rightProd = cleared.state.right.terms[0]
  assertOk(rightProd.kind === 'bracket' && rightProd.product === true, 'right side must be a product bracket')
  if (rightProd.kind !== 'bracket') return
  const blockedExpand = expandBracket(cleared.state, 'right', rightProd.id)
  assertEqual(blockedExpand.ok, false, 'expanding must be blocked while (x+1) is on both sides')
  if (!blockedExpand.ok) {
    assertEqual(blockedExpand.reason, 'Move (x+1) left and cancel it first.')
  }

  // Move (x+1) back left
  const rightX1 = rightProd.inner[0]
  const movedBack = guardSolutionPreserved(
    cleared.state,
    moveBracketOnlyAcrossEquals(cleared.state, 'right', rightX1.id),
  )
  assertEqual(movedBack.ok, true)
  if (!movedBack.ok) return
  const frBack = movedBack.state.left.terms[0]
  assertEqual(frBack.kind, 'fraction')
  if (frBack.kind !== 'fraction') return
  const numProd = frBack.num[0]
  assertOk(numProd.kind === 'bracket' && numProd.product === true, 'numerator must be a product bracket')
  if (numProd.kind !== 'bracket') return
  const numX1 = numProd.inner[0]
  const denX1 = frBack.den[0]

  const check = manualFusionCheck(
    movedBack.state,
    locateTerm(movedBack.state, numX1.id)!,
    locateTerm(movedBack.state, denX1.id)!,
  )
  assertEqual(check.ok, true, 'expected manual cancel after moving (x+1) back')
  if (!check.ok || check.candidate.type !== 'cancel') return
  const cancelled = applyFusion(movedBack.state, check.candidate)
  assertEqual(cancelled.ok, true)
  if (!cancelled.ok) return
  assertEqual(formatEq(cancelled.state), 'x + 2 = 2(x + 3)', 'cancel must unwrap to x + 2 = 2(x + 3)')
  assertEqual(
    JSON.stringify(cancelled.state.restrictions),
    JSON.stringify(['x ≠ -1', 'x ≠ -3']),
  )
  const sol = solveLinearEquation(cancelled.state)
  assertOk(sol !== null && eqF(sol, frac(-4)), `expected x = -4, got ${sol ? `${sol.n}/${sol.d}` : 'null'}`)
})

// Test 45: (x+1+2)/(x+1) = 2 must NOT cancel, and non-linear equations stay blocked
runTest('45. (x+1+2)/(x+1) = 2 must NOT cancel; other non-linear equations stay rejected', () => {
  const parsed = parseLatexEquation('(x+1+2)/(x+1) = 2')
  assertEqual(parsed.ok, true)
  if (!parsed.ok) return
  const fr = parsed.state.left.terms[0]
  assertEqual(fr.kind, 'fraction')
  if (fr.kind !== 'fraction') return
  const check = manualFusionCheck(
    parsed.state,
    locateTerm(parsed.state, fr.num[0].id)!,
    locateTerm(parsed.state, fr.den[0].id)!,
  )
  assertEqual(check.ok, false, '(x+1+2)/(x+1) must NOT cancel')

  // Non-cancelling products and quadratics remain blocked
  for (const bad of [
    '(x+1)(x+2) = 2',
    '((x+1)(x+2))/(x+3) = 2',
    'x^2 = 4',
  ]) {
    const res = parseLatexEquation(bad)
    assertEqual(res.ok, false, `expected "${bad}" to be rejected`)
  }
})

// Test 46: product factors never get a leading '+' between them (only sums do)
runTest('46. product factors omit leading "+" across load, variants, moves, Undo, and Reset', () => {
  // Rendering rule: sums show '+' for idx > 0; products never show leading '+'
  assertEqual(shouldShowLeadingSign(0, false), false, 'first term of sum has no leading +')
  assertEqual(shouldShowLeadingSign(1, false), true, 'later term of sum shows leading +')
  assertEqual(shouldShowLeadingSign(2, false), true, 'third term of sum shows leading +')
  assertEqual(shouldShowLeadingSign(0, true), false, 'first factor of product has no leading +')
  assertEqual(shouldShowLeadingSign(1, true), false, 'second factor of product has no leading +')
  assertEqual(shouldShowLeadingSign(2, true), false, 'third factor of product has no leading +')

  const variants: Array<[string, string]> = [
    ['((x+1)(x+2))/((x+1)(x+3))=2', '(x + 1)(x + 2)/(x + 1)(x + 3) = 2'],
    ['\\frac{(x+1)(x+2)}{(x+1)(x+3)}=2', '(x + 1)(x + 2)/(x + 1)(x + 3) = 2'],
    ['\\frac{\\left(x+1\\right)\\left(x+2\\right)}{\\left(x+1\\right)\\left(x+3\\right)}=2', '(x + 1)(x + 2)/(x + 1)(x + 3) = 2'],
    ['((x-1)(x+2))/((x-1)(x-3))=2', '(x - 1)(x + 2)/(x - 1)(x - 3) = 2'],
    ['((x+1)(x-2))/((x+1)(x+3))=2', '(x + 1)(x - 2)/(x + 1)(x + 3) = 2'],
  ]
  for (const [input, expected] of variants) {
    const res = parseLatexEquation(input)
    assertEqual(res.ok, true, `expected "${input}" to parse`)
    if (!res.ok) continue
    assertEqual(formatEq(res.state), expected, `unexpected format for "${input}"`)
    const fr = res.state.left.terms[0]
    assertEqual(fr.kind, 'fraction')
    if (fr.kind !== 'fraction') continue
    assertOk(fr.num[0].kind === 'bracket' && fr.num[0].product === true, 'num must stay a product bracket')
    assertOk(fr.den[0].kind === 'bracket' && fr.den[0].product === true, 'den must stay a product bracket')
  }

  // Raw $$ delimiters are rejected by parseLatexEquation
  const withDollars = parseLatexEquation('$$((x+1)(x+2))/((x+1)(x+3))=2$$')
  assertEqual(withDollars.ok, false, 'raw $$ delimiters are not parsed directly')

  // Moving the whole fraction across '=', moving denominator, Undo, and Reset preserve product structure
  const parsed = parseLatexEquation('((x+1)(x+2))/((x+1)(x+3))=2')
  assertEqual(parsed.ok, true)
  if (!parsed.ok) return
  const initialSnapshot = cloneState(parsed.state)
  const fr0 = parsed.state.left.terms[0]
  assertEqual(fr0.kind, 'fraction')
  if (fr0.kind !== 'fraction') return

  const movedFrac = moveTermAcrossEquals(parsed.state, 'left', fr0.id)
  assertEqual(movedFrac.ok, true, 'moving fraction right should succeed')
  if (movedFrac.ok) {
    assertEqual(formatEq(movedFrac.state), '0 = 2 - (x + 1)(x + 2)/(x + 1)(x + 3)')
    const movedFr = movedFrac.state.right.terms[1]
    assertEqual(movedFr.kind, 'fraction')
    if (movedFr.kind === 'fraction') {
      assertOk(movedFr.num[0].kind === 'bracket' && movedFr.num[0].product === true, 'moved num stays product')
      assertOk(movedFr.den[0].kind === 'bracket' && movedFr.den[0].product === true, 'moved den stays product')
    }
  }

  const movedDen = moveDivisorAcrossEquals(parsed.state, 'left', fr0.id)
  assertEqual(movedDen.ok, true, 'moving denominator right should succeed')
  if (movedDen.ok) {
    assertEqual(formatEq(movedDen.state), '(x + 1)(x + 2) = 2(x + 1)(x + 3)')
    assertOk(movedDen.state.left.terms[0].kind === 'bracket' && movedDen.state.left.terms[0].product === true, 'left side stays product')
    assertOk(movedDen.state.right.terms[0].kind === 'bracket' && movedDen.state.right.terms[0].product === true, 'right side stays product')
  }

  // Undo / Reset snapshots preserve product brackets and have no '+' between factors
  assertEqual(formatEq(initialSnapshot), '(x + 1)(x + 2)/(x + 1)(x + 3) = 2')
  const resetFr = initialSnapshot.left.terms[0]
  assertOk(
    resetFr.kind === 'fraction' &&
      resetFr.num[0].kind === 'bracket' &&
      resetFr.num[0].product === true &&
      resetFr.den[0].kind === 'bracket' &&
      resetFr.den[0].product === true,
    'Undo/Reset preserves product brackets',
  )
})

// Test 47: whole-equation scale rule (scale 1 when it fits, single uniform factor when overflowing)
runTest('47. computeEquationScale keeps scale 1 when fitting and scales uniformly on overflow', () => {
  assertEqual(computeEquationScale(900, 600), 1, 'equation fitting comfortably stays at scale 1')
  assertEqual(computeEquationScale(600, 600), 1, 'exact fit stays at scale 1')
  assertEqual(computeEquationScale(0, 600), 1, 'zero available width defaults to scale 1')
  assertEqual(computeEquationScale(600, 0), 1, 'zero natural width defaults to scale 1')
  assertEqual(computeEquationScale(500, 1000), 0.5, '2x overflow scales whole equation by 0.5')
  assertEqual(computeEquationScale(320, 800), 0.4, 'narrow window scales uniformly')
  assertEqual(computeEquationScale(200, 1000), 0.32, 'extreme overflow clamps at 0.32 minimum')
})

// Test 48: shared canSplitDenominator matches click behavior for every fraction case
runTest('48. canSplitDenominator agrees with split/distribute click for -x/3, x/3, (4x+5)/6, 2(x-1)/3, and blocked cases', () => {
  const splitAllowed: Array<[string, 'left' | 'right', string]> = [
    ['-\\frac{x}{3} = \\frac{79}{12}', 'left', '-x/3'],
    ['\\frac{x}{3} = 2', 'left', 'x/3'],
    ['x = \\frac{4x+5}{6}', 'right', '(4x+5)/6'],
    ['\\frac{2(x-1)}{3} = 4', 'left', '2(x-1)/3'],
  ]
  for (const [latex, side, label] of splitAllowed) {
    const parsed = parseLatexEquation(latex)
    assertEqual(parsed.ok, true, `${label} should parse`)
    if (!parsed.ok) continue
    const fr = parsed.state[side].terms[0]
    assertEqual(fr.kind, 'fraction', `${label} should be a fraction`)
    if (fr.kind !== 'fraction') continue
    const hint = canSplitDenominator(parsed.state, side, fr.id)
    const outcome = canSplitFraction(parsed.state, side, fr.id)
      ? splitFraction(parsed.state, side, fr.id)
      : distributeDivisor(parsed.state, side, fr.id)
    assertEqual(hint, true, `bubble should show for ${label}`)
    assertEqual(outcome.ok, hint, `click result must match hint for ${label}`)
  }

  // Blocked denominator cases: hint must be false and click must fail
  const blocked: Array<[string, 'left' | 'right', string]> = [
    ['\\frac{12}{x-1} = 4', 'left', '12/(x-1)'],
    ['((x+1)(x+2))/((x+1)(x+3)) = 2', 'left', '((x+1)(x+2))/((x+1)(x+3))'],
  ]
  for (const [latex, side, label] of blocked) {
    const parsed = parseLatexEquation(latex)
    assertEqual(parsed.ok, true, `${label} should parse`)
    if (!parsed.ok) continue
    const fr = parsed.state[side].terms[0]
    assertEqual(fr.kind, 'fraction', `${label} should be a fraction`)
    if (fr.kind !== 'fraction') continue
    const hint = canSplitDenominator(parsed.state, side, fr.id)
    const outcome = canSplitFraction(parsed.state, side, fr.id)
      ? splitFraction(parsed.state, side, fr.id)
      : distributeDivisor(parsed.state, side, fr.id)
    assertEqual(hint, false, `no bubble should show for ${label}`)
    assertEqual(outcome.ok, hint, `click result must match hint for ${label}`)
  }
})

console.log(`\nSummary: ${passed} passed, ${failed} failed`)
if (failed > 0) throw new Error(`${failed} test(s) failed`)
