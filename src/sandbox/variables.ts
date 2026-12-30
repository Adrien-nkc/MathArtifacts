export interface VarDefinition {
  /** Canonical comparison key (e.g. `f`, `g'`, `f_{1}`). */
  key: string
  /** Display LaTeX name (e.g. `f`, `g'`, `f_{1}`). */
  name: string
  /** LaTeX body of the definition (e.g. `x^2`, `x+1`). */
  body: string
}

const RESERVED_NAMES = new Set([
  'x',
  'let',
  'sin',
  'cos',
  'tan',
  'cot',
  'sec',
  'csc',
  'arcsin',
  'arccos',
  'arctan',
  'sinh',
  'cosh',
  'tanh',
  'log',
  'ln',
  'exp',
  'sqrt',
  'int',
  'lim',
  'sum',
  'prod',
  'min',
  'max',
  'abs',
  'mod',
  'dx',
  'dy',
  'dt',
  'pi',
])

const SPACING_COMMANDS = new Set(['\\,', '\\:', '\\;', '\\!', '\\ ', '\\quad', '\\qquad'])

/** Strips leading/trailing whitespace and LaTeX spacing commands. */
function trimLatexSpaces(s: string): string {
  let out = s.trim()
  while (true) {
    const before = out
    out = out.trim()
    for (const cmd of ['\\quad', '\\qquad', '\\,', '\\:', '\\;', '\\!', '\\ ']) {
      if (out.startsWith(cmd)) out = out.slice(cmd.length)
      if (out.endsWith(cmd)) out = out.slice(0, -cmd.length)
    }
    if (out === before) break
  }
  return out.trim()
}

/** Reads a balanced `{...}` group starting at `start` (pointing at `{`). */
function readBraced(s: string, start: number): number {
  let depth = 0
  let i = start
  while (i < s.length) {
    if (s[i] === '\\' && i + 1 < s.length) {
      i += 2
      continue
    }
    if (s[i] === '{') depth += 1
    else if (s[i] === '}') {
      depth -= 1
      if (depth === 0) return i + 1
    }
    i += 1
  }
  return s.length
}

/** Canonicalizes prime notation (`^{\prime}`, `\prime`) and subscript braces (`f_1` vs `f_{1}`). */
export function normalizeVarName(raw: string): string {
  let s = trimLatexSpaces(raw)
  // Convert MathLive prime variants into plain apostrophes.
  s = s
    .replace(/\^\{\s*((?:\\prime\s*)+)\}/g, (_, primes: string) =>
      "'".repeat((primes.match(/\\prime/g) ?? []).length),
    )
    .replace(/\^\\prime/g, "'")
    .replace(/\\prime/g, "'")
    .replace(/’/g, "'")
    .replace(/\s+/g, '')

  // Normalize single-token subscripts: `f_1` -> `f_{1}`
  s = s.replace(/_([a-zA-Z0-9])/g, '_{$1}')
  return s
}

/**
 * Checks if `name` is a single letter (optionally with a subscript and/or
 * primes), and not a reserved word like `x`, `sin`, `cos`, or `int`.
 */
function isValidVarName(canonical: string): boolean {
  if (!canonical) return false
  if (RESERVED_NAMES.has(canonical.toLowerCase())) return false
  // Base letter, optional _{alphanum+}, optional trailing primes
  return /^[a-zA-Z](?:_\{[a-zA-Z0-9]+\})?'*$/.test(canonical)
}

/**
 * Strips a leading `let` keyword (plain `let` with or without space, or upright
 * `\mathrm{let}`, `\text{let }`, `\textrm{let}`, `\operatorname{let}`) ONLY
 * when it appears at the start of the input.
 */
function stripLeadingLet(latex: string): string | null {
  const s = latex.trimStart()
  // Upright \mathrm{let}\, / \text{let } / \textrm{let} / \operatorname{let}
  const cmdMatch = s.match(
    /^\\(?:text|textrm|mathrm|operatorname)\{\s*let(?:\s+([^}]*))?\s*\}(.*)$/s,
  )
  if (cmdMatch) {
    const insideRest = cmdMatch[1] ?? ''
    const after = cmdMatch[2] ?? ''
    return trimLatexSpaces(`${insideRest}${after}`)
  }
  // Bare `let` at the start (with optional spaces/LaTeX spacing commands, or no space like `letf=x^2`)
  const bareMatch = s.match(/^let(?:\s+|\\(?:,|;|:|!|quad|qquad| ))*(.*)$/s)
  if (bareMatch && bareMatch[1].length > 0) {
    return bareMatch[1].trimStart()
  }
  return null
}

