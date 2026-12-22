// Exact rational arithmetic + algebraic equation engine for the Atomas-inspired solver game.

export interface Frac {
  n: number
  d: number
}

function gcd(a: number, b: number): number {
  let x = Math.abs(a)
  let y = Math.abs(b)
  while (y !== 0) {
    const t = y
    y = x % y
    x = t
  }
  return x || 1
}

export function frac(n: number, d = 1): Frac {
  if (d === 0) throw new Error('Division by zero')
  if (n === 0) return { n: 0, d: 1 }
  const sign = d < 0 ? -1 : 1
  const g = gcd(n, d)
  return { n: (sign * n) / g, d: Math.abs(d) / g }
}

export const addF = (a: Frac, b: Frac): Frac =>
  frac(a.n * b.d + b.n * a.d, a.d * b.d)

export const subF = (a: Frac, b: Frac): Frac =>
  frac(a.n * b.d - b.n * a.d, a.d * b.d)

export const mulF = (a: Frac, b: Frac): Frac =>
  frac(a.n * b.n, a.d * b.d)

export const divF = (a: Frac, b: Frac): Frac => {
  if (b.n === 0) throw new Error('Division by zero')
  return frac(a.n * b.d, a.d * b.n)
}

export const negF = (a: Frac): Frac => frac(-a.n, a.d)
export const isZeroF = (a: Frac): boolean => a.n === 0
export const isOneF = (a: Frac): boolean => a.n === 1 && a.d === 1
export const isNegOneF = (a: Frac): boolean => a.n === -1 && a.d === 1
export const eqF = (a: Frac, b: Frac): boolean => a.n === b.n && a.d === b.d

export function formatFrac(f: Frac): string {
  if (f.d === 1) return `${f.n}`
  return `${f.n}/${f.d}`
}

export function formatAbsFrac(f: Frac): string {
  return formatFrac(frac(Math.abs(f.n), f.d))
}

// --- AST ---

let nextUid = 1
export function uid(prefix = 't'): string {
  nextUid += 1
  return `${prefix}${nextUid}`
}

export interface FactorItem {
  id: string
  value: Frac
}

export type Term =
  | { kind: 'const'; id: string; value: Frac }
  | { kind: 'x'; id: string; coeff: Frac }
  | {
      kind: 'bracket'
      id: string
      factors: FactorItem[]
      inner: Term[]
      /** True when `inner` holds multiplied factor brackets (e.g. (x+1)(x+2)) rather than summed terms. */
      product?: true
    }
  | {
      kind: 'fraction'
      id: string
      num: Term[]
      den: Term[]
      sign?: 1 | -1
      /** True for pieces produced by click-to-split so they always render as single tiles (including after Undo). */
      splitPiece?: true
    }

function isProductBracket(
  t: Term,
): t is Extract<Term, { kind: 'bracket' }> & { product: true } {
  return t.kind === 'bracket' && t.product === true
}

function isLinearBracket(
  t: Term,
): t is Extract<Term, { kind: 'bracket' }> {
  return t.kind === 'bracket' && !t.product && evalLinear(t.inner) !== null
}

/** Flattens a term list into `{ factor, factors }` if it represents a scalar times 1+ linear bracket factors. */
function extractProductFactors(terms: Term[]): {
  factor: Frac
  factors: Extract<Term, { kind: 'bracket' }>[]
} | null {
  let factor = frac(1)
  const factors: Extract<Term, { kind: 'bracket' }>[] = []
  const collect = (list: Term[]): boolean => {
    if (list.length !== 1) return false
    const t = list[0]
    if (t.kind !== 'bracket') return false
    factor = mulF(factor, bracketFactor(t))
    if (t.product) {
      for (const child of t.inner) {
        if (!collect([child])) return false
      }
      return true
    }
    if (t.inner.length === 1 && isProductBracket(t.inner[0])) {
      return collect(t.inner)
    }
    if (evalLinear(t.inner) === null) return false
    factors.push(t)
    return true
  }
  if (!collect(terms) || factors.length === 0) return null
  return { factor, factors }
}

/** True when two linear factor brackets represent the same expression (e.g. (x+1) and (1+x)). */
function areFactorsEquivalent(a: Term, b: Term): boolean {
  if (!isLinearBracket(a) || !isLinearBracket(b)) return false
  const la = evalLinear(a.inner)
  const lb = evalLinear(b.inner)
  if (!la || !lb) return false
  return eqF(la.a, lb.a) && eqF(la.b, lb.b)
}

function buildProductTerm(
  factor: Frac,
  factors: Extract<Term, { kind: 'bracket' }>[],
): Term {
  if (factors.length === 1) {
    const only = cloneTerm(factors[0]) as Extract<Term, { kind: 'bracket' }>
    const combined = mulF(factor, bracketFactor(only))
    return {
      kind: 'bracket',
      id: only.id,
      factors: [{ id: uid('m'), value: combined }],
      inner: only.inner,
    }
  }
  return {
    kind: 'bracket',
    id: uid('b'),
    factors: [{ id: uid('m'), value: factor }],
    inner: factors.map((f) => ({
      kind: 'bracket',
      id: f.id,
      factors: [{ id: uid('m'), value: frac(1) }],
      inner: f.inner.map(cloneTerm),
    })),
    product: true,
  }
}

function formatCompactTerms(terms: Term[]): string {
  return formatTermsPlain(terms).replace(/\s*\+\s*/g, '+').replace(/\s*-\s*/g, '-')
}

/** True when a fraction term should render as a single coral/orange split tile. */
export function isSplitFractionTile(t: Term): boolean {
  return (
    t.kind === 'fraction' &&
    t.splitPiece === true &&
    t.num.length === 1 &&
    t.den.length === 1 &&
    t.den[0].kind === 'const' &&
    (t.num[0].kind === 'const' || t.num[0].kind === 'x')
  )
}

export function bracketFactor(br: Extract<Term, { kind: 'bracket' }>): Frac {
  return br.factors.reduce((acc, f) => mulF(acc, f.value), frac(1))
}

export interface Side {
  terms: Term[]
}

export interface EquationState {
  left: Side
  right: Side
  restrictions: string[]
}

export interface LevelDef {
  id: number
  title: string
  answer: Frac
  initial: () => EquationState
}

export type SideName = 'left' | 'right'

export interface MoveResult {
  ok: true
  state: EquationState
}

export interface MoveError {
  ok: false
  reason: string
}

export type MoveOutcome = MoveResult | MoveError

// --- Helpers ---

const C = (n: number, d = 1): Term => ({
  kind: 'const',
  id: uid('c'),
  value: frac(n, d),
})

const X = (n = 1, d = 1): Term => ({
  kind: 'x',
  id: uid('x'),
  coeff: frac(n, d),
})

const B = (factor: Frac, inner: Term[]): Term => ({
  kind: 'bracket',
  id: uid('b'),
  factors: [{ id: uid('m'), value: factor }],
  inner,
})

const F = (num: Term[], den: Term[], sign: 1 | -1 = 1): Term => ({
  kind: 'fraction',
  id: uid('f'),
  num,
  den,
  sign,
})

function cloneTerm(t: Term): Term {
  if (t.kind === 'const') return { ...t, value: { ...t.value } }
  if (t.kind === 'x') return { ...t, coeff: { ...t.coeff } }
  if (t.kind === 'bracket') {
    return {
      ...t,
      factors: t.factors.map((f) => ({ ...f, value: { ...f.value } })),
      inner: t.inner.map(cloneTerm),
    }
  }
  return {
    ...t,
    num: t.num.map(cloneTerm),
    den: t.den.map(cloneTerm),
  }
}

export function cloneSide(s: Side): Side {
  return { terms: s.terms.map(cloneTerm) }
}

export function cloneState(eq: EquationState): EquationState {
  return {
    left: cloneSide(eq.left),
    right: cloneSide(eq.right),
    restrictions: [...eq.restrictions],
  }
}

function isSideZero(terms: Term[]): boolean {
  return terms.length === 1 && terms[0].kind === 'const' && isZeroF(terms[0].value)
}

function normalizeTerms(terms: Term[]): Term[] {
  const nonZero = terms.filter((t) => {
    if (t.kind === 'const') return !isZeroF(t.value)
    if (t.kind === 'x') return !isZeroF(t.coeff)
    if (t.kind === 'bracket') return !isZeroF(bracketFactor(t)) && t.inner.length > 0
    if (t.kind === 'fraction') return !isSideZero(t.num)
    return true
  })
  return nonZero.length > 0 ? nonZero : [C(0)]
}

function termsContainX(terms: Term[]): boolean {
  return terms.some((t) => {
    if (t.kind === 'x') return true
    if (t.kind === 'bracket') return termsContainX(t.inner)
    if (t.kind === 'fraction') return termsContainX(t.num) || termsContainX(t.den)
    return false
  })
}

function evalLinear(terms: Term[]): { a: Frac; b: Frac } | null {
  let a = frac(0)
  let b = frac(0)
  for (const t of terms) {
    if (t.kind === 'const') {
      b = addF(b, t.value)
    } else if (t.kind === 'x') {
      a = addF(a, t.coeff)
    } else if (t.kind === 'bracket') {
      if (t.product) {
        let curA = frac(0)
        let curB = bracketFactor(t)
        for (const f of t.inner) {
          const fl = evalLinear([f])
          if (!fl) return null
          const nextA = addF(mulF(curA, fl.b), mulF(curB, fl.a))
          const nextB = mulF(curB, fl.b)
          // Quadratic term present
          if (!isZeroF(mulF(curA, fl.a))) return null
          curA = nextA
          curB = nextB
        }
        a = addF(a, curA)
        b = addF(b, curB)
      } else {
        const inner = evalLinear(t.inner)
        if (!inner) return null
        const bf = bracketFactor(t)
        a = addF(a, mulF(bf, inner.a))
        b = addF(b, mulF(bf, inner.b))
      }
    } else {
      const numLin = evalLinear(t.num)
      const denLin = evalLinear(t.den)
      if (!numLin || !denLin || !isZeroF(denLin.a) || isZeroF(denLin.b)) {
        return null
      }
      const s = t.sign ?? 1
      a = addF(a, mulF(frac(s), divF(numLin.a, denLin.b)))
      b = addF(b, mulF(frac(s), divF(numLin.b, denLin.b)))
    }
  }
  return { a, b }
}

function countXDenomFractions(terms: Term[]): number {
  let count = 0
  for (const t of terms) {
    if (t.kind === 'bracket') {
      count += countXDenomFractions(t.inner)
    } else if (t.kind === 'fraction') {
      if (termsContainX(t.den)) count += 1
      count += countXDenomFractions(t.num)
      count += countXDenomFractions(t.den)
    }
  }
  return count
}

type SolveValidation =
  | { ok: true; solution: Frac; restriction: string | null; restrictions: string[] }
  | { ok: false; reason: string }

/** Cancels matching linear factors one-for-one between two factor lists. */
function cancelMatchingFactorLists(
  aList: Extract<Term, { kind: 'bracket' }>[],
  bList: Extract<Term, { kind: 'bracket' }>[],
): {
  remA: Extract<Term, { kind: 'bracket' }>[]
  remB: Extract<Term, { kind: 'bracket' }>[]
  cancelledCount: number
} {
  const remA = [...aList]
  const remB = [...bList]
  let cancelledCount = 0
  for (let i = remA.length - 1; i >= 0; i -= 1) {
    const j = remB.findIndex((fb) => areFactorsEquivalent(remA[i], fb))
    if (j !== -1) {
      remA.splice(i, 1)
      remB.splice(j, 1)
      cancelledCount += 1
    }
  }
  return { remA, remB, cancelledCount }
}

/** Evaluates a product of linear factors into `{ a, b }` if at most degree 1. */
function evalProductLinear(
  factor: Frac,
  factors: Extract<Term, { kind: 'bracket' }>[],
): { a: Frac; b: Frac } | null {
  let a = frac(0)
  let b = factor
  for (const f of factors) {
    const fl = evalLinear(f.inner)
    if (!fl) return null
    if (!isZeroF(mulF(a, fl.a))) return null
    const nextA = addF(mulF(a, fl.b), mulF(b, fl.a))
    const nextB = mulF(b, fl.b)
    a = nextA
    b = nextB
  }
  return { a, b }
}

