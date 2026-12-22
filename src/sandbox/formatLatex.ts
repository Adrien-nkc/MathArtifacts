interface Token {
  kind: 'atom' | 'space' | 'slash' | 'mulop' | 'other'
  text: string
  /** Inner content when `kind === 'atom'` and the whole atom is wrapped in `(...)` or `\left(...\right)`. */
  unwrappedParen?: string
}

const MUL_COMMANDS = new Set(['\\cdot', '\\times', '\\ast'])

/** Reads a balanced `{...}` group starting at `start` (which points at `{`). */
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

/** Reads a balanced `(...)` or `[...]` group starting at `start`. */
function readDelimited(s: string, start: number, open: string, close: string): number {
  let depth = 0
  let i = start
  while (i < s.length) {
    if (s[i] === '\\' && i + 1 < s.length) {
      i += 2
      continue
    }
    if (s[i] === open) depth += 1
    else if (s[i] === close) {
      depth -= 1
      if (depth === 0) return i + 1
    }
    i += 1
  }
  return s.length
}

/** Reads a `\left...\right` group starting at `\left`, returning end index and whether it used `(`/`)`. */
function readLeftRight(
  s: string,
  start: number,
): { end: number; isParen: boolean; inner: string } | null {
  let i = start + '\\left'.length
  while (i < s.length && /\s/.test(s[i])) i += 1
  const openChar = s[i]
  if (!openChar) return null
  const openLen = openChar === '\\' && i + 1 < s.length ? 2 : 1
  const openDelim = s.slice(i, i + openLen)
  i += openLen
  const innerStart = i
  let depth = 1
  while (i < s.length) {
    if (s.startsWith('\\left', i) && !/[a-zA-Z]/.test(s[i + 5] ?? '')) {
      depth += 1
      i += 5
      continue
    }
    if (s.startsWith('\\right', i) && !/[a-zA-Z]/.test(s[i + 6] ?? '')) {
      depth -= 1
      if (depth === 0) {
        const inner = s.slice(innerStart, i)
        let j = i + 6
        while (j < s.length && /\s/.test(s[j])) j += 1
        const closeLen = s[j] === '\\' && j + 1 < s.length ? 2 : 1
        const closeDelim = s.slice(j, j + closeLen)
        return {
          end: Math.min(s.length, j + closeLen),
          isParen: openDelim === '(' && closeDelim === ')',
          inner,
        }
      }
      i += 6
      continue
    }
    if (s[i] === '\\' && i + 1 < s.length) {
      i += 2
      continue
    }
    i += 1
  }
  return null
}

/** Reads trailing `^...` and `_...` scripts attached to an atom. */
function readScripts(s: string, start: number): { end: number; text: string } {
  let i = start
  let out = ''
  while (i < s.length && (s[i] === '^' || s[i] === '_')) {
    const op = s[i]
    i += 1
    while (i < s.length && /\s/.test(s[i])) i += 1
    if (s[i] === '{') {
      const end = readBraced(s, i)
      const inner = s.slice(i + 1, end - 1)
      out += `${op}{${convertSlashesToFractions(inner)}}`
      i = end
    } else if (s[i] === '\\') {
      let j = i + 1
      if (j < s.length && /[a-zA-Z]/.test(s[j])) {
        while (j < s.length && /[a-zA-Z]/.test(s[j])) j += 1
      } else if (j < s.length) {
        j += 1
      }
      out += `${op}${s.slice(i, j)}`
      i = j
    } else if (i < s.length) {
      out += `${op}${s[i]}`
      i += 1
    } else {
      out += op
    }
  }
  return { end: i, text: out }
}

/** Strips a single outer matching paren pair if it wraps the entire string. */
function stripOuterParens(text: string): string {
  const trimmed = text.trim()
  if (trimmed.startsWith('(') && readDelimited(trimmed, 0, '(', ')') === trimmed.length) {
    return trimmed.slice(1, -1).trim()
  }
  if (trimmed.startsWith('\\left')) {
    const lr = readLeftRight(trimmed, 0)
    if (lr && lr.isParen && lr.end === trimmed.length) {
      return lr.inner.trim()
    }
  }
  return trimmed
}