/** Reads a variable name starting at index 0 of `s`. Returns raw matched length & canonical name. */
function readVarNameAt(s: string, start: number): { end: number; raw: string; key: string } | null {
  const ch = s[start]
  if (!ch || !/[a-zA-Z]/.test(ch)) return null

  let i = start + 1
  // Optional subscript: `_1`, `_{1}`, `_{ab}`
  if (s[i] === '_') {
    i += 1
    while (i < s.length && /\s/.test(s[i])) i += 1
    if (s[i] === '{') {
      const end = readBraced(s, i)
      i = end
    } else if (i < s.length && /[a-zA-Z0-9]/.test(s[i])) {
      i += 1
    } else {
      return null
    }
  }

  // Optional primes: `'`, `''`, `’`, `^{\prime}`, `^{\prime\prime}`, `^\prime`
  while (i < s.length) {
    if (s[i] === "'" || s[i] === '’') {
      i += 1
      continue
    }
    if (s.startsWith('^\\prime', i)) {
      i += '^\\prime'.length
      continue
    }
    if (s.startsWith('^{', i)) {
      const end = readBraced(s, i + 1)
      const inner = s.slice(i + 2, end - 1).trim()
      if (inner && /^(?:\\prime\s*)+$/.test(inner)) {
        i = end
        continue
      }
      break
    }
    break
  }

  const raw = s.slice(start, i)
  const key = normalizeVarName(raw)
  return { end: i, raw, key }
}

/**
 * Parses a Sandbox definition like `let f = x^2`, `let g' = 2x+1`, or
 * `let f_1 = x-3`. Returns `null` for normal equations or reserved names.
 */
export function parseDefinition(latex: string): VarDefinition | null {
  const afterLet = stripLeadingLet(latex)
  if (afterLet === null) return null

  const nameMatch = readVarNameAt(afterLet, 0)
  if (!nameMatch) return null
  if (!isValidVarName(nameMatch.key)) return null

  const rest = trimLatexSpaces(afterLet.slice(nameMatch.end))
  if (!rest.startsWith('=')) return null

  const body = rest.slice(1).trim()
  if (!body) return null

  // Reject if name is actually part of a multi-letter word before `=` (e.g. `let foo = 1`).
  // Since `readVarNameAt` only consumes one letter + optional subscript/primes,
  // checking `rest.startsWith('=')` already enforces this!
  return {
    key: nameMatch.key,
    name: nameMatch.key,
    body,
  }
}

/**
 * Returns true if `body` contains a top-level `+` or `-` (outside `{}`, `()`,
 * and `\left...\right`), meaning it needs brackets when substituted into a
 * product/power context like `2f` -> `2(x+1)`.
 */
export function needsParensForSubstitution(body: string): boolean {
  const s = body.trim()
  let parenDepth = 0
  let braceDepth = 0
  let bracketDepth = 0
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i]
    if (ch === '\\' && i + 1 < s.length) {
      if (s.startsWith('\\left', i) && !/[a-zA-Z]/.test(s[i + 5] ?? '')) {
        parenDepth += 1
        i += 4
        continue
      }
      if (s.startsWith('\\right', i) && !/[a-zA-Z]/.test(s[i + 6] ?? '')) {
        parenDepth = Math.max(0, parenDepth - 1)
        i += 5
        continue
      }
      i += 1
      continue
    }
    if (ch === '(') parenDepth += 1
    else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1)
    else if (ch === '{') braceDepth += 1
    else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1)
    else if (ch === '[') bracketDepth += 1
    else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1)
    else if (parenDepth === 0 && braceDepth === 0 && bracketDepth === 0) {
      if (ch === '+' || ch === '-') {
        return true
      }
    }
  }
  return false
}

function isPrevFactorOrOperator(s: string, idx: number): 'tight' | 'none' {
  let j = idx - 1
  while (j >= 0 && /\s/.test(s[j])) j -= 1
  if (j < 0) return 'none'
  const ch = s[j]
  if (ch === '=' || ch === '+' || ch === ',' || ch === '(' || ch === '[' || ch === '{') {
    return 'none'
  }
  return 'tight'
}

function isNextTightContext(s: string, idx: number): boolean {
  let j = idx
  while (j < s.length && /\s/.test(s[j])) j += 1
  if (j >= s.length) return false
  const ch = s[j]
  return ch === '^' || ch === '(' || ch === '[' || /[0-9a-zA-Z\\]/.test(ch)
}