function collectForbiddenRestrictions(
  denFactors: Extract<Term, { kind: 'bracket' }>[],
): { forbidden: Frac[]; restrictions: string[] } {
  const forbidden: Frac[] = []
  const restrictions: string[] = []
  for (const f of denFactors) {
    const fl = evalLinear(f.inner)
    if (fl && !isZeroF(fl.a)) {
      const val = divF(negF(fl.b), fl.a)
      if (!forbidden.some((existing) => eqF(existing, val))) {
        forbidden.push(val)
        restrictions.push(`x ≠ ${formatFrac(val)}`)
      }
    }
  }
  return { forbidden, restrictions }
}

function validateEquationSolution(
  eq: EquationState,
  allowCrossSideCancel = false,
): SolveValidation {
  const leftCount = countXDenomFractions(eq.left.terms)
  const rightCount = countXDenomFractions(eq.right.terms)
  const totalXDenoms = leftCount + rightCount

  if (totalXDenoms === 0) {
    let L = evalLinear(eq.left.terms)
    let R = evalLinear(eq.right.terms)
    if ((!L || !R) && allowCrossSideCancel) {
      const lp = extractProductFactors(eq.left.terms)
      const rp = extractProductFactors(eq.right.terms)
      if (lp && rp) {
        const { remA, remB, cancelledCount } = cancelMatchingFactorLists(
          lp.factors,
          rp.factors,
        )
        if (cancelledCount > 0) {
          L = evalProductLinear(lp.factor, remA)
          R = evalProductLinear(rp.factor, remB)
        }
      }
    }
    if (!L || !R) {
      return { ok: false, reason: 'Only linear equations with x are supported.' }
    }
    const coeff = subF(L.a, R.a)
    const rhs = subF(R.b, L.b)
    if (isZeroF(coeff)) {
      if (isZeroF(rhs)) {
        return {
          ok: false,
          reason: 'Every x solves this equation. Enter one with a single solution.',
        }
      }
      return { ok: false, reason: 'This equation has no solution.' }
    }
    return {
      ok: true,
      solution: divF(rhs, coeff),
      restriction: null,
      restrictions: [],
    }
  }

  if (totalXDenoms > 1) {
    return {
      ok: false,
      reason: "Multiple fractions with x in the denominator aren't supported.",
    }
  }

  // Find the single x-denominator fraction at top-level
  const fracSideName: SideName = leftCount === 1 ? 'left' : 'right'
  const otherSideName: SideName = fracSideName === 'left' ? 'right' : 'left'
  const fracSide = eq[fracSideName]
  const otherSide = eq[otherSideName]

  const fracTerm = fracSide.terms.find(
    (t): t is Extract<Term, { kind: 'fraction' }> =>
      t.kind === 'fraction' && termsContainX(t.den),
  )
  if (!fracTerm) {
    return {
      ok: false,
      reason: 'Isolate the fraction with x in the denominator (cannot be nested).',
    }
  }

  let N = evalLinear(fracTerm.num)
  let D = evalLinear(fracTerm.den)
  let forbiddenList: Frac[] = []
  let restrictionsList: string[] = []

  // Allow rational equations whose numerator and denominator are products of
  // linear factors sharing a common factor that reduces the equation to linear.
  const numProd = extractProductFactors(fracTerm.num)
  const denProd = extractProductFactors(fracTerm.den)
  if (denProd) {
    const info = collectForbiddenRestrictions(denProd.factors)
    forbiddenList = info.forbidden
    restrictionsList = info.restrictions
  }

  if ((!N || !D) && numProd && denProd) {
    const { remA, remB, cancelledCount } = cancelMatchingFactorLists(
      numProd.factors,
      denProd.factors,
    )
    if (cancelledCount > 0) {
      N = evalProductLinear(numProd.factor, remA)
      D = evalProductLinear(denProd.factor, remB)
    }
  }

  if (!N || !D || isZeroF(D.a)) {
    if (!N || !D) {
      return { ok: false, reason: 'Only linear equations with x are supported.' }
    }
    // Denominator cancelled down to a nonzero constant — solve directly!
    if (isZeroF(D.b)) {
      return { ok: false, reason: 'Cannot divide by zero.' }
    }
    const siblings = fracSide.terms.filter((t) => t.id !== fracTerm.id)
    const R_same = evalLinear(siblings)
    const L_other = evalLinear(otherSide.terms)
    if (!R_same || !L_other) {
      return { ok: false, reason: 'Only linear equations with x are supported.' }
    }
    const s = frac(fracTerm.sign ?? 1)
    const coeff = subF(divF(mulF(s, N.a), D.b), subF(L_other.a, R_same.a))
    const rhs = subF(subF(L_other.b, R_same.b), divF(mulF(s, N.b), D.b))
    if (isZeroF(coeff)) {
      return {
        ok: false,
        reason: isZeroF(rhs)
          ? 'Every x solves this equation. Enter one with a single solution.'
          : 'This equation has no solution.',
      }
    }
    const sol = divF(rhs, coeff)
    if (forbiddenList.some((fb) => eqF(sol, fb))) {
      return {
        ok: false,
        reason: 'The solution makes the denominator zero (no solution).',
      }
    }
    return {
      ok: true,
      solution: sol,
      restriction: restrictionsList[0] ?? null,
      restrictions: restrictionsList,
    }
  }

  if (forbiddenList.length === 0) {
    const fb = divF(negF(D.b), D.a)
    forbiddenList = [fb]
    restrictionsList = [`x ≠ ${formatFrac(fb)}`]
  }

  const siblings = fracSide.terms.filter((t) => t.id !== fracTerm.id)
  const R_same = evalLinear(siblings)
  const L_other = evalLinear(otherSide.terms)
  if (!R_same || !L_other) {
    return { ok: false, reason: 'Only linear equations with x are supported.' }
  }

  // Cleared equation: s * N(x) = (L_other(x) - R_same(x)) * D(x)
  const s = frac(fracTerm.sign ?? 1)
  const mA = subF(L_other.a, R_same.a)
  const mB = subF(L_other.b, R_same.b)

  // Quadratic term coefficient: mA * D.a
  if (!isZeroF(mulF(mA, D.a))) {
    return { ok: false, reason: 'Equation is not linear (becomes x²).' }
  }

  // Linear: s*(N.a*x + N.b) = (mA*D.b + mB*D.a)*x + mB*D.b
  const clearedA = addF(mulF(mA, D.b), mulF(mB, D.a))
  const clearedB = mulF(mB, D.b)
  const coeff = subF(mulF(s, N.a), clearedA)
  const rhs = subF(clearedB, mulF(s, N.b))

  if (isZeroF(coeff)) {
    if (isZeroF(rhs)) {
      return {
        ok: false,
        reason: 'Every x solves this equation. Enter one with a single solution.',
      }
    }
    return { ok: false, reason: 'This equation has no solution.' }
  }

  const sol = divF(rhs, coeff)
  if (forbiddenList.some((fb) => eqF(sol, fb))) {
    return {
      ok: false,
      reason: 'The solution makes the denominator zero (no solution).',
    }
  }

  return {
    ok: true,
    solution: sol,
    restriction: restrictionsList[0] ?? null,
    restrictions: restrictionsList,
  }
}

/** Solves a linear equation (left = right) for x, returning exact Frac or null if non-linear/degenerate. */
export function solveLinearEquation(eq: EquationState): Frac | null {
  const res = validateEquationSolution(eq, true)
  return res.ok ? res.solution : null
}

/** Verifies that a move preserved the exact solution of the equation. */
export function guardSolutionPreserved(
  before: EquationState,
  outcome: MoveOutcome,
): MoveOutcome {
  if (!outcome.ok) return outcome
  const solBefore = solveLinearEquation(before)
  const solAfter = solveLinearEquation(outcome.state)
  if (solBefore && solAfter && !eqF(solBefore, solAfter)) {
    return { ok: false, reason: 'Move altered the equation solution.' }
  }
  return outcome
}

function computeRestriction(divisorTerms: Term[]): string | null {
  if (!termsContainX(divisorTerms)) return null
  const lin = evalLinear(divisorTerms)
  if (!lin || isZeroF(lin.a)) return null
  const forbidden = divF(negF(lin.b), lin.a)
  return `x ≠ ${formatFrac(forbidden)}`
}

function addRestriction(list: string[], r: string | null): string[] {
  if (!r || list.includes(r)) return list
  return [...list, r]
}

function scaleTerm(t: Term, k: Frac): Term {
  if (t.kind === 'const') return { ...t, id: uid('c'), value: mulF(t.value, k) }
  if (t.kind === 'x') return { ...t, id: uid('x'), coeff: mulF(t.coeff, k) }
  if (t.kind === 'bracket') {
    if (t.factors.length === 0) {
      return { ...t, id: uid('b'), factors: [{ id: uid('m'), value: k }] }
    }
    return {
      ...t,
      id: uid('b'),
      factors: t.factors.map((f, i) =>
        i === 0 ? { ...f, id: uid('m'), value: mulF(f.value, k) } : f,
      ),
    }
  }
  // Negating a fraction flips its outer sign; scaling by other k scales numerator
  if (isNegOneF(k)) {
    return {
      ...t,
      id: uid('f'),
      sign: (t.sign ?? 1) === -1 ? 1 : -1,
    }
  }
  // A multi-term numerator must stay grouped: scale it as one bracketed
  // factor (4 * (2x + 5)/3) instead of flattening into 8x + 20 over 3.
  if (t.num.length > 1) {
    return {
      ...t,
      id: uid('f'),
      num: [
        {
          kind: 'bracket',
          id: uid('b'),
          factors: [{ id: uid('m'), value: k }],
          inner: t.num.map(cloneTerm),
        },
      ],
    }
  }
  return {
    ...t,
    id: uid('f'),
    num: t.num.map((nt) => scaleTerm(nt, k)),
  }
}

function multiplySideByTerms(side: Side, multTerms: Term[]): Side {
  if (isSideZero(side.terms)) {
    return { terms: [C(0)] }
  }

  const multProd = extractProductFactors(multTerms)
  if (multProd) {
    if (side.terms.length === 1 && side.terms[0].kind === 'const') {
      return { terms: [buildProductTerm(mulF(side.terms[0].value, multProd.factor), multProd.factors)] }
    }
    const sideProd = extractProductFactors(side.terms)
    if (sideProd) {
      return {
        terms: [
          buildProductTerm(
            mulF(sideProd.factor, multProd.factor),
            [...sideProd.factors, ...multProd.factors],
          ),
        ],
      }
    }
    const sideBracket: Extract<Term, { kind: 'bracket' }> = {
      kind: 'bracket',
      id: uid('b'),
      factors: [{ id: uid('m'), value: frac(1) }],
      inner: side.terms.map(cloneTerm),
    }
    return {
      terms: [buildProductTerm(multProd.factor, [sideBracket, ...multProd.factors])],
    }
  }

  if (multTerms.length === 1 && multTerms[0].kind === 'const') {
    const k = multTerms[0].value
    if (side.terms.length === 1) {
      const only = side.terms[0]
      if (only.kind === 'bracket') {
        return {
          terms: [
            {
              ...only,
              factors: [{ id: uid('m'), value: k }, ...only.factors],
            },
          ],
        }
      }
      if (only.kind === 'const' || only.kind === 'x') {
        return { terms: [scaleTerm(only, k)] }
      }
    }
    return { terms: [B(k, side.terms.map(cloneTerm))] }
  }

  if (side.terms.length === 1 && side.terms[0].kind === 'const') {
    return { terms: [B(side.terms[0].value, multTerms.map(cloneTerm))] }
  }
  const sideBracket: Extract<Term, { kind: 'bracket' }> = {
    kind: 'bracket',
    id: uid('b'),
    factors: [{ id: uid('m'), value: frac(1) }],
    inner: side.terms.map(cloneTerm),
  }
  const multBracket: Extract<Term, { kind: 'bracket' }> = {
    kind: 'bracket',
    id: uid('b'),
    factors: [{ id: uid('m'), value: frac(1) }],
    inner: multTerms.map(cloneTerm),
  }
  return { terms: [buildProductTerm(frac(1), [sideBracket, multBracket])] }
}

