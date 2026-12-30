import {
  clampZoom,
  DOT_GRID_STEP,
  dotGridMetrics,
  MAX_ZOOM,
  MIN_ZOOM,
  nextCardWorldPosition,
  panCamera,
  pointDistance,
  pointMidpoint,
  screenToWorld,
  wheelZoomFactor,
  worldToScreen,
  zoomAtPoint,
  type Camera,
} from './canvasMath.ts'
import { convertSlashesToFractions } from './formatLatex.ts'
import {
  applyUndo,
  duplicateCard,
  pasteCard,
  pushUndo,
  upsertDefinition,
  type UndoEntry,
} from './cardOps.ts'
import { computeSnap, type CardRect } from './snapMath.ts'
import {
  parseDefinition,
  substituteOneVariable,
  substituteVariables,
  type VarDefinition,
} from './variables.ts'
import type { SandboxCard } from './sessionState.ts'

function assertEqual<T>(actual: T, expected: T, msg = '') {
  if (actual !== expected) {
    throw new Error(
      `${msg ? `${msg}: ` : ''}expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    )
  }
}

function assertClose(actual: number, expected: number, msg = '', eps = 1e-6) {
  if (Math.abs(actual - expected) > eps) {
    throw new Error(`${msg ? `${msg}: ` : ''}expected ~${expected}, got ${actual}`)
  }
}

function assertOk(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg)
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

runTest('1. screenToWorld and worldToScreen are exact inverses', () => {
  const cam: Camera = { x: 145, y: -88, zoom: 1.75 }
  const screen = { x: 420, y: 310 }
  const world = screenToWorld(screen, cam)
  const roundTrip = worldToScreen(world, cam)
  assertClose(roundTrip.x, screen.x, 'round-trip x')
  assertClose(roundTrip.y, screen.y, 'round-trip y')
})

runTest('2. panCamera shifts screen position without changing zoom', () => {
  const cam: Camera = { x: 20, y: -15, zoom: 2 }
  const next = panCamera(cam, 60, -40)
  assertEqual(next.x, 80)
  assertEqual(next.y, -55)
  assertEqual(next.zoom, 2)
})

runTest('3. zoomAtPoint keeps the world point under the cursor fixed', () => {
  const cam: Camera = { x: -120, y: 75, zoom: 1 }
  const cursor = { x: 350, y: 240 }
  const before = screenToWorld(cursor, cam)

  const zoomedIn = zoomAtPoint(cam, cursor, 2.5)
  const afterIn = screenToWorld(cursor, zoomedIn)
  assertClose(afterIn.x, before.x, 'zoom in pins world x')
  assertClose(afterIn.y, before.y, 'zoom in pins world y')
  assertEqual(zoomedIn.zoom, 2.5)

  const zoomedOut = zoomAtPoint(zoomedIn, cursor, 0.4)
  const afterOut = screenToWorld(cursor, zoomedOut)
  assertClose(afterOut.x, before.x, 'zoom out pins world x')
  assertClose(afterOut.y, before.y, 'zoom out pins world y')
  assertEqual(zoomedOut.zoom, 0.4)
})

runTest('4. clampZoom enforces MIN_ZOOM, MAX_ZOOM, and rejects non-finite values', () => {
  assertEqual(clampZoom(0.01), MIN_ZOOM)
  assertEqual(clampZoom(100), MAX_ZOOM)
  assertEqual(clampZoom(1.25), 1.25)
  assertEqual(clampZoom(Number.NaN), 1)
  assertEqual(clampZoom(Number.POSITIVE_INFINITY), 1)

  const cam: Camera = { x: 0, y: 0, zoom: MIN_ZOOM }
  assertEqual(zoomAtPoint(cam, { x: 100, y: 100 }, 0.01), cam, 'at min zoom, camera stays unchanged')
})

runTest('5. dotGridMetrics scales spacing and wraps offset cleanly', () => {
  const m1 = dotGridMetrics({ x: 0, y: 0, zoom: 1 })
  assertEqual(m1.size, DOT_GRID_STEP)
  assertEqual(m1.offsetX, 0)
  assertEqual(m1.offsetY, 0)

  const m2 = dotGridMetrics({ x: -10, y: 100, zoom: 2 })
  assertEqual(m2.size, DOT_GRID_STEP * 2)
  assertOk(m2.offsetX >= 0 && m2.offsetX < m2.size, 'offsetX wrapped into [0, size)')
  assertOk(m2.offsetY >= 0 && m2.offsetY < m2.size, 'offsetY wrapped into [0, size)')
  assertClose(m2.offsetX, m2.size - 10)
  assertClose(m2.offsetY, 100 % m2.size)
})

runTest('6. wheelZoomFactor zooms in for negative deltaY and out for positive deltaY', () => {
  assertOk(wheelZoomFactor(-100) > 1, 'scroll up zooms in')
  assertOk(wheelZoomFactor(100) < 1, 'scroll down zooms out')
  assertEqual(wheelZoomFactor(0), 1, 'zero delta keeps scale')
})

runTest('7. pinch midpoint and distance helpers', () => {
  const a = { x: 10, y: 20 }
  const b = { x: 13, y: 24 }
  assertClose(pointDistance(a, b), 5)
  const mid = pointMidpoint(a, b)
  assertClose(mid.x, 11.5)
  assertClose(mid.y, 22)
})

runTest('8. nextCardWorldPosition places first card at center and staggers subsequent cards', () => {
  const cam: Camera = { x: 100, y: -50, zoom: 2 }
  const p0 = nextCardWorldPosition({ width: 1000, height: 800 }, cam, 0)
  const expectedCenter = screenToWorld({ x: 500, y: 352 }, cam)
  assertClose(p0.x, Math.round(expectedCenter.x))
  assertClose(p0.y, Math.round(expectedCenter.y))

  const p1 = nextCardWorldPosition({ width: 1000, height: 800 }, cam, 1)
  assertOk(p1.x !== p0.x || p1.y !== p0.y, 'second card is offset from first card')
})

runTest('9. convertSlashesToFractions turns division "/" into \\frac{...}{...} and respects brackets', () => {
  assertEqual(convertSlashesToFractions('a/b'), '\\frac{a}{b}')
  assertEqual(convertSlashesToFractions('a / b'), '\\frac{a}{b}')
  assertEqual(
    convertSlashesToFractions('(x+1)(x+2)/(x+1) = 3'),
    '\\frac{(x+1)(x+2)}{x+1} = 3',
  )
  assertEqual(
    convertSlashesToFractions('((x+1)(x+2))/(x+1) = 3'),
    '\\frac{(x+1)(x+2)}{x+1} = 3',
  )
  assertEqual(
    convertSlashesToFractions('\\left(x+1\\right)\\left(x+2\\right)/\\left(x+1\\right) = 3'),
    '\\frac{\\left(x+1\\right)\\left(x+2\\right)}{x+1} = 3',
  )
  assertEqual(
    convertSlashesToFractions('((x+1)(x+2))/((x+1)(x+3)) = 2'),
    '\\frac{(x+1)(x+2)}{(x+1)(x+3)} = 2',
  )
  assertEqual(convertSlashesToFractions('2x + 3/4 = 5'), '2x + \\frac{3}{4} = 5')
  assertEqual(convertSlashesToFractions('x^2/2 = 4'), '\\frac{x^2}{2} = 4')
  assertEqual(convertSlashesToFractions('(a+b)/(c+d)'), '\\frac{a+b}{c+d}')
  assertEqual(convertSlashesToFractions('\\frac{x}{2} + 1 = 3'), '\\frac{x}{2} + 1 = 3')
  // Non-division text stays untouched
  assertEqual(convertSlashesToFractions('10\\text{ m/s}'), '10\\text{ m/s}')
  assertEqual(convertSlashesToFractions('https://example.com'), 'https://example.com')
  assertEqual(convertSlashesToFractions('5\\/2'), '5\\/2')
  assertEqual(convertSlashesToFractions('x/'), 'x/')
  assertEqual(convertSlashesToFractions('/x'), '/x')
  assertEqual(convertSlashesToFractions('/'), '/')
})

runTest('10. computeSnap snaps edges and centres to nearby cards', () => {
  const other: CardRect = { id: 'a', cx: 100, cy: 100, width: 120, height: 60 } // x: [40, 160], y: [70, 130]

  // Left edge snap: moving left edge at 43 -> snaps to 40 (cx shifts by -3)
  const edgeSnap = computeSnap(
    { id: 'b', cx: 43 + 50, cy: 250, width: 100, height: 60 },
    [other],
    1,
  )
  assertEqual(edgeSnap.snappedX, true, 'should snap left edge')
  assertEqual(edgeSnap.snappedY, false, 'far on Y should not snap')
  assertClose(edgeSnap.cx, 90, 'left edge aligns at 40')
  assertEqual(edgeSnap.guides.length, 1)
  assertEqual(edgeSnap.guides[0].axis, 'x')
  assertClose(edgeSnap.guides[0].pos, 40)

  // Centre snap on both axes (width=80, height=80 so centre is closest anchor on both axes)
  const centerSnap = computeSnap(
    { id: 'b', cx: 104, cy: 97, width: 80, height: 80 },
    [other],
    1,
  )
  assertEqual(centerSnap.snappedX, true, 'should snap center X')
  assertEqual(centerSnap.snappedY, true, 'should snap center Y')
  assertClose(centerSnap.cx, 100)
  assertClose(centerSnap.cy, 100)
  assertEqual(centerSnap.guides.length, 2)
})

runTest('11. computeSnap scales threshold by zoom (feels like ~6 screen px)', () => {
  const other: CardRect = { id: 'a', cx: 100, cy: 100, width: 100, height: 60 }

  // World offset of 10: outside 6px at zoom=1, inside 6px (5 screen px) at zoom=0.5, outside at zoom=2
  const moving: CardRect = { id: 'b', cx: 110, cy: 300, width: 100, height: 60 }
  assertEqual(computeSnap(moving, [other], 1).snappedX, false, '10 world px at 1x = 10 screen px (no snap)')
  assertEqual(computeSnap(moving, [other], 0.5).snappedX, true, '10 world px at 0.5x = 5 screen px (snaps)')
  assertClose(computeSnap(moving, [other], 0.5).cx, 100)
  assertEqual(computeSnap(moving, [other], 2).snappedX, false, '10 world px at 2x = 20 screen px (no snap)')

  // World offset of 2.5: inside 6px at zoom=2 (5 screen px), outside at zoom=3 (7.5 screen px)
  const closeMoving: CardRect = { id: 'b', cx: 102.5, cy: 300, width: 100, height: 60 }
  assertEqual(computeSnap(closeMoving, [other], 2).snappedX, true, '2.5 world px at 2x = 5 screen px (snaps)')
  assertEqual(computeSnap(closeMoving, [other], 3).snappedX, false, '2.5 world px at 3x = 7.5 screen px (no snap)')
})

runTest('12. computeSnap does not snap when far away and ignores self', () => {
  const self: CardRect = { id: 'a', cx: 100, cy: 100, width: 100, height: 60 }
  const far: CardRect = { id: 'b', cx: 500, cy: 500, width: 100, height: 60 }
  const res = computeSnap(self, [self, far], 1)
  assertEqual(res.snappedX, false)
  assertEqual(res.snappedY, false)
  assertClose(res.cx, 100)
  assertClose(res.cy, 100)
  assertEqual(res.guides.length, 0)
  assertEqual(res.spacings.length, 0)
})

runTest('13. computeSnap snaps to equal horizontal spacing between cards', () => {
  // Card A: x=[0, 100], Card B: x=[140, 240] (gap = 40)
  // Moving C of width 100 placed near x=[282, 382] (gap = 42, delta = -2 to reach gap = 40)
  const a: CardRect = { id: 'a', cx: 50, cy: 100, width: 100, height: 60 }
  const b: CardRect = { id: 'b', cx: 190, cy: 100, width: 100, height: 60 }
  const res = computeSnap({ id: 'c', cx: 332, cy: 100, width: 100, height: 60 }, [a, b], 1)
  assertEqual(res.snappedX, true, 'should snap to equal gap')
  assertClose(res.cx, 330, 'left edge at 280 for gap 40')
  assertEqual(res.spacings.length, 2, 'shows both equal-spacing indicators')
})

runTest('14. parseDefinition parses let definitions and rejects reserved/non-def inputs', () => {
  const d1 = parseDefinition('let f = x^2')
  assertOk(d1 !== null, 'should parse let f = x^2')
  if (d1) {
    assertEqual(d1.name, 'f')
    assertEqual(d1.body, 'x^2')
  }

  const d2 = parseDefinition("let g' = 2x + 1")
  assertOk(d2 !== null, "should parse let g' = 2x + 1")
  if (d2) {
    assertEqual(d2.key, "g'")
    assertEqual(d2.body, '2x + 1')
  }

  const d3 = parseDefinition('let f^{\\prime} = 3x')
  assertOk(d3 !== null, 'should normalize \\prime')
  if (d3) assertEqual(d3.key, "f'")

  const d4 = parseDefinition('let f_1 = x - 3')
  assertOk(d4 !== null, 'should parse subscript f_1')
  if (d4) assertEqual(d4.key, 'f_{1}')

  const d5 = parseDefinition('\\text{let } h = x + 4')
  assertOk(d5 !== null, 'should parse MathLive \\text{let }')
  if (d5) {
    assertEqual(d5.name, 'h')
    assertEqual(d5.body, 'x + 4')
  }

  // Upright "let" shortcut output from Sandbox MathLive input
  const d6 = parseDefinition('\\mathrm{let}\\,f=x^2')
  assertOk(d6 !== null, 'should parse upright \\mathrm{let}\\,f=x^2')
  if (d6) {
    assertEqual(d6.name, 'f')
    assertEqual(d6.body, 'x^2')
  }
  const d7 = parseDefinition("\\mathrm{let}\\,g'=2x+1")
  assertOk(d7 !== null, "should parse upright \\mathrm{let}\\,g'=2x+1")
  if (d7) {
    assertEqual(d7.name, "g'")
    assertEqual(d7.body, '2x+1')
  }

  // No-space bare "let" at the start of the input
  const d8 = parseDefinition('letf=x^2')
  assertOk(d8 !== null, 'should parse letf=x^2')
  if (d8) {
    assertEqual(d8.name, 'f')
    assertEqual(d8.body, 'x^2')
  }
  const d9 = parseDefinition("letg'=2x")
  assertOk(d9 !== null, "should parse letg'=2x")
  if (d9) {
    assertEqual(d9.name, "g'")
    assertEqual(d9.body, '2x')
  }
  const d10 = parseDefinition('letf_1=x+1')
  assertOk(d10 !== null, 'should parse letf_1=x+1')
  if (d10) {
    assertEqual(d10.name, 'f_{1}')
    assertEqual(d10.body, 'x+1')
  }

  // Reject reserved names, multi-letter words, mid-input "let", and normal equations
  for (const raw of [
    'f = x^2',
    'y=2x+1',
    'e=3',
    'y = let f = 1',
    'let x = 3',
    'letx=3',
    'let sin = 1',
    'let cos = 2',
    'let int = 3',
    'let foo = 4',
    'letfoo=4',
    'let f =',
    '2x + 3 = 7',
  ]) {
    assertEqual(parseDefinition(raw), null, `expected "${raw}" not to parse as definition`)
  }
})

runTest('15. substituteVariables wraps sums in brackets and skips commands/words/x', () => {
  const defs: VarDefinition[] = [
    { key: 'f', name: 'f', body: 'x+1' },
    { key: "f'", name: "f'", body: '2x' },
    { key: 'f_{1}', name: 'f_{1}', body: 'x^2' },
  ]

  assertEqual(substituteVariables('2f', defs), '2(x+1)', '2f wraps sum body')
  assertEqual(substituteVariables('y = f', defs), 'y = x+1', 'standalone f does not force brackets')
  assertEqual(substituteVariables("f' + f", defs), '2x + x+1', "f' matches before f")
  assertEqual(substituteVariables('f_1 + f_{1}', defs), 'x^2 + x^2', 'subscript forms normalize')
  assertEqual(substituteVariables('2f_1', defs), '2x^2', 'single-term body needs no brackets')

  // Must NOT treat sin, cos, int, x, or letters inside words/\text as variable names
  assertEqual(
    substituteVariables('\\sin(x) + \\cos(x) + \\int f\\,dx', defs),
    '\\sin(x) + \\cos(x) + \\int (x+1)\\,dx',
  )
  assertEqual(substituteVariables('foo + fast + f', defs), 'foo + fast + x+1')
  assertEqual(substituteVariables('\\text{find f} + f', defs), '\\text{find f} + x+1')
  assertEqual(
    substituteVariables('x + 1', [{ key: 'x', name: 'x', body: '99' }]),
    'x + 1',
    'x is never substituted',
  )

  // Single-variable substitution for dragging a def card onto an equation card
  const single = substituteOneVariable('f + 2f = g', defs[0])
  assertEqual(single, 'x+1 + 2(x+1) = g')
})

runTest('16. upsertDefinition replaces future definition without touching existing cards', () => {
  const card: SandboxCard = { id: 'c1', latex: '2(x+1)', x: 0, y: 0 }
  const defs1 = upsertDefinition([], { key: 'f', name: 'f', body: 'x+1' })
  const defs2 = upsertDefinition(defs1, { key: 'f', name: 'f', body: 'x^2' })
  assertEqual(defs2.length, 1, 'same key replaces instead of duplicating')
  assertEqual(defs2[0].body, 'x^2')
  assertEqual(card.latex, '2(x+1)', 'existing card unchanged')
  assertEqual(substituteVariables('2f', defs2), '2x^2', 'future use gets new body')
})

runTest('17. duplicateCard, pasteCard, and applyUndo handle duplicate, substitute, and delete', () => {
  const orig: SandboxCard = { id: 'c1', latex: 'y = x+1', x: 100, y: 200 }
  const dup = duplicateCard(orig, 'c2')
  assertEqual(dup.id, 'c2')
  assertEqual(dup.latex, orig.latex)
  assertEqual(dup.x, 128)
  assertEqual(dup.y, 228)

  const p1 = pasteCard(orig, 'c3', 1)
  const p2 = pasteCard(orig, 'c4', 2)
  assertEqual(p1.x, 128)
  assertEqual(p2.x, 156, 'second paste offsets further')

  let stack: UndoEntry[] = []
  let cards: SandboxCard[] = [orig, dup]
  stack = pushUndo(stack, { kind: 'duplicate', cardId: dup.id })
  const u1 = applyUndo(cards, stack)
  assertEqual(u1.changed, true)
  assertEqual(u1.cards.length, 1, 'undo duplicate removes copy')
  assertEqual(u1.cards[0].id, 'c1')

  // Undo substitution restores previous latex
  const subbed: SandboxCard = { ...orig, latex: 'y = x^2' }
  stack = pushUndo(u1.stack, { kind: 'substitute', cardId: 'c1', prevLatex: 'y = f' })
  const u2 = applyUndo([subbed], stack)
  assertEqual(u2.changed, true)
  assertEqual(u2.cards[0].latex, 'y = f')
  assertEqual(u2.selectId, 'c1')

  // Undo delete restores card
  stack = pushUndo(u2.stack, { kind: 'delete', card: orig })
  const u3 = applyUndo([], stack)
  assertEqual(u3.changed, true)
  assertEqual(u3.cards.length, 1)
  assertEqual(u3.cards[0].id, 'c1')
  assertEqual(u3.selectId, 'c1')

  // Undo edit restores previous latex and def (both normal and definition cards)
  const editedDefCard: SandboxCard = {
    id: 'c-def',
    latex: 'f := x^3',
    def: { key: 'f', name: 'f', body: 'x^3' },
    x: 0,
    y: 0,
  }
  const prevDef = { key: 'f', name: 'f', body: 'x^2' }
  stack = pushUndo(u3.stack, {
    kind: 'edit',
    cardId: 'c-def',
    prevLatex: 'f := x^2',
    prevDef,
  })
  const u4 = applyUndo([editedDefCard], stack)
  assertEqual(u4.changed, true)
  assertEqual(u4.cards[0].latex, 'f := x^2')
  assertEqual(u4.cards[0].def?.body, 'x^2')
  assertEqual(u4.selectId, 'c-def')
})

console.log(`\nSandbox Summary: ${passed} passed, ${failed} failed`)
if (failed > 0) throw new Error(`${failed} sandbox test(s) failed`)