function tokenize(s: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  while (i < s.length) {
    const ch = s[i]

    if (/\s/.test(ch)) {
      let j = i
      while (j < s.length && /\s/.test(s[j])) j += 1
      tokens.push({ kind: 'space', text: s.slice(i, j) })
      i = j
      continue
    }

    if (ch === '/') {
      tokens.push({ kind: 'slash', text: '/' })
      i += 1
      continue
    }

    if (ch === '(') {
      const end = readDelimited(s, i, '(', ')')
      const closed = end <= s.length && s[end - 1] === ')'
      if (closed) {
        const inner = convertSlashesToFractions(s.slice(i + 1, end - 1))
        const scripts = readScripts(s, end)
        tokens.push({
          kind: 'atom',
          text: `(${inner})${scripts.text}`,
          unwrappedParen: scripts.text ? undefined : inner,
        })
        i = scripts.end
      } else {
        tokens.push({ kind: 'other', text: ch })
        i += 1
      }
      continue
    }

    if (ch === '[') {
      const end = readDelimited(s, i, '[', ']')
      const closed = end <= s.length && s[end - 1] === ']'
      if (closed) {
        const inner = convertSlashesToFractions(s.slice(i + 1, end - 1))
        const scripts = readScripts(s, end)
        tokens.push({ kind: 'atom', text: `[${inner}]${scripts.text}` })
        i = scripts.end
      } else {
        tokens.push({ kind: 'other', text: ch })
        i += 1
      }
      continue
    }

    if (ch === '{') {
      const end = readBraced(s, i)
      const closed = end <= s.length && s[end - 1] === '}'
      if (closed) {
        const inner = convertSlashesToFractions(s.slice(i + 1, end - 1))
        const scripts = readScripts(s, end)
        tokens.push({ kind: 'atom', text: `{${inner}}${scripts.text}` })
        i = scripts.end
      } else {
        tokens.push({ kind: 'other', text: ch })
        i += 1
      }
      continue
    }

    if (ch === '\\') {
      if (s.startsWith('\\left', i) && !/[a-zA-Z]/.test(s[i + 5] ?? '')) {
        const lr = readLeftRight(s, i)
        if (lr) {
          const openPart = s.slice(i, s.indexOf(lr.inner, i + 5))
          const closePart = s.slice(
            s.indexOf(lr.inner, i + 5) + lr.inner.length,
            lr.end,
          )
          const inner = convertSlashesToFractions(lr.inner)
          const scripts = readScripts(s, lr.end)
          tokens.push({
            kind: 'atom',
            text: `${openPart}${inner}${closePart}${scripts.text}`,
            unwrappedParen: lr.isParen && !scripts.text ? inner : undefined,
          })
          i = scripts.end
          continue
        }
      }

      let j = i + 1
      if (j < s.length && /[a-zA-Z]/.test(s[j])) {
        while (j < s.length && /[a-zA-Z]/.test(s[j])) j += 1
      } else if (j < s.length) {
        j += 1
      }
      const cmd = s.slice(i, j)
      i = j

      if (cmd === '\\/') {
        tokens.push({ kind: 'other', text: cmd })
        continue
      }

      if (MUL_COMMANDS.has(cmd)) {
        tokens.push({ kind: 'mulop', text: cmd })
        continue
      }

      // Preserve \text{...} and \textrm{...} verbatim without converting slashes inside.
      if (cmd === '\\text' || cmd === '\\textrm' || cmd === '\\texttt') {
        while (i < s.length && /\s/.test(s[i])) i += 1
        if (s[i] === '{') {
          const end = readBraced(s, i)
          tokens.push({ kind: 'atom', text: `${cmd}${s.slice(i, end)}` })
          i = end
        } else {
          tokens.push({ kind: 'other', text: cmd })
        }
        continue
      }

      // Keep \frac{...}{...} (and \dfrac/\tfrac) intact as a single atom.
      if (cmd === '\\frac' || cmd === '\\dfrac' || cmd === '\\tfrac') {
        let out = cmd
        for (let k = 0; k < 2; k += 1) {
          while (i < s.length && /\s/.test(s[i])) i += 1
          if (s[i] === '{') {
            const end = readBraced(s, i)
            out += `{${convertSlashesToFractions(s.slice(i + 1, end - 1))}}`
            i = end
          }
        }
        const scripts = readScripts(s, i)
        tokens.push({ kind: 'atom', text: out + scripts.text })
        i = scripts.end
        continue
      }

      // Keep \sqrt[n]{...} intact as a single atom.
      if (cmd === '\\sqrt') {
        let out = cmd
        while (i < s.length && /\s/.test(s[i])) i += 1
        if (s[i] === '[') {
          const end = readDelimited(s, i, '[', ']')
          out += `[${convertSlashesToFractions(s.slice(i + 1, end - 1))}]`
          i = end
          while (i < s.length && /\s/.test(s[i])) i += 1
        }
        if (s[i] === '{') {
          const end = readBraced(s, i)
          out += `{${convertSlashesToFractions(s.slice(i + 1, end - 1))}}`
          i = end
        }
        const scripts = readScripts(s, i)
        tokens.push({ kind: 'atom', text: out + scripts.text })
        i = scripts.end
        continue
      }

      if (cmd === '\\div' || cmd === '\\pm' || cmd === '\\mp' || cmd === '\\neq' || cmd === '\\le' || cmd === '\\ge' || cmd === '\\approx' || cmd === '\\equiv') {
        tokens.push({ kind: 'other', text: cmd })
        continue
      }

      const scripts = readScripts(s, i)
      tokens.push({ kind: 'atom', text: cmd + scripts.text })
      i = scripts.end
      continue
    }

    if (/[0-9.]/.test(ch)) {
      let j = i
      while (j < s.length && /[0-9.]/.test(s[j])) j += 1
      const scripts = readScripts(s, j)
      tokens.push({ kind: 'atom', text: s.slice(i, j) + scripts.text })
      i = scripts.end
      continue
    }

    if (/[a-zA-Z]/.test(ch)) {
      const scripts = readScripts(s, i + 1)
      tokens.push({ kind: 'atom', text: ch + scripts.text })
      i = scripts.end
      continue
    }

    tokens.push({ kind: 'other', text: ch })
    i += 1
  }
  return tokens
}