// --- Moves ---

function explainBlockedInnerMove(terms: Term[], termId: string): string | null {
  const walk = (
    list: Term[],
    enclosingBracket: Extract<Term, { kind: 'bracket' }> | null,
    enclosingFrac: { fr: Extract<Term, { kind: 'fraction' }>; part: 'num' | 'den' } | null,
  ): string | null => {
    for (const t of list) {
      if (t.id === termId) {
        const termPlain = formatTermsPlain([t])
        if (enclosingBracket) {
          const bf = bracketFactor(enclosingBracket)
          if (isOneF(bf) && enclosingFrac) {
            const denPlain = formatTermsPlain(enclosingFrac.fr.den)
            const where = enclosingFrac.part === 'den' ? 'denominator' : 'numerator'
            return `Move the ${denPlain} first. ${termPlain} is inside the ${where}.`
          }
          const brPlain = formatTermsPlain([enclosingBracket])
          if (isOneF(bf)) {
            return `Remove the brackets ${brPlain} first before moving ${termPlain}.`
          }
          return `Expand ${brPlain} first before moving ${termPlain}.`
        }
        if (enclosingFrac) {
          const denPlain = formatTermsPlain(enclosingFrac.fr.den)
          const where = enclosingFrac.part === 'den' ? 'denominator' : 'numerator'
          return `Move the ${denPlain} first. ${termPlain} is inside the ${where}.`
        }
        return null
      }
      if (t.kind === 'bracket') {
        const r = walk(t.inner, t, enclosingFrac)
        if (r) return r
      } else if (t.kind === 'fraction') {
        const rNum = walk(t.num, null, { fr: t, part: 'num' })
        if (rNum) return rNum
        const rDen = walk(t.den, null, { fr: t, part: 'den' })
        if (rDen) return rDen
      }
    }
    return null
  }
  return walk(terms, null, null)
}

/** Move any top-level term (including outside a fraction) across = and flip its sign. */
export function moveTermAcrossEquals(
  eq: EquationState,
  fromSide: SideName,
  termId: string,
): MoveOutcome {
  const next = cloneState(eq)
  const src = next[fromSide]
  const dstName: SideName = fromSide === 'left' ? 'right' : 'left'
  const dst = next[dstName]

  const idx = src.terms.findIndex((t) => t.id === termId)
  if (idx === -1) {
    const specific = explainBlockedInnerMove(src.terms, termId)
    return {
      ok: false,
      reason:
        specific ??
        'Expand the bracket or clear the denominator before moving inner terms.',
    }
  }

  const [picked] = src.terms.splice(idx, 1)
  src.terms = normalizeTerms(src.terms)

  const flipped = scaleTerm(picked, frac(-1))
  if (isSideZero(dst.terms)) {
    dst.terms = [flipped]
  } else {
    dst.terms.push(flipped)
  }
  dst.terms = normalizeTerms(dst.terms)

  return { ok: true, state: next }
}

/** Drag a multiplier (from a bracket or standalone x-term) across = to divide the WHOLE other side. */
export function moveMultiplierAcrossEquals(
  eq: EquationState,
  fromSide: SideName,
  termId: string,
): MoveOutcome {
  const next = cloneState(eq)
  const src = next[fromSide]
  const dstName: SideName = fromSide === 'left' ? 'right' : 'left'
  const dst = next[dstName]

  const idx = src.terms.findIndex((t) => t.id === termId)
  if (idx === -1) {
    return { ok: false, reason: 'Only a top-level multiplier can cross =.' }
  }

  if (src.terms.length > 1) {
    return {
      ok: false,
      reason: 'That multiplier only applies to one term, not the whole side.',
    }
  }

  const only = src.terms[0]
  let factor: Frac
  if (only.kind === 'bracket') {
    if (only.factors.length === 0) {
      return { ok: false, reason: 'No multiplier to move.' }
    }
    factor = only.factors[0].value
    if (isZeroF(factor)) return { ok: false, reason: 'Cannot divide by zero.' }
    const remaining = only.factors.slice(1)
    src.terms =
      remaining.length === 0
        ? normalizeTerms(only.inner.map(cloneTerm))
        : [{ ...only, factors: remaining }]
  } else if (only.kind === 'x') {
    factor = only.coeff
    if (isZeroF(factor)) return { ok: false, reason: 'Cannot divide by zero.' }
    src.terms = [X(1)]
  } else {
    return { ok: false, reason: 'Drag the number tile to add or subtract it.' }
  }

  // Always show the unfused fraction first, even 0 / k (it fuses to 0 next)
  dst.terms = [F(dst.terms.map(cloneTerm), [C(factor.n, factor.d)])]

  return { ok: true, state: next }
}

/** Drag a fraction's denominator across = to multiply the WHOLE other side (and any sibling terms). */
export function moveDivisorAcrossEquals(
  eq: EquationState,
  fromSide: SideName,
  fractionId: string,
): MoveOutcome {
  const next = cloneState(eq)
  const src = next[fromSide]
  const dstName: SideName = fromSide === 'left' ? 'right' : 'left'
  const dst = next[dstName]

  const fracIdx = src.terms.findIndex(
    (t) => t.id === fractionId && t.kind === 'fraction',
  )
  if (fracIdx === -1) {
    return { ok: false, reason: 'Fraction not found.' }
  }

  const fracTerm = src.terms[fracIdx]
  if (fracTerm.kind !== 'fraction') return { ok: false, reason: 'Not a fraction.' }

  const divTerms = fracTerm.den.map(cloneTerm)
  const lin = evalLinear(divTerms)
  if (lin && isZeroF(lin.a) && isZeroF(lin.b)) {
    return { ok: false, reason: 'Cannot divide by zero.' }
  }

  if (src.terms.length > 1) {
    const divPlain = formatTermsPlain(divTerms)
    if (src.terms.length === 2) {
      const other = src.terms.find((_, i) => i !== fracIdx)
      if (other) {
        const otherPlain = formatTermsPlain([other])
        return {
          ok: false,
          reason: `Move the ${otherPlain} first. ${divPlain} only divides the fraction.`,
        }
      }
    }
    return {
      ok: false,
      reason: `Move the other terms first. ${divPlain} only divides the fraction.`,
    }
  }

  // Unwrap this fraction into its numerator terms (applying outer sign if negative)
  const fSign = fracTerm.sign ?? 1
  const rawNum =
    fracTerm.num.length === 1 &&
    fracTerm.num[0].kind === 'bracket' &&
    !fracTerm.num[0].product &&
    isOneF(bracketFactor(fracTerm.num[0]))
      ? fracTerm.num[0].inner
      : fracTerm.num
  const unwrapped = rawNum.map((nt) =>
    fSign === -1 ? scaleTerm(nt, frac(-1)) : cloneTerm(nt),
  )

  const divProd = extractProductFactors(divTerms)
  if (divProd) {
    for (const r of collectForbiddenRestrictions(divProd.factors).restrictions) {
      next.restrictions = addRestriction(next.restrictions, r)
    }
  } else {
    next.restrictions = addRestriction(next.restrictions, computeRestriction(divTerms))
  }
  src.terms = normalizeTerms(unwrapped)
  next[dstName] = multiplySideByTerms(dst, divTerms)
  return { ok: true, state: next }
}

/** Divide the whole other side by a standalone term (adding restriction if it contains x). */
export function divideOtherSideByTerm(
  eq: EquationState,
  fromSide: SideName,
  termId: string,
): MoveOutcome {
  const next = cloneState(eq)
  const src = next[fromSide]
  const dstName: SideName = fromSide === 'left' ? 'right' : 'left'
  const dst = next[dstName]

  if (src.terms.length !== 1) {
    return { ok: false, reason: 'Can only divide when this term is alone on its side.' }
  }

  const only = src.terms.find((t) => t.id === termId)
  if (!only) return { ok: false, reason: 'Term not found.' }

  const lin = evalLinear([only])
  if (lin && isZeroF(lin.a) && isZeroF(lin.b)) {
    return { ok: false, reason: 'Cannot divide by zero.' }
  }

  const restriction = computeRestriction([only])
  next[fromSide] = { terms: [C(1)] }
  next[dstName] = isSideZero(dst.terms)
    ? { terms: [C(0)] }
    : { terms: [F(dst.terms.map(cloneTerm), [cloneTerm(only)])] }
  next.restrictions = addRestriction(next.restrictions, restriction)
  return { ok: true, state: next }
}

function formatTermsPlain(terms: Term[]): string {
  return terms
    .map((t, i) => {
      const plus = i > 0 ? '+ ' : ''
      if (t.kind === 'const') {
        const s = t.value.n < 0 ? (i > 0 ? '- ' : '-') : plus
        return `${s}${formatAbsFrac(t.value)}`
      }
      if (t.kind === 'x') {
        const s = t.coeff.n < 0 ? (i > 0 ? '- ' : '-') : plus
        const body =
          isOneF(t.coeff) || isNegOneF(t.coeff)
            ? 'x'
            : `${formatAbsFrac(t.coeff)}x`
        return `${s}${body}`
      }
      if (t.kind === 'bracket') {
        const bf = bracketFactor(t)
        const inner = t.product
          ? t.inner.map((f) => formatTermsPlain([f])).join('')
          : `(${formatTermsPlain(t.inner)})`
        if (isNegOneF(bf)) {
          return `${i > 0 ? '- ' : '-'}${inner}`
        }
        if (isOneF(bf)) {
          return `${plus}${inner}`
        }
        const s = bf.n < 0 ? (i > 0 ? '- ' : '-') : plus
        return `${s}${formatAbsFrac(bf)}${inner}`
      }
      const numRaw = formatTermsPlain(t.num)
      const denRaw = formatTermsPlain(t.den)
      const numStr = t.num.length > 1 ? `(${numRaw})` : numRaw
      const denStr = t.den.length > 1 ? `(${denRaw})` : denRaw
      const fSign = t.sign ?? 1
      const s = fSign === -1 ? (i > 0 ? '- ' : '-') : plus
      return `${s}${numStr}/${denStr}`
    })
    .join(' ')
}