function isInsideWord(s: string, start: number, end: number): boolean {
  const prev = s[start - 1]
  // Preceded by another ASCII letter (not part of a backslash command — commands are skipped separately)
  if (prev && /[a-zA-Z]/.test(prev)) {
    return true
  }
  // Immediately followed by another ASCII letter with no separator: only treat as
  // part of a word if the letter run forms a known word OR looks like a plain word.
  // For example, `foo` or `fast` should NOT match `f`, whereas `fx` (f times x) or `2f` is fine
  // wait: user explicitly asked: "Don't treat sin, cos, int, x or letters inside other words as names."
  const next = s[end]
  if (next && /[a-zA-Z]/.test(next)) {
    // Check if the full letter run is a multi-letter identifier word (e.g. `foo`, `sin`, `cos`, `int`, `alpha`, `from`)
    let r = start
    while (r < s.length && /[a-zA-Z]/.test(s[r])) r += 1
    const word = s.slice(start, r)
    if (word.length >= 2) {
      return true
    }
  }
  return false
}

function formatBodyForContext(body: string, s: string, start: number, end: number): string {
  const clean = body.trim()
  if (!needsParensForSubstitution(clean)) return clean
  const prev = isPrevFactorOrOperator(s, start)
  const nextTight = isNextTightContext(s, end)
  // Always wrap sums/differences when adjacent to another factor, minus sign, or power.
  if (prev === 'tight' || nextTight) {
    return `(${clean})`
  }
  return clean
}

/**
 * Replaces every standalone occurrence of any definition in `defs` with its
 * body, skipping LaTeX commands (`\sin`, `\cos`, `\int`, `\text{...}`), `x`,
 * and letters inside multi-letter words. Longest canonical names match first
 * so `f'` and `f_{1}` match before `f`.
 */
export function substituteVariables(latex: string, defs: VarDefinition[]): string {
  if (defs.length === 0 || !latex) return latex

  const byKey = new Map<string, VarDefinition>()
  for (const d of defs) {
    if (!RESERVED_NAMES.has(d.key.toLowerCase())) {
      byKey.set(d.key, d)
    }
  }
  if (byKey.size === 0) return latex

  let out = ''
  let i = 0
  while (i < latex.length) {
    const ch = latex[i]

    // Skip LaTeX commands and `\text{...}` verbatim.
    if (ch === '\\') {
      let j = i + 1
      if (j < latex.length && /[a-zA-Z]/.test(latex[j])) {
        while (j < latex.length && /[a-zA-Z]/.test(latex[j])) j += 1
      } else if (j < latex.length) {
        j += 1
      }
      const cmd = latex.slice(i, j)
      if (SPACING_COMMANDS.has(cmd)) {
        out += cmd
        i = j
        continue
      }
      if (cmd === '\\text' || cmd === '\\textrm' || cmd === '\\texttt' || cmd === '\\mathrm') {
        out += cmd
        i = j
        while (i < latex.length && /\s/.test(latex[i])) {
          out += latex[i]
          i += 1
        }
        if (latex[i] === '{') {
          const end = readBraced(latex, i)
          out += latex.slice(i, end)
          i = end
        }
        continue
      }
      out += cmd
      i = j
      continue
    }

    // Attempt to read a variable name token starting here.
    if (/[a-zA-Z]/.test(ch)) {
      const m = readVarNameAt(latex, i)
      if (m) {
        const hasSubOrPrime = m.key.length > 1
        const wordBlocked = !hasSubOrPrime && isInsideWord(latex, i, m.end)
        if (!wordBlocked) {
          const def = byKey.get(m.key)
          if (def) {
            out += formatBodyForContext(def.body, latex, i, m.end)
            i = m.end
            continue
          }
        }
      }
      // If it wasn't a matched definition, emit the whole contiguous letter run
      // so we don't accidentally match an interior letter like `f` in `foo`.
      let r = i + 1
      while (r < latex.length && /[a-zA-Z]/.test(latex[r])) r += 1
      out += latex.slice(i, r)
      i = r
      continue
    }

    out += ch
    i += 1
  }

  return out
}

/** Replaces every occurrence of a single definition's name inside `latex`. */
export function substituteOneVariable(latex: string, def: VarDefinition): string {
  return substituteVariables(latex, [def])
}

/** Returns true if `latex` contains at least one replaceable occurrence of `def`. */
export function containsVariable(latex: string, def: VarDefinition): boolean {
  return substituteOneVariable(latex, def) !== latex
}