function isUrlLikeDoubleSlash(tokens: Token[], idx: number): boolean {
  const prev = tokens[idx - 1]
  const next = tokens[idx + 1]
  return prev?.kind === 'slash' || next?.kind === 'slash'
}

/**
 * Converts division slashes `/` between math terms into `\frac{...}{...}` for
 * card rendering while leaving escaped slashes, `//`, `\text{...}`, and
 * incomplete divisions untouched. Respects brackets and product numerators
 * such as `(x+1)(x+2)/(x+1)` and `((x+1)(x+2))/(x+1)`.
 */
export function convertSlashesToFractions(latex: string): string {
  if (!latex.includes('/')) return latex
  const tokens = tokenize(latex)
  const out: Token[] = []

  let i = 0
  while (i < tokens.length) {
    const tok = tokens[i]
    if (tok.kind !== 'slash' || isUrlLikeDoubleSlash(tokens, i)) {
      out.push(tok)
      i += 1
      continue
    }

    // Look back over trailing whitespace to collect the numerator product run.
    let leftEnd = out.length
    while (leftEnd > 0 && out[leftEnd - 1].kind === 'space') leftEnd -= 1

    let leftStart = leftEnd
    while (leftStart > 0) {
      const cur = out[leftStart - 1]
      if (cur.kind === 'atom' || cur.kind === 'mulop') {
        leftStart -= 1
      } else if (cur.kind === 'space' && leftStart - 2 >= 0) {
        const before = out[leftStart - 2]
        if (before.kind === 'atom' || before.kind === 'mulop') {
          leftStart -= 1
        } else {
          break
        }
      } else {
        break
      }
    }

    // Skip leading spaces/mulops in numerator run.
    while (leftStart < leftEnd && (out[leftStart].kind === 'space' || out[leftStart].kind === 'mulop')) {
      leftStart += 1
    }

    // Look ahead past optional whitespace for the denominator atom.
    let rightStart = i + 1
    while (rightStart < tokens.length && tokens[rightStart].kind === 'space') {
      rightStart += 1
    }
    const rightTok = tokens[rightStart]

    const hasNumerator = leftStart < leftEnd && out.slice(leftStart, leftEnd).some((t) => t.kind === 'atom')
    if (!hasNumerator || !rightTok || rightTok.kind !== 'atom') {
      out.push(tok)
      i += 1
      continue
    }

    // Ignore URL-like schemes such as `http:` immediately before `/` or `//`.
    if (leftStart > 0 && out[leftStart - 1].text === ':') {
      out.push(tok)
      i += 1
      continue
    }

    const numTokens = out.slice(leftStart, leftEnd)
    const numRaw = numTokens.map((t) => t.text).join('').trim()
    const numText =
      numTokens.length === 1 && numTokens[0].unwrappedParen !== undefined
        ? numTokens[0].unwrappedParen
        : stripOuterParens(numRaw)

    const denText =
      rightTok.unwrappedParen !== undefined
        ? rightTok.unwrappedParen
        : stripOuterParens(rightTok.text)

    out.splice(leftStart, out.length - leftStart, {
      kind: 'atom',
      text: `\\frac{${numText}}{${denText}}`,
    })
    i = rightStart + 1
  }

  return out.map((t) => t.text).join('')
}