/** Dragging a single bracket factor (e.g. (x - 1) or (x + 1)) across =. */
export function moveBracketOnlyAcrossEquals(
  eq: EquationState,
  fromSide: SideName,
  bracketId: string,
): MoveOutcome {
  const next = cloneState(eq)
  const src = next[fromSide]
  const dstName: SideName = fromSide === 'left' ? 'right' : 'left'
  const dst = next[dstName]

  // Case 1: top-level single bracket (e.g. 5(x - 2))
  const idx = src.terms.findIndex((t) => t.id === bracketId && t.kind === 'bracket')
  if (idx !== -1) {
    const br = src.terms[idx]
    if (br.kind !== 'bracket') return { ok: false, reason: 'Not a bracket.' }
    const bf = bracketFactor(br)
    if (src.terms.length > 1) {
      const innerStr = formatTermsPlain(br.inner)
      const factorStr = formatFrac(bf)
      return {
        ok: false,
        reason: `Move the other terms first. (${innerStr}) only multiplies ${factorStr}.`,
      }
    }
    const lin = evalLinear(br.inner)
    if (lin && isZeroF(lin.a) && isZeroF(lin.b)) {
      return { ok: false, reason: 'Cannot divide by zero.' }
    }
    const restriction = computeRestriction(br.inner)
    src.terms = [C(bf.n, bf.d)]
    dst.terms = isSideZero(dst.terms)
      ? [C(0)]
      : [F(dst.terms.map(cloneTerm), br.inner.map(cloneTerm))]
    next.restrictions = addRestriction(next.restrictions, restriction)
    return { ok: true, state: next }
  }

  // Case 2: factor bracket inside a top-level product (e.g. 2(x+1)(x+3))
  if (src.terms.length === 1) {
    const topProd = extractProductFactors(src.terms)
    const fi = topProd
      ? topProd.factors.findIndex((f) => f.id === bracketId)
      : -1
    if (topProd && fi !== -1) {
      const picked = topProd.factors[fi]
      const lin = evalLinear(picked.inner)
      if (lin && isZeroF(lin.a) && isZeroF(lin.b)) {
        return { ok: false, reason: 'Cannot divide by zero.' }
      }
      const remaining = topProd.factors.filter((_, i) => i !== fi)
      src.terms =
        remaining.length > 0
          ? [buildProductTerm(topProd.factor, remaining)]
          : [C(topProd.factor.n, topProd.factor.d)]
      const divisorFactor: Term = {
        kind: 'bracket',
        id: uid('b'),
        factors: [{ id: uid('m'), value: frac(1) }],
        inner: picked.inner.map(cloneTerm),
      }
      dst.terms = isSideZero(dst.terms)
        ? [C(0)]
        : [F(dst.terms.map(cloneTerm), [divisorFactor])]
      next.restrictions = addRestriction(
        next.restrictions,
        computeRestriction(picked.inner),
      )
      return { ok: true, state: next }
    }

    // Case 3: factor bracket inside a fraction's numerator or denominator product
    const fr = src.terms[0]
    if (fr.kind === 'fraction') {
      const numProd = extractProductFactors(fr.num)
      const nfi = numProd
        ? numProd.factors.findIndex((f) => f.id === bracketId)
        : -1
      if (numProd && nfi !== -1) {
        const picked = numProd.factors[nfi]
        const lin = evalLinear(picked.inner)
        if (lin && isZeroF(lin.a) && isZeroF(lin.b)) {
          return { ok: false, reason: 'Cannot divide by zero.' }
        }
        const remaining = numProd.factors.filter((_, i) => i !== nfi)
        fr.num =
          remaining.length > 0
            ? [buildProductTerm(numProd.factor, remaining)]
            : [C(numProd.factor.n, numProd.factor.d)]
        const divisorFactor: Term = {
          kind: 'bracket',
          id: uid('b'),
          factors: [{ id: uid('m'), value: frac(1) }],
          inner: picked.inner.map(cloneTerm),
        }
        dst.terms = isSideZero(dst.terms)
          ? [C(0)]
          : [F(dst.terms.map(cloneTerm), [divisorFactor])]
        next.restrictions = addRestriction(
          next.restrictions,
          computeRestriction(picked.inner),
        )
        return { ok: true, state: next }
      }

      const denProd = extractProductFactors(fr.den)
      const dfi = denProd
        ? denProd.factors.findIndex((f) => f.id === bracketId)
        : -1
      if (denProd && dfi !== -1) {
        const picked = denProd.factors[dfi]
        const lin = evalLinear(picked.inner)
        if (lin && isZeroF(lin.a) && isZeroF(lin.b)) {
          return { ok: false, reason: 'Cannot divide by zero.' }
        }
        const remaining = denProd.factors.filter((_, i) => i !== dfi)
        if (remaining.length === 0 && isOneF(denProd.factor)) {
          const fSign = fr.sign ?? 1
          const rawNum =
            fr.num.length === 1 &&
            fr.num[0].kind === 'bracket' &&
            !fr.num[0].product &&
            isOneF(bracketFactor(fr.num[0]))
              ? fr.num[0].inner
              : fr.num
          src.terms = normalizeTerms(
            rawNum.map((nt) =>
              fSign === -1 ? scaleTerm(nt, frac(-1)) : cloneTerm(nt),
            ),
          )
        } else if (remaining.length === 0) {
          fr.den = [C(denProd.factor.n, denProd.factor.d)]
        } else {
          fr.den = [buildProductTerm(denProd.factor, remaining)]
        }
        const multFactor: Term = {
          kind: 'bracket',
          id: uid('b'),
          factors: [{ id: uid('m'), value: frac(1) }],
          inner: picked.inner.map(cloneTerm),
        }
        next[dstName] = multiplySideByTerms(dst, [multFactor])
        next.restrictions = addRestriction(
          next.restrictions,
          computeRestriction(picked.inner),
        )
        return { ok: true, state: next }
      }
    }
  }

  // If the factor is inside a fraction/product with sibling terms, give a helpful message.
  const specific = explainBlockedInnerMove(src.terms, bracketId)
  return {
    ok: false,
    reason: specific ?? 'Move the other terms first before moving this bracket.',
  }
}

function findContainingTermList(terms: Term[], id: string): Term[] | null {
  for (const term of terms) {
    if (term.id === id) return terms
    if (term.kind === 'bracket') {
      const found = findContainingTermList(term.inner, id)
      if (found) return found
    }
    if (term.kind === 'fraction') {
      const found = findContainingTermList(term.num, id) ?? findContainingTermList(term.den, id)
      if (found) return found
    }
  }
  return null
}

/** Finds a matching linear factor present on both sides of `=` (e.g. (x+1) in (x+1)(x+2) = 2(x+1)(x+3)). */
function findCommonCrossSideFactor(
  eq: EquationState,
  sideName: SideName,
): Extract<Term, { kind: 'bracket' }> | null {
  const otherSideName: SideName = sideName === 'left' ? 'right' : 'left'
  const srcProd = extractProductFactors(eq[sideName].terms)
  const dstProd = extractProductFactors(eq[otherSideName].terms)
  if (!srcProd || !dstProd) return null
  for (const f of srcProd.factors) {
    if (dstProd.factors.some((df) => areFactorsEquivalent(f, df))) {
      return f
    }
  }
  return null
}

/** Expand a bracket by multiplying its factor into every inner term. */
export function expandBracket(
  eq: EquationState,
  sideName: SideName,
  bracketId: string,
): MoveOutcome {
  const otherSideName: SideName = sideName === 'left' ? 'right' : 'left'
  const commonFactor = findCommonCrossSideFactor(eq, sideName)
  if (commonFactor) {
    return {
      ok: false,
      reason: `Move ${formatCompactTerms([commonFactor])} ${otherSideName} and cancel it first.`,
    }
  }

  const next = cloneState(eq)
  const terms = findContainingTermList(next[sideName].terms, bracketId)
  if (!terms) return { ok: false, reason: 'Bracket not found.' }
  const idx = terms.findIndex((t) => t.id === bracketId)
  const br = terms[idx]
  if (br.kind !== 'bracket') return { ok: false, reason: 'Not a bracket.' }

  // Block expanding a factor that still shares a match in the same fraction's num/den.
  const onlySide = next[sideName].terms[0]
  if (next[sideName].terms.length === 1 && onlySide.kind === 'fraction') {
    const np = extractProductFactors(onlySide.num)
    const dp = extractProductFactors(onlySide.den)
    if (np && dp) {
      const match = np.factors.find((nf) =>
        dp.factors.some((df) => areFactorsEquivalent(nf, df)),
      )
      if (match) {
        return {
          ok: false,
          reason: `Cancel ${formatCompactTerms([match])} first before expanding.`,
        }
      }
    }
  }

  if (br.product) {
    const bf = bracketFactor(br)
    if (isOneF(bf)) {
      return { ok: false, reason: 'Cannot expand a product of brackets.' }
    }
    const [first, ...rest] = br.inner
    if (!first) return { ok: false, reason: 'Nothing to expand.' }
    const scaledFirst = scaleTerm(first, bf)
    br.factors = [{ id: uid('m'), value: frac(1) }]
    br.inner = [scaledFirst, ...rest]
    return { ok: true, state: next }
  }

  const bf = bracketFactor(br)
  const expanded = br.inner.map((innerTerm) => scaleTerm(innerTerm, bf))
  terms.splice(idx, 1, ...expanded)
  terms.splice(0, terms.length, ...normalizeTerms(terms))
  return { ok: true, state: next }
}

/** Unwraps redundant factor-1 brackets around a whole term list, e.g. [(4x+5)] -> [4x, 5]. */
function unwrapPlainBracketTerms(terms: Term[]): Term[] {
  let cur = terms
  while (
    cur.length === 1 &&
    cur[0].kind === 'bracket' &&
    isOneF(bracketFactor(cur[0]))
  ) {
    cur = cur[0].inner
  }
  return cur
}

/** Distribute a fraction's constant denominator across its numerator terms. */
export function distributeDivisor(
  eq: EquationState,
  sideName: SideName,
  fractionId: string,
): MoveOutcome {
  const next = cloneState(eq)
  const side = next[sideName]
  const idx = side.terms.findIndex(
    (t) => t.id === fractionId && t.kind === 'fraction',
  )
  if (idx === -1) return { ok: false, reason: 'Fraction not found.' }
  const fr = side.terms[idx]
  if (fr.kind !== 'fraction') return { ok: false, reason: 'Not a fraction.' }
  if (fr.den.length !== 1 || fr.den[0].kind !== 'const') {
    return { ok: false, reason: 'Can only distribute a constant divisor.' }
  }

  const k = fr.den[0].value
  if (isZeroF(k)) return { ok: false, reason: 'Cannot divide by zero.' }

  const factor = divF(frac(fr.sign ?? 1), k)
  const numTerms = unwrapPlainBracketTerms(fr.num)
  const distributed = numTerms.map((t) => scaleTerm(t, factor))
  side.terms.splice(idx, 1, ...distributed)
  side.terms = normalizeTerms(side.terms)
  return { ok: true, state: next }
}

/**
 * Shared legality check for clicking a fraction's denominator: true exactly
 * when a tap will split or distribute it via `splitFraction` / `distributeDivisor`.
 */
export function canSplitDenominator(
  eq: EquationState,
  sideName: SideName,
  fractionId: string,
): boolean {
  const side = eq[sideName]
  const fr = side.terms.find(
    (t) => t.id === fractionId && t.kind === 'fraction',
  )
  if (!fr || fr.kind !== 'fraction') return false
  const denOnly = fr.den.length === 1 ? fr.den[0] : null
  return denOnly !== null && denOnly.kind === 'const' && !isZeroF(denOnly.value)
}

/** True when a fraction's denominator click can split it into per-term fractions. */
export function canSplitFraction(
  eq: EquationState,
  sideName: SideName,
  fractionId: string,
): boolean {
  const side = eq[sideName]
  const fr = side.terms.find(
    (t) => t.id === fractionId && t.kind === 'fraction',
  )
  if (!fr || fr.kind !== 'fraction') return false
  const denOnly = fr.den.length === 1 ? fr.den[0] : null
  const numTerms = unwrapPlainBracketTerms(fr.num)
  if (numTerms.length === 1 && isProductBracket(numTerms[0])) return false
  return (
    numTerms.length >= 2 &&
    denOnly !== null &&
    denOnly.kind === 'const' &&
    !isZeroF(denOnly.value)
  )
}

/** True when clicking a fraction's constant denominator distributes it into a single bracket, e.g. 2(x-1)/3 -> (2/3)(x-1). */
export function canDistributeBracketFraction(
  eq: EquationState,
  sideName: SideName,
  fractionId: string,
): boolean {
  const side = eq[sideName]
  const fr = side.terms.find(
    (t) => t.id === fractionId && t.kind === 'fraction',
  )
  if (!fr || fr.kind !== 'fraction') return false
  const denOnly = fr.den.length === 1 ? fr.den[0] : null
  const numTerms = unwrapPlainBracketTerms(fr.num)
  return (
    denOnly !== null &&
    denOnly.kind === 'const' &&
    !isZeroF(denOnly.value) &&
    numTerms.length === 1 &&
    numTerms[0].kind === 'bracket'
  )
}

/**
 * Split (a + b)/k into a/k + b/k — one fraction per numerator term, keeping
 * the denominator unreduced so the usual fusion pass can simplify each piece.
 */
export function splitFraction(
  eq: EquationState,
  sideName: SideName,
  fractionId: string,
): { ok: true; state: EquationState; splitIds: string[] } | MoveError {
  const next = cloneState(eq)
  const side = next[sideName]
  const idx = side.terms.findIndex(
    (t) => t.id === fractionId && t.kind === 'fraction',
  )
  if (idx === -1) return { ok: false, reason: 'Fraction not found.' }
  const fr = side.terms[idx]
  if (fr.kind !== 'fraction') return { ok: false, reason: 'Not a fraction.' }
  const numTerms = unwrapPlainBracketTerms(fr.num)
  if (numTerms.length < 2) {
    return { ok: false, reason: 'Only a multi-term numerator can split.' }
  }
  const denOnly = fr.den.length === 1 ? fr.den[0] : null
  if (
    !denOnly ||
    denOnly.kind !== 'const' ||
    isZeroF(denOnly.value)
  ) {
    return { ok: false, reason: 'Can only split a constant divisor.' }
  }

  const fSign = fr.sign ?? 1
  const pieces = numTerms.map((nt) => {
    // Fold a negative numerator scalar into the piece sign so each split
    // fraction renders canonically (−5/6, not + −5/6).
    let sign: 1 | -1 = fSign
    let numTerm = cloneTerm(nt)
    if (numTerm.kind === 'const' && numTerm.value.n < 0) {
      sign = (fSign * -1) as 1 | -1
      numTerm = { ...numTerm, value: frac(-numTerm.value.n, numTerm.value.d) }
    } else if (numTerm.kind === 'x' && numTerm.coeff.n < 0) {
      sign = (fSign * -1) as 1 | -1
      numTerm = { ...numTerm, coeff: frac(-numTerm.coeff.n, numTerm.coeff.d) }
    }
    return {
      kind: 'fraction' as const,
      id: uid('f'),
      num: [numTerm],
      den: [
        {
          kind: 'const' as const,
          id: uid('c'),
          value: { ...denOnly.value },
        },
      ],
      sign,
      splitPiece: true as const,
    }
  })
  side.terms.splice(idx, 1, ...pieces)
  side.terms = normalizeTerms(side.terms)
  return { ok: true, state: next, splitIds: pieces.map((p) => p.id) }
}

/** Collapse already-reduced const/const fractions produced by splitFraction into single const tiles (e.g. +5/6). */
export function collapseSplitConstFractions(
  eq: EquationState,
  sideName: SideName,
  splitIds?: Set<string>,
): { state: EquationState; changed: boolean } {
  let changed = false
  const next = cloneState(eq)
  const side = next[sideName]
  side.terms = side.terms.map((t) => {
    if (
      t.kind === 'fraction' &&
      (splitIds?.has(t.id) || t.splitPiece === true) &&
      t.num.length === 1 &&
      t.num[0].kind === 'const' &&
      t.den.length === 1 &&
      t.den[0].kind === 'const' &&
      !isZeroF(t.den[0].value)
    ) {
      changed = true
      const signedNum = mulF(t.num[0].value, frac(t.sign ?? 1))
      return { kind: 'const', id: uid('c'), value: divF(signedNum, t.den[0].value) }
    }
    return t
  })
  return { state: next, changed }
}

/** Tap like terms or common factor on a side to factorise / combine. */
export function tapToFactoriseOrCombine(
  eq: EquationState,
  sideName: SideName,
  termId: string,
): MoveOutcome {
  const next = cloneState(eq)
  const side = next[sideName]

  const tapped = side.terms.find((t) => t.id === termId)
  if (!tapped) return { ok: false, reason: 'Tap a top-level term.' }

  if (tapped.kind === 'const' || tapped.kind === 'x') {
    const sameKind = side.terms.filter((t) => t.kind === tapped.kind)
    if (sameKind.length >= 2) {
      return fuseFirstPair(eq, sideName, tapped.kind)
    }
  }

  if (
    side.terms.length >= 2 &&
    side.terms.every((t) => t.kind === 'const' || t.kind === 'x')
  ) {
    const ints: number[] = []
    let allIntegers = true
    for (const t of side.terms) {
      const f = t.kind === 'const' ? t.value : t.coeff
      if (f.d !== 1) {
        allIntegers = false
        break
      }
      ints.push(Math.abs(f.n))
    }
    if (allIntegers && ints.length >= 2) {
      const common = ints.reduce((acc, v) => gcd(acc, v))
      if (common > 1) {
        const factor = frac(common)
        const inner = side.terms.map((t) => scaleTerm(t, frac(1, common)))
        side.terms = [B(factor, inner)]
        return { ok: true, state: next }
      }
    }
  }

  return { ok: false, reason: 'No common factor or like terms to factorise here.' }
}

// --- Fusion (Atomas-style like-term magnet) ---

export type FusionCandidate =
  | {
      type: 'pair'
      side: SideName
      kind: 'const' | 'x'
      firstId: string
      secondId: string
      /** Set when the pair lives inside a fraction's numerator or denominator. */
      fractionId?: string
      part?: 'num' | 'den'
      /** Set when the pair lives inside a bracket's inner term list. */
      bracketId?: string
    }
  | {
      type: 'fraction'
      side: SideName
      fractionId: string
      numId: string
      denId: string
    }
  | {
      type: 'product'
      side: SideName
      bracketId: string
      firstId: string
      secondId: string
    }
  | {
      type: 'coeffx'
      side: SideName
      termId: string
    }
  | {
      type: 'xfrac'
      side: SideName
      xId: string
      fracId: string
    }
  | {
      type: 'cancel'
      side: SideName
      fractionId: string
      numFactorId: string
      denFactorId: string
    }

/** Every fraction num/den and bracket inner sum-list inside a side, at any depth. */
function nestedSumLists(
  terms: Term[],
): { list: Term[]; fractionId?: string; part?: 'num' | 'den'; bracketId?: string }[] {
  const out: {
    list: Term[]
    fractionId?: string
    part?: 'num' | 'den'
    bracketId?: string
  }[] = []
  const walk = (ts: Term[]) => {
    for (const t of ts) {
      if (t.kind === 'fraction') {
        out.push({ list: t.num, fractionId: t.id, part: 'num' })
        out.push({ list: t.den, fractionId: t.id, part: 'den' })
        walk(t.num)
        walk(t.den)
      } else if (t.kind === 'bracket') {
        if (!t.product) {
          out.push({ list: t.inner, bracketId: t.id })
        }
        walk(t.inner)
      }
    }
  }
  walk(terms)
  return out
}

/** Finds a term anywhere inside a side, including fraction num/den and bracket inner. */
function findTermDeep(terms: Term[], id: string): Term | null {
  for (const t of terms) {
    if (t.id === id) return t
    if (t.kind === 'bracket') {
      const r = findTermDeep(t.inner, id)
      if (r) return r
    }
    if (t.kind === 'fraction') {
      const r = findTermDeep(t.num, id) ?? findTermDeep(t.den, id)
      if (r) return r
    }
  }
  return null
}

/** If t is a fraction equal to k*x (constant denominator, no constant part), return k. */
function fractionXOnlyCoeff(t: Term): Frac | null {
  if (t.kind !== 'fraction') return null
  const fl = evalLinear([t])
  if (!fl || isZeroF(fl.a) || !isZeroF(fl.b)) return null
  return fl.a
}

/** Scalar a single-term numerator contributes when checking fraction reducibility. */
function fractionNumScalar(t: Term): Frac | null {
  if (t.kind === 'const') return t.value
  if (t.kind === 'x') return t.coeff
  return null
}

export function findFusionCandidate(eq: EquationState): FusionCandidate | null {
  for (const sideName of ['left', 'right'] as const) {
    const side = eq[sideName]
    const consts = side.terms.filter((t) => t.kind === 'const')
    if (consts.length >= 2) {
      return {
        type: 'pair',
        side: sideName,
        kind: 'const',
        firstId: consts[0].id,
        secondId: consts[1].id,
      }
    }
    const xs = side.terms.filter((t) => t.kind === 'x')
    if (xs.length >= 2) {
      return {
        type: 'pair',
        side: sideName,
        kind: 'x',
        firstId: xs[0].id,
        secondId: xs[1].id,
      }
    }
    const loneX = side.terms.find((t) => t.kind === 'x')
    if (loneX) {
      const xFrac = side.terms.find(
        (t) => t.id !== loneX.id && fractionXOnlyCoeff(t) !== null,
      )
      if (xFrac && xFrac.kind === 'fraction') {
        return {
          type: 'xfrac',
          side: sideName,
          xId: loneX.id,
          fracId: xFrac.id,
        }
      }
    }
    const reducibleFrac = side.terms.find((t) => {
      if (
        t.kind !== 'fraction' ||
        t.num.length !== 1 ||
        t.den.length !== 1 ||
        t.den[0].kind !== 'const' ||
        isZeroF(t.den[0].value)
      ) {
        return false
      }
      const num = fractionNumScalar(t.num[0])
      if (!num) return false
      const den = t.den[0].value
      // Already-reduced plain fractions (e.g. 1/2) must not fuse on their own,
      // unless both numerator and denominator are negative (e.g. -13/-2 -> 13/2).
      if (num.d === 1 && den.d === 1) {
        if (num.n < 0 && den.n < 0) return true
        return gcd(Math.abs(num.n), Math.abs(den.n)) > 1
      }
      return true
    })
    if (reducibleFrac && reducibleFrac.kind === 'fraction') {
      return {
        type: 'fraction',
        side: sideName,
        fractionId: reducibleFrac.id,
        numId: reducibleFrac.num[0].id,
        denId: reducibleFrac.den[0].id,
      }
    }
    const productBracket = side.terms.find(
      (t) => t.kind === 'bracket' && t.factors.length >= 2,
    )
    if (productBracket && productBracket.kind === 'bracket') {
      return {
        type: 'product',
        side: sideName,
        bracketId: productBracket.id,
        firstId: productBracket.factors[0].id,
        secondId: productBracket.factors[1].id,
      }
    }
    // Like terms inside brackets and fraction numerators/denominators fuse
    // with the same rules as top-level terms — never across a boundary.
    for (const { list, fractionId, part, bracketId } of nestedSumLists(side.terms)) {
      const consts = list.filter((t) => t.kind === 'const')
      if (consts.length >= 2) {
        return {
          type: 'pair',
          side: sideName,
          kind: 'const',
          firstId: consts[0].id,
          secondId: consts[1].id,
          fractionId,
          part,
          bracketId,
        }
      }
      const xs = list.filter((t) => t.kind === 'x')
      if (xs.length >= 2) {
        return {
          type: 'pair',
          side: sideName,
          kind: 'x',
          firstId: xs[0].id,
          secondId: xs[1].id,
          fractionId,
          part,
          bracketId,
        }
      }
    }
  }
  return null
}

export function applyFusion(
  eq: EquationState,
  candidate: FusionCandidate,
): { ok: true; state: EquationState; resultId: string } | MoveError {
  if (candidate.type === 'cancel') {
    // Manual only: cancel matching linear factors multiplying the whole numerator
    // and whole denominator of the same fraction.
    const next = cloneState(eq)
    const side = next[candidate.side]
    const idx = side.terms.findIndex(
      (t) => t.id === candidate.fractionId && t.kind === 'fraction',
    )
    if (idx === -1) return { ok: false, reason: 'Fraction not found.' }
    const fr = side.terms[idx]
    if (fr.kind !== 'fraction') return { ok: false, reason: 'Not a fraction.' }
    const numProd = extractProductFactors(fr.num)
    const denProd = extractProductFactors(fr.den)
    if (!numProd || !denProd) {
      return { ok: false, reason: 'That factor does not multiply the whole fraction.' }
    }
    const ni = numProd.factors.findIndex((f) => f.id === candidate.numFactorId)
    const di = denProd.factors.findIndex((f) => f.id === candidate.denFactorId)
    if (ni === -1 || di === -1) {
      return { ok: false, reason: 'Matching factor not found.' }
    }
    if (!areFactorsEquivalent(numProd.factors[ni], denProd.factors[di])) {
      return { ok: false, reason: 'Those factors do not match.' }
    }
    const remNum = numProd.factors.filter((_, i) => i !== ni)
    const remDen = denProd.factors.filter((_, i) => i !== di)
    const newNum: Term[] =
      remNum.length > 0
        ? [buildProductTerm(numProd.factor, remNum)]
        : [C(numProd.factor.n, numProd.factor.d)]
    if (remDen.length === 0 && isOneF(denProd.factor)) {
      const fSign = fr.sign ?? 1
      const rawNum =
        remNum.length === 1 && isOneF(numProd.factor)
          ? remNum[0].inner.map(cloneTerm)
          : newNum
      const unwrapped = rawNum.map((nt) =>
        fSign === -1 ? scaleTerm(nt, frac(-1)) : nt,
      )
      side.terms.splice(idx, 1, ...unwrapped)
      side.terms = normalizeTerms(side.terms)
      return { ok: true, state: next, resultId: unwrapped[0].id }
    }
    fr.num = newNum
    fr.den =
      remDen.length > 0
        ? [buildProductTerm(denProd.factor, remDen)]
        : [C(denProd.factor.n, denProd.factor.d)]
    return { ok: true, state: next, resultId: fr.id }
  }
  if (candidate.type === 'product') {
    const next = cloneState(eq)
    const side = next[candidate.side]
    const idx = side.terms.findIndex(
      (t) => t.id === candidate.bracketId && t.kind === 'bracket',
    )
    if (idx === -1) return { ok: false, reason: 'Bracket not found.' }
    const br = side.terms[idx]
    if (br.kind !== 'bracket' || br.factors.length < 2) {
      return { ok: false, reason: 'No product factors to fuse.' }
    }
    const fi1 = br.factors.findIndex((f) => f.id === candidate.firstId)
    const fi2 = br.factors.findIndex((f) => f.id === candidate.secondId)
    if (fi1 === -1 || fi2 === -1 || fi1 === fi2) {
      return { ok: false, reason: 'Factors not found.' }
    }
    const combined: FactorItem = {
      id: uid('m'),
      value: mulF(br.factors[fi1].value, br.factors[fi2].value),
    }
    const [lo, hi] = fi1 < fi2 ? [fi1, fi2] : [fi2, fi1]
    br.factors.splice(hi, 1)
    br.factors.splice(lo, 1, combined)
    return { ok: true, state: next, resultId: combined.id }
  }
  if (candidate.type === 'coeffx') {
    // Manual only: fold a fractional coefficient into the x as a fraction,
    // e.g. (1/13)x -> x/13. Never offered by findFusionCandidate.
    const next = cloneState(eq)
    const side = next[candidate.side]
    const idx = side.terms.findIndex(
      (t) => t.id === candidate.termId && t.kind === 'x',
    )
    if (idx === -1) return { ok: false, reason: 'x term not found.' }
    const xt = side.terms[idx]
    if (xt.kind !== 'x') return { ok: false, reason: 'Not an x term.' }
    const c = xt.coeff
    const fused: Term = {
      kind: 'fraction',
      id: uid('f'),
      num: [
        { kind: 'x', id: uid('x'), coeff: frac(Math.abs(c.n)) },
      ],
      den: [C(c.d)],
      sign: c.n < 0 ? -1 : 1,
    }
    side.terms.splice(idx, 1, fused)
    side.terms = normalizeTerms(side.terms)
    return { ok: true, state: next, resultId: fused.id }
  }
  if (candidate.type === 'xfrac') {
    // Fuse a lone x term with an x-only fraction on the same side:
    // 2x - x/5 -> (9/5)x
    const next = cloneState(eq)
    const side = next[candidate.side]
    const xi = side.terms.findIndex(
      (t) => t.id === candidate.xId && t.kind === 'x',
    )
    const fi = side.terms.findIndex(
      (t) => t.id === candidate.fracId && t.kind === 'fraction',
    )
    if (xi === -1 || fi === -1) return { ok: false, reason: 'Terms not found.' }
    const xt = side.terms[xi]
    const fr = side.terms[fi]
    if (xt.kind !== 'x' || fr.kind !== 'fraction') {
      return { ok: false, reason: 'Mismatched terms.' }
    }
    const fl = evalLinear([fr])
    if (!fl || !isZeroF(fl.b)) {
      return { ok: false, reason: 'Cannot fuse these terms.' }
    }
    const fused: Term = {
      kind: 'x',
      id: uid('x'),
      coeff: addF(xt.coeff, fl.a),
    }
    const [lo, hi] = xi < fi ? [xi, fi] : [fi, xi]
    side.terms.splice(hi, 1)
    side.terms.splice(lo, 1, fused)
    side.terms = normalizeTerms(side.terms)
    const resultId =
      side.terms.find((t) => t.id === fused.id)?.id ??
      side.terms[0]?.id ??
      fused.id
    return { ok: true, state: next, resultId }
  }
  if (candidate.type === 'pair') {
    const next = cloneState(eq)
    const side = next[candidate.side]
    // Pairs inside a bracket or fraction fuse within that container only.
    let terms: Term[]
    let fraction: Term | null = null
    let bracket: Term | null = null
    if (candidate.bracketId) {
      const br = findTermDeep(side.terms, candidate.bracketId)
      if (!br || br.kind !== 'bracket') {
        return { ok: false, reason: 'Bracket not found.' }
      }
      bracket = br
      terms = br.inner
    } else if (candidate.fractionId) {
      const fr = findTermDeep(side.terms, candidate.fractionId)
      if (!fr || fr.kind !== 'fraction') {
        return { ok: false, reason: 'Fraction not found.' }
      }
      fraction = fr
      terms = candidate.part === 'den' ? fr.den : fr.num
    } else {
      terms = side.terms
    }
    const i1 = terms.findIndex((t) => t.id === candidate.firstId)
    const i2 = terms.findIndex((t) => t.id === candidate.secondId)
    if (i1 === -1 || i2 === -1 || i1 === i2) {
      return { ok: false, reason: 'No like terms to fuse.' }
    }

    const t1 = terms[i1]
    const t2 = terms[i2]

    let fused: Term
    if (candidate.kind === 'const' && t1.kind === 'const' && t2.kind === 'const') {
      fused = { kind: 'const', id: uid('c'), value: addF(t1.value, t2.value) }
    } else if (candidate.kind === 'x' && t1.kind === 'x' && t2.kind === 'x') {
      fused = { kind: 'x', id: uid('x'), coeff: addF(t1.coeff, t2.coeff) }
    } else {
      return { ok: false, reason: 'Mismatched terms.' }
    }

    // Remove the higher index first so the lower index stays valid,
    // then replace the lower one — both originals must be gone.
    const [lo, hi] = i1 < i2 ? [i1, i2] : [i2, i1]
    terms.splice(hi, 1)
    terms.splice(lo, 1, fused)
    if (bracket && bracket.kind === 'bracket') {
      bracket.inner = normalizeTerms(bracket.inner)
    } else if (fraction && fraction.kind === 'fraction') {
      if (candidate.part === 'den') {
        fraction.den = normalizeTerms(fraction.den)
      } else {
        fraction.num = normalizeTerms(fraction.num)
      }
    } else {
      side.terms = normalizeTerms(side.terms)
    }
    const resultId = terms.find((t) => t.id === fused.id)?.id ?? terms[0].id
    return { ok: true, state: next, resultId }
  }

  // Fraction fusion: F([single], [C(k)]) -> simplified single term
  const next = cloneState(eq)
  const side = next[candidate.side]
  const idx = side.terms.findIndex(
    (t) => t.id === candidate.fractionId && t.kind === 'fraction',
  )
  if (idx === -1) return { ok: false, reason: 'Fraction not found.' }
  const fr = side.terms[idx]
  if (
    fr.kind !== 'fraction' ||
    fr.num.length !== 1 ||
    fr.den.length !== 1 ||
    fr.den[0].kind !== 'const'
  ) {
    return { ok: false, reason: 'Cannot simplify this fraction.' }
  }

  const k = fr.den[0].value
  if (isZeroF(k)) return { ok: false, reason: 'Cannot divide by zero.' }

  const effDen = mulF(k, frac(fr.sign ?? 1))
  const numTerm = fr.num[0]
  let simplified: Term[]
  if (numTerm.kind === 'const') {
    simplified = [{ kind: 'const', id: uid('c'), value: divF(numTerm.value, effDen) }]
  } else if (numTerm.kind === 'x') {
    simplified = [{ kind: 'x', id: uid('x'), coeff: divF(numTerm.coeff, effDen) }]
  } else if (numTerm.kind === 'bracket') {
    const newFactor = divF(bracketFactor(numTerm), effDen)
    simplified = isOneF(newFactor)
      ? numTerm.inner.map(cloneTerm)
      : [{ ...numTerm, id: uid('b'), factors: [{ id: uid('m'), value: newFactor }] }]
  } else {
    return { ok: false, reason: 'Cannot simplify nested fraction.' }
  }

  side.terms.splice(idx, 1, ...simplified)
  side.terms = normalizeTerms(side.terms)
  const resultId = simplified[0].id
  return { ok: true, state: next, resultId }
}

export function fuseFirstPair(
  eq: EquationState,
  sideName: SideName,
  kind: 'const' | 'x',
): MoveOutcome {
  const next = cloneState(eq)
  const side = next[sideName]
  const indices: number[] = []
  side.terms.forEach((t, i) => {
    if (t.kind === kind && indices.length < 2) indices.push(i)
  })
  if (indices.length < 2) return { ok: false, reason: 'No like terms to fuse.' }

  const [i1, i2] = indices
  const t1 = side.terms[i1]
  const t2 = side.terms[i2]

  let fused: Term
  if (kind === 'const' && t1.kind === 'const' && t2.kind === 'const') {
    fused = { kind: 'const', id: uid('c'), value: addF(t1.value, t2.value) }
  } else if (kind === 'x' && t1.kind === 'x' && t2.kind === 'x') {
    fused = { kind: 'x', id: uid('x'), coeff: addF(t1.coeff, t2.coeff) }
  } else {
    return { ok: false, reason: 'Mismatched terms.' }
  }

  side.terms.splice(i2, 1)
  side.terms.splice(i1, 1, fused)
  side.terms = normalizeTerms(side.terms)
  return { ok: true, state: next }
}

// --- Manual fusion (player drags one term onto a partner in the same sum) ---

export interface TermLocation {
  side: SideName
  role: 'top' | 'num' | 'den' | 'factor' | 'inner' | 'coeff'
  termId: string
  fractionId?: string
  bracketId?: string
}

/** Finds where a term or factor id lives: top-level, fraction num/den, bracket factor or inner. */
export function locateTerm(eq: EquationState, id: string): TermLocation | null {
  for (const sideName of ['left', 'right'] as const) {
    const side = eq[sideName]
    const search = (
      terms: Term[],
      role: TermLocation['role'],
      fractionId?: string,
      bracketId?: string,
    ): TermLocation | null => {
      for (const t of terms) {
        if (t.id === id) {
          return { side: sideName, role, termId: id, fractionId, bracketId }
        }
        if (t.kind === 'bracket') {
          for (const f of t.factors) {
            if (f.id === id) {
              return {
                side: sideName,
                role: 'factor',
                termId: id,
                bracketId: t.id,
              }
            }
          }
          const inner = search(
            t.inner,
            t.product ? role : 'inner',
            fractionId,
            t.id,
          )
          if (inner) return inner
        }
        if (t.kind === 'fraction') {
          const num = search(t.num, 'num', t.id, bracketId)
          if (num) return num
          const den = search(t.den, 'den', t.id, bracketId)
          if (den) return den
        }
      }
      return null
    }
    const found = search(side.terms, 'top')
    if (found) return found
  }
  return null
}

function findTermInSide(side: Side, id: string): Term | null {
  for (const t of side.terms) {
    if (t.id === id) return t
  }
  return null
}

export type ManualFusionCheck =
  | { ok: true; candidate: FusionCandidate }
  | { ok: false; reason: string }

/** Validates dragging `dragged` onto `target`: same-side like terms, fraction num/den, or product factors. */
export function manualFusionCheck(
  eq: EquationState,
  dragged: TermLocation,
  target: TermLocation,
): ManualFusionCheck {
  if (dragged.side !== target.side) {
    return { ok: false, reason: 'Drop it on a term on the same side.' }
  }

  // Dragging a lone x term's coefficient pill onto its x folds it into a
  // fraction: (1/13)x -> x/13. Manual only — never auto-fused.
  if (dragged.role === 'coeff') {
    if (target.role !== 'top' || target.termId !== dragged.termId) {
      return { ok: false, reason: 'Drop the coefficient on the x it multiplies.' }
    }
    const sideTerms = eq[dragged.side].terms
    const xt =
      sideTerms.length === 1 && sideTerms[0].id === dragged.termId
        ? sideTerms[0]
        : null
    if (!xt || xt.kind !== 'x') {
      return { ok: false, reason: 'The coefficient can only fuse with its own x.' }
    }
    if (xt.coeff.d === 1) {
      return { ok: false, reason: 'A whole-number coefficient is already fused.' }
    }
    return {
      ok: true,
      candidate: { type: 'coeffx', side: dragged.side, termId: dragged.termId },
    }
  }

  if (dragged.termId === target.termId) {
    // Dropping a lone fractional-coeff x onto its own tile group (its
    // coefficient pill) is the coeffx fusion in reverse: x -> x/13 too.
    if (dragged.role === 'top' && target.role === 'top') {
      const sideTerms = eq[dragged.side].terms
      const only = sideTerms.length === 1 ? sideTerms[0] : null
      if (only && only.kind === 'x' && only.id === dragged.termId && only.coeff.d !== 1) {
        return {
          ok: true,
          candidate: {
            type: 'coeffx',
            side: dragged.side,
            termId: dragged.termId,
          },
        }
      }
    }
    return { ok: false, reason: 'Drop it on a different term.' }
  }
  const side = dragged.side

  if (dragged.role === 'top' && target.role === 'top') {
    const t1 = findTermInSide(eq[side], dragged.termId)
    const t2 = findTermInSide(eq[side], target.termId)
    if (!t1 || !t2) return { ok: false, reason: 'Term not found.' }
    if (t1.kind === 'const' && t2.kind === 'const') {
      return {
        ok: true,
        candidate: {
          type: 'pair',
          side,
          kind: 'const',
          firstId: t1.id,
          secondId: t2.id,
        },
      }
    }
    if (t1.kind === 'x' && t2.kind === 'x') {
      return {
        ok: true,
        candidate: {
          type: 'pair',
          side,
          kind: 'x',
          firstId: t1.id,
          secondId: t2.id,
        },
      }
    }
    if (
      (t1.kind === 'const' && t2.kind === 'x') ||
      (t1.kind === 'x' && t2.kind === 'const')
    ) {
      return { ok: false, reason: 'A number and an x term cannot fuse.' }
    }
    return { ok: false, reason: 'Only numbers or x terms can fuse here.' }
  }

  // Like terms within the same bracket fuse; never across bracket boundaries.
  if (dragged.role === 'inner' && target.role === 'inner') {
    if (dragged.bracketId !== target.bracketId) {
      return { ok: false, reason: 'Those belong to different brackets.' }
    }
    const br = findTermDeep(eq[side].terms, dragged.bracketId ?? '')
    if (!br || br.kind !== 'bracket') {
      return { ok: false, reason: 'Bracket not found.' }
    }
    const t1 = br.inner.find((t) => t.id === dragged.termId)
    const t2 = br.inner.find((t) => t.id === target.termId)
    if (!t1 || !t2) return { ok: false, reason: 'Term not found.' }
    const loc = { type: 'pair' as const, side, bracketId: br.id }
    if (t1.kind === 'const' && t2.kind === 'const') {
      return {
        ok: true,
        candidate: { ...loc, kind: 'const', firstId: t1.id, secondId: t2.id },
      }
    }
    if (t1.kind === 'x' && t2.kind === 'x') {
      return {
        ok: true,
        candidate: { ...loc, kind: 'x', firstId: t1.id, secondId: t2.id },
      }
    }
    if (
      (t1.kind === 'const' && t2.kind === 'x') ||
      (t1.kind === 'x' && t2.kind === 'const')
    ) {
      return { ok: false, reason: 'A number and an x term cannot fuse.' }
    }
    return { ok: false, reason: 'Only numbers or x terms can fuse here.' }
  }

  // Like terms within the same numerator or the same denominator fuse;
  // numerator and denominator never fuse with each other here.
  const samePart =
    (dragged.role === 'num' && target.role === 'num') ||
    (dragged.role === 'den' && target.role === 'den')
  if (samePart) {
    if (dragged.fractionId !== target.fractionId) {
      return { ok: false, reason: 'Those belong to different fractions.' }
    }
    const fr = findTermDeep(eq[side].terms, dragged.fractionId ?? '')
    if (!fr || fr.kind !== 'fraction') {
      return { ok: false, reason: 'Fraction not found.' }
    }
    const list = dragged.role === 'num' ? fr.num : fr.den
    const t1 = list.find((t) => t.id === dragged.termId)
    const t2 = list.find((t) => t.id === target.termId)
    if (!t1 || !t2) return { ok: false, reason: 'Term not found.' }
    const part = dragged.role as 'num' | 'den'
    const loc = {
      type: 'pair' as const,
      side,
      fractionId: fr.id,
      part,
    }
    if (t1.kind === 'const' && t2.kind === 'const') {
      return {
        ok: true,
        candidate: { ...loc, kind: 'const', firstId: t1.id, secondId: t2.id },
      }
    }
    if (t1.kind === 'x' && t2.kind === 'x') {
      return {
        ok: true,
        candidate: { ...loc, kind: 'x', firstId: t1.id, secondId: t2.id },
      }
    }
    if (
      (t1.kind === 'const' && t2.kind === 'x') ||
      (t1.kind === 'x' && t2.kind === 'const')
    ) {
      return { ok: false, reason: 'A number and an x term cannot fuse.' }
    }
    return { ok: false, reason: 'Only numbers or x terms can fuse here.' }
  }

  const isNumDen =
    dragged.fractionId !== undefined &&
    dragged.fractionId === target.fractionId &&
    ((dragged.role === 'num' && target.role === 'den') ||
      (dragged.role === 'den' && target.role === 'num'))
  if (isNumDen) {
    const fracTerm = eq[side].terms.find(
      (t) => t.id === dragged.fractionId && t.kind === 'fraction',
    )
    if (!fracTerm || fracTerm.kind !== 'fraction') {
      return { ok: false, reason: 'This fraction cannot be simplified.' }
    }
    // Check manual factor cancellation first: both numerator and denominator
    // must be pure products of linear factors so sums like (x+1+2)/(x+1) never cancel.
    const numId = dragged.role === 'num' ? dragged.termId : target.termId
    const denId = dragged.role === 'den' ? dragged.termId : target.termId
    const numProd = extractProductFactors(fracTerm.num)
    const denProd = extractProductFactors(fracTerm.den)
    if (numProd && denProd) {
      const nf = numProd.factors.find((f) => f.id === numId)
      const df = denProd.factors.find((f) => f.id === denId)
      if (nf && df && areFactorsEquivalent(nf, df)) {
        return {
          ok: true,
          candidate: {
            type: 'cancel',
            side,
            fractionId: fracTerm.id,
            numFactorId: nf.id,
            denFactorId: df.id,
          },
        }
      }
      if (nf && df) {
        return { ok: false, reason: 'Only identical factors can cancel.' }
      }
    }
    if (
      fracTerm.num.length !== 1 ||
      fracTerm.den.length !== 1 ||
      fracTerm.den[0].kind !== 'const' ||
      (fracTerm.num[0].kind !== 'const' && fracTerm.num[0].kind !== 'x')
    ) {
      return { ok: false, reason: 'This factor does not multiply the whole numerator and denominator.' }
    }
    return {
      ok: true,
      candidate: {
        type: 'fraction',
        side,
        fractionId: fracTerm.id,
        numId: fracTerm.num[0].id,
        denId: fracTerm.den[0].id,
      },
    }
  }

  if (dragged.role === 'factor' && target.role === 'factor') {
    if (dragged.bracketId !== target.bracketId) {
      return { ok: false, reason: 'Those factors belong to different brackets.' }
    }
    return {
      ok: true,
      candidate: {
        type: 'product',
        side,
        bracketId: dragged.bracketId ?? '',
        firstId: dragged.termId,
        secondId: target.termId,
      },
    }
  }

  return { ok: false, reason: 'Those terms cannot fuse.' }
}

/** Swap the entire left and right sides without changing any signs or operations. */
export function swapEquationSides(eq: EquationState): EquationState {
  return {
    left: cloneSide(eq.right),
    right: cloneSide(eq.left),
    restrictions: [...eq.restrictions],
  }
}

/** Multiply every term on both sides by -1. */
export function negateEquationSides(eq: EquationState): EquationState {
  const neg = frac(-1)
  return {
    left: { terms: eq.left.terms.map((t) => scaleTerm(t, neg)) },
    right: { terms: eq.right.terms.map((t) => scaleTerm(t, neg)) },
    restrictions: [...eq.restrictions],
  }
}

// --- Win check ---

function getIsolatedXSign(side: Side): 1 | -1 | null {
  if (side.terms.length !== 1 || side.terms[0].kind !== 'x') return null
  if (isOneF(side.terms[0].coeff)) return 1
  if (isNegOneF(side.terms[0].coeff)) return -1
  return null
}

function evalConstantTerm(t: Term): Frac | null {
  if (t.kind === 'const') {
    return t.value
  }
  if (t.kind === 'fraction' && t.num.length === 1 && t.den.length === 1) {
    const num = evalConstantTerm(t.num[0])
    const den = evalConstantTerm(t.den[0])
    if (num === null || den === null || isZeroF(den)) return null
    const signedNum = (t.sign ?? 1) === -1 ? negF(num) : num
    return divF(signedNum, den)
  }
  return null
}

function isPureNumber(side: Side): Frac | null {
  if (side.terms.length === 1) {
    return evalConstantTerm(side.terms[0])
  }
  return null
}

export interface SolvedResult {
  value: Frac
  xSide: SideName
  negativeX: boolean
}

export function checkSolvedSide(eq: EquationState): SolvedResult | null {
  const leftSign = getIsolatedXSign(eq.left)
  if (leftSign !== null) {
    const val = isPureNumber(eq.right)
    if (val !== null) {
      return {
        value: leftSign === -1 ? negF(val) : val,
        xSide: 'left',
        negativeX: leftSign === -1,
      }
    }
  }
  const rightSign = getIsolatedXSign(eq.right)
  if (rightSign !== null) {
    const val = isPureNumber(eq.left)
    if (val !== null) {
      return {
        value: rightSign === -1 ? negF(val) : val,
        xSide: 'right',
        negativeX: rightSign === -1,
      }
    }
  }
  return null
}

export function checkSolved(eq: EquationState): Frac | null {
  return checkSolvedSide(eq)?.value ?? null
}

// --- 5 Levels of Increasing Difficulty ---

export const LEVELS: LevelDef[] = [
  {
    id: 1,
    title: 'Level 1',
    answer: frac(7),
    initial: () => ({
      left: { terms: [B(frac(5), [X(1), C(-2)])] },
      right: { terms: [X(2), C(11)] },
      restrictions: [],
    }),
  },
  {
    id: 2,
    title: 'Level 2',
    answer: frac(-3),
    initial: () => ({
      left: { terms: [B(frac(3), [X(2), C(1)])] },
      right: { terms: [B(frac(4), [X(1), C(-2)]), C(5)] },
      restrictions: [],
    }),
  },
  {
    id: 3,
    title: 'Level 3',
    answer: frac(5, 2),
    initial: () => ({
      left: { terms: [B(frac(2), [X(3), C(-4)]), C(5)] },
      right: { terms: [X(4), C(2)] },
      restrictions: [],
    }),
  },
  {
    id: 4,
    title: 'Level 4',
    answer: frac(3),
    initial: () => ({
      left: { terms: [F([X(3), C(5)], [C(2)])] },
      right: { terms: [X(1), C(4)] },
      restrictions: [],
    }),
  },
  {
    id: 5,
    title: 'Level 5',
    answer: frac(13, 2),
    initial: () => ({
      left: { terms: [F([X(4), C(7)], [C(3)])] },
      right: { terms: [B(frac(2), [X(1), C(-1)])] },
      restrictions: [],
    }),
  },
]

// --- LaTeX Parser & Validator for "Write your own equation" ---

type Tok =
  | { type: 'num'; value: Frac }
  | { type: 'x' }
  | { type: 'op'; op: '+' | '-' | '*' | '/' | '^' }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'lbrace' }
  | { type: 'rbrace' }
  | { type: 'frac' }

function decimalToFrac(raw: string): Frac {
  if (!raw.includes('.')) {
    return frac(parseInt(raw, 10), 1)
  }
  const [intPart, decPart] = raw.split('.')
  const denom = Math.pow(10, decPart.length)
  const numer = parseInt((intPart || '0') + decPart, 10)
  return frac(numer, denom)
}

function tokenizeLatex(input: string): { ok: true; tokens: Tok[] } | MoveError {
  const tokens: Tok[] = []
  let i = 0
  while (i < input.length) {
    const ch = input[i]
    if (/\s/.test(ch)) {
      i += 1
      continue
    }
    if (ch === '\\') {
      let j = i + 1
      if (j < input.length && !/[a-zA-Z]/.test(input[j])) {
        // Escaped spacing like \, \: \; \!
        const sym = input[j]
        i += 2
        if (sym === ',' || sym === ':' || sym === ';' || sym === '!' || sym === ' ') {
          continue
        }
        return { ok: false, reason: `Unsupported symbol "\\${sym}".` }
      }
      while (j < input.length && /[a-zA-Z]/.test(input[j])) j += 1
      const cmd = input.slice(i + 1, j)
      i = j
      if (cmd === 'left' || cmd === 'right' || cmd === 'quad' || cmd === 'qquad') {
        continue
      }
      if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac') {
        tokens.push({ type: 'frac' })
        continue
      }
      if (cmd === 'cdot' || cmd === 'times' || cmd === 'ast') {
        tokens.push({ type: 'op', op: '*' })
        continue
      }
      if (cmd === 'div') {
        tokens.push({ type: 'op', op: '/' })
        continue
      }
      if (cmd === 'sqrt' || cmd === 'nthroot') {
        return { ok: false, reason: "Roots aren't supported. Use +, -, ×, ÷, brackets, fractions, and x." }
      }
      return { ok: false, reason: `"\\${cmd}" isn't supported. Use +, -, ×, ÷, brackets, fractions, and x.` }
    }
    if (/[0-9.]/.test(ch)) {
      let j = i
      let dots = 0
      while (j < input.length && /[0-9.]/.test(input[j])) {
        if (input[j] === '.') dots += 1
        j += 1
      }
      const raw = input.slice(i, j)
      if (dots > 1 || raw === '.') {
        return { ok: false, reason: `Invalid number "${raw}".` }
      }
      tokens.push({ type: 'num', value: decimalToFrac(raw) })
      i = j
      continue
    }
    if (/[a-zA-Z]/.test(ch)) {
      if (ch === 'x' || ch === 'X') {
        tokens.push({ type: 'x' })
        i += 1
        continue
      }
      return { ok: false, reason: `Only x is allowed as a variable (found "${ch}").` }
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
      tokens.push({ type: 'op', op: ch })
      i += 1
      continue
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' })
      i += 1
      continue
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' })
      i += 1
      continue
    }
    if (ch === '{') {
      tokens.push({ type: 'lbrace' })
      i += 1
      continue
    }
    if (ch === '}') {
      tokens.push({ type: 'rbrace' })
      i += 1
      continue
    }
    return { ok: false, reason: `Unsupported character "${ch}".` }
  }
  return { ok: true, tokens }
}

function parseSideTokens(tokens: Tok[]): { ok: true; terms: Term[] } | MoveError {
  let pos = 0
  const peek = (): Tok | undefined => tokens[pos]
  const consume = (): Tok | undefined => {
    const t = tokens[pos]
    pos += 1
    return t
  }

  function parseSum(): Term[] {
    const result: Term[] = []
    let sign = 1
    const first = peek()
    if (first?.type === 'op' && (first.op === '+' || first.op === '-')) {
      sign = first.op === '-' ? -1 : 1
      consume()
    }

    const firstProd = parseProduct()
    result.push(sign < 0 ? scaleTerm(firstProd, frac(-1)) : firstProd)

    while (true) {
      const next = peek()
      if (next?.type === 'op' && (next.op === '+' || next.op === '-')) {
        consume()
        const s = next.op === '-' ? -1 : 1
        const prod = parseProduct()
        result.push(s < 0 ? scaleTerm(prod, frac(-1)) : prod)
      } else {
        break
      }
    }
    return result
  }

  function canStartFactor(t: Tok | undefined): boolean {
    if (!t) return false
    return (
      t.type === 'num' ||
      t.type === 'x' ||
      t.type === 'lparen' ||
      t.type === 'frac'
    )
  }

  function multiplyPair(left: Term, right: Term): Term {
    // Allow multiplying linear bracket factors so rational equations like
    // ((x+1)(x+2))/((x+1)(x+3)) = 2 can parse; validateEquationSolution still
    // rejects every equation that does not reduce to linear via cancellation.
    if (termsContainX([left]) && termsContainX([right])) {
      const lp = extractProductFactors([left])
      const rp = extractProductFactors([right])
      if (lp && rp) {
        return buildProductTerm(
          mulF(lp.factor, rp.factor),
          [...lp.factors, ...rp.factors],
        )
      }
      throw new Error('Only linear equations are supported (no x² or x·x).')
    }
    // Constant * Term
    if (left.kind === 'const') {
      return scaleTerm(right, left.value)
    }
    if (right.kind === 'const') {
      return scaleTerm(left, right.value)
    }
    // Fallback (shouldn't happen since one must not contain x)
    return left
  }

  function unwrapOuterProduct(terms: Term[]): Term[] {
    let cur = terms
    while (
      cur.length === 1 &&
      cur[0].kind === 'bracket' &&
      !cur[0].product &&
      isOneF(bracketFactor(cur[0])) &&
      cur[0].inner.length === 1 &&
      isProductBracket(cur[0].inner[0])
    ) {
      cur = cur[0].inner
    }
    return cur
  }

  function dividePair(left: Term, right: Term): Term {
    const numTerms = unwrapOuterProduct([left])
    const denUnwrapped = unwrapOuterProduct([right])
    const denTerms =
      denUnwrapped.length === 1 &&
      denUnwrapped[0].kind === 'bracket' &&
      !denUnwrapped[0].product &&
      isOneF(bracketFactor(denUnwrapped[0]))
        ? denUnwrapped[0].inner
        : denUnwrapped
    const lin = evalLinear(denTerms)
    const denProd = !lin ? extractProductFactors(denTerms) : null
    if (!lin && !denProd) {
      throw new Error('Unsupported division.')
    }
    if (lin && isZeroF(lin.a) && isZeroF(lin.b)) {
      throw new Error('Cannot divide by zero.')
    }
    return F(numTerms, denTerms)
  }

  function parseProduct(): Term {
    let acc = parsePower()
    while (true) {
      const next = peek()
      if (next?.type === 'op' && next.op === '*') {
        consume()
        const rhs = parsePower()
        acc = multiplyPair(acc, rhs)
      } else if (next?.type === 'op' && next.op === '/') {
        consume()
        const rhs = parsePower()
        acc = dividePair(acc, rhs)
      } else if (canStartFactor(next)) {
        // Implicit multiplication (e.g. 2x, 5(x-2), (x-1)3)
        const rhs = parsePower()
        acc = multiplyPair(acc, rhs)
      } else {
        break
      }
    }
    return acc
  }

  function parseExponentValue(): number {
    const next = peek()
    if (!next) throw new Error('Expected exponent after ^.')
    if (next.type === 'lbrace') {
      consume()
      let sign = 1
      const expSignTok = peek()
      if (expSignTok?.type === 'op' && expSignTok.op === '-') {
        sign = -1
        consume()
      }
      const numTok = consume()
      if (!numTok || numTok.type !== 'num' || numTok.value.d !== 1) {
        throw new Error('Only linear equations are supported (no exponents like x²).')
      }
      if (consume()?.type !== 'rbrace') {
        throw new Error('Unclosed exponent.')
      }
      return sign * numTok.value.n
    }
    if (next.type === 'num' && next.value.d === 1) {
      consume()
      return next.value.n
    }
    throw new Error('Only linear equations are supported (no exponents like x²).')
  }

  function parsePower(): Term {
    const base = parsePrimary()
    const powTok = peek()
    if (powTok?.type === 'op' && powTok.op === '^') {
      consume()
      const exp = parseExponentValue()
      if (exp === 1) return base
      if (base.kind === 'const' && !isZeroF(base.value) && exp >= 0 && exp <= 6) {
        let pow = frac(1)
        for (let k = 0; k < exp; k += 1) pow = mulF(pow, base.value)
        return { kind: 'const', id: uid('c'), value: pow }
      }
      throw new Error('Only linear equations are supported (no x² or higher powers).')
    }
    return base
  }

  function parseBracedGroup(): Term[] {
    if (consume()?.type !== 'lbrace') {
      throw new Error('Expected "{" in fraction.')
    }
    if (peek()?.type === 'rbrace') {
      throw new Error('Fraction part cannot be empty.')
    }
    const inner = parseSum()
    if (consume()?.type !== 'rbrace') {
      throw new Error('Unclosed "{" in fraction.')
    }
    return inner
  }

  function parsePrimary(): Term {
    const tok = peek()
    if (!tok) throw new Error('Incomplete expression.')

    if (tok.type === 'num') {
      consume()
      return { kind: 'const', id: uid('c'), value: tok.value }
    }
    if (tok.type === 'x') {
      consume()
      return X(1)
    }
    if (tok.type === 'lparen') {
      consume()
      if (peek()?.type === 'rparen') {
        throw new Error('Brackets cannot be empty.')
      }
      const inner = parseSum()
      if (consume()?.type !== 'rparen') {
        throw new Error('Missing closing ")".')
      }
      // Keep as bracket term so expressions like 5(x - 2) stay as brackets
      return B(frac(1), inner)
    }
    if (tok.type === 'frac') {
      consume()
      const numTerms = unwrapOuterProduct(parseBracedGroup())
      const denTerms = unwrapOuterProduct(parseBracedGroup())
      const denLin = evalLinear(denTerms)
      const denProd = !denLin ? extractProductFactors(denTerms) : null
      if (!denLin && !denProd) {
        throw new Error('Unsupported fraction denominator.')
      }
      if (denLin && isZeroF(denLin.a) && isZeroF(denLin.b)) {
        throw new Error('Cannot divide by zero.')
      }
      return F(numTerms, denTerms)
    }

    throw new Error('Unexpected syntax in expression.')
  }

  try {
    const terms = parseSum()
    if (pos < tokens.length) {
      return { ok: false, reason: 'Check your brackets or operators.' }
    }
    // Unwrap standalone top-level bracket with factor 1 if it has only 1 inner term or no multiplier
    const cleaned = terms.map((t) => {
      if (t.kind === 'bracket' && isOneF(bracketFactor(t)) && t.inner.length === 1) {
        return t.inner[0]
      }
      return t
    })
    return { ok: true, terms: normalizeTerms(cleaned) }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid equation.'
    return { ok: false, reason: msg }
  }
}

/** Parses and validates a MathLive LaTeX equation string into an EquationState. */
export function parseLatexEquation(latex: string): MoveOutcome {
  const trimmed = latex.trim()
  if (!trimmed) {
    return { ok: false, reason: 'Type an equation first, like 5(x - 2) = 2x + 11.' }
  }

  const eqParts = trimmed.split('=')
  if (eqParts.length < 2) {
    return { ok: false, reason: 'Include one = sign.' }
  }
  if (eqParts.length > 2) {
    return { ok: false, reason: 'Use only one = sign.' }
  }

  const [leftRaw, rightRaw] = eqParts
  if (!leftRaw.trim() || !rightRaw.trim()) {
    return { ok: false, reason: 'Put an expression on both sides of =.' }
  }

  const leftToks = tokenizeLatex(leftRaw)
  if (!leftToks.ok) return leftToks
  const rightToks = tokenizeLatex(rightRaw)
  if (!rightToks.ok) return rightToks

  const leftParsed = parseSideTokens(leftToks.tokens)
  if (!leftParsed.ok) return leftParsed
  const rightParsed = parseSideTokens(rightToks.tokens)
  if (!rightParsed.ok) return rightParsed

  const state: EquationState = {
    left: { terms: leftParsed.terms },
    right: { terms: rightParsed.terms },
    restrictions: [],
  }

  const check = validateEquationSolution(state)
  if (!check.ok) {
    return { ok: false, reason: check.reason }
  }
  if (check.restrictions.length > 0) {
    state.restrictions = [...check.restrictions]
  } else if (check.restriction) {
    state.restrictions = [check.restriction]
  }

  return { ok: true, state }
}
