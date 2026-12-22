export interface CardRect {
  id: string
  /** World-space center X. */
  cx: number
  /** World-space center Y. */
  cy: number
  /** World-space width (unscaled). */
  width: number
  /** World-space height (unscaled). */
  height: number
}

export interface SnapGuide {
  axis: 'x' | 'y'
  /** World-space line coordinate (`x` for vertical, `y` for horizontal). */
  pos: number
  /** World-space start along the perpendicular axis. */
  start: number
  /** World-space end along the perpendicular axis. */
  end: number
  kind: 'align' | 'spacing'
}

export interface SpacingIndicator {
  axis: 'x' | 'y'
  /** World-space gap start along `axis`. */
  start: number
  /** World-space gap end along `axis`. */
  end: number
  /** World-space coordinate along the perpendicular axis. */
  cross: number
}

export interface SnapResult {
  cx: number
  cy: number
  snappedX: boolean
  snappedY: boolean
  guides: SnapGuide[]
  spacings: SpacingIndicator[]
}

export const DEFAULT_SNAP_THRESHOLD_PX = 6

const EPS = 0.01

interface AxisCandidate {
  delta: number
  absDelta: number
  kind: 'align' | 'spacing'
  linePos: number
  spacings: SpacingIndicator[]
}

function getBounds(r: CardRect) {
  const hw = r.width / 2
  const hh = r.height / 2
  return {
    left: r.cx - hw,
    right: r.cx + hw,
    top: r.cy - hh,
    bottom: r.cy + hh,
    cx: r.cx,
    cy: r.cy,
  }
}

function rangesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd
}

function findSpacingCandidates(
  axis: 'x' | 'y',
  moving: CardRect,
  others: CardRect[],
  thresholdWorld: number,
): AxisCandidate[] {
  const candidates: AxisCandidate[] = []
  const mSize = axis === 'x' ? moving.width : moving.height
  const mCross = axis === 'x' ? moving.cy : moving.cx
  const mCrossStart = axis === 'x' ? moving.cy - moving.height / 2 : moving.cx - moving.width / 2
  const mCrossEnd = axis === 'x' ? moving.cy + moving.height / 2 : moving.cx + moving.width / 2
  const mStart = (axis === 'x' ? moving.cx : moving.cy) - mSize / 2
  const mEnd = mStart + mSize

  const row = others
    .filter((o) => {
      const oCrossStart = axis === 'x' ? o.cy - o.height / 2 : o.cx - o.width / 2
      const oCrossEnd = axis === 'x' ? o.cy + o.height / 2 : o.cx + o.width / 2
      return rangesOverlap(mCrossStart, mCrossEnd, oCrossStart, oCrossEnd)
    })
    .map((o) => {
      const size = axis === 'x' ? o.width : o.height
      const center = axis === 'x' ? o.cx : o.cy
      return {
        rect: o,
        start: center - size / 2,
        end: center + size / 2,
        center,
        cross: axis === 'x' ? o.cy : o.cx,
      }
    })
    .sort((a, b) => a.start - b.start)

  for (let i = 0; i < row.length - 1; i += 1) {
    const a = row[i]
    const b = row[i + 1]
    const gap = b.start - a.end
    if (gap <= 1) continue

    const cross = (a.cross + b.cross + mCross) / 3

    // Place moving card immediately after `b` with the same gap
    const afterStart = b.end + gap
    const afterDelta = afterStart - mStart
    if (Math.abs(afterDelta) <= thresholdWorld) {
      candidates.push({
        delta: afterDelta,
        absDelta: Math.abs(afterDelta),
        kind: 'spacing',
        linePos: afterStart,
        spacings: [
          { axis, start: a.end, end: b.start, cross },
          { axis, start: b.end, end: afterStart, cross },
        ],
      })
    }

    // Place moving card immediately before `a` with the same gap
    const beforeEnd = a.start - gap
    const beforeDelta = beforeEnd - mEnd
    if (Math.abs(beforeDelta) <= thresholdWorld) {
      candidates.push({
        delta: beforeDelta,
        absDelta: Math.abs(beforeDelta),
        kind: 'spacing',
        linePos: beforeEnd,
        spacings: [
          { axis, start: beforeEnd, end: a.start, cross },
          { axis, start: a.end, end: b.start, cross },
        ],
      })
    }

    // Center moving card evenly between `a` and `b`
    if (gap > mSize + 2) {
      const targetCenter = (a.end + b.start) / 2
      const centerDelta = targetCenter - (mStart + mSize / 2)
      if (Math.abs(centerDelta) <= thresholdWorld) {
        const snappedStart = targetCenter - mSize / 2
        const snappedEnd = targetCenter + mSize / 2
        candidates.push({
          delta: centerDelta,
          absDelta: Math.abs(centerDelta),
          kind: 'spacing',
          linePos: targetCenter,
          spacings: [
            { axis, start: a.end, end: snappedStart, cross },
            { axis, start: snappedEnd, end: b.start, cross },
          ],
        })
      }
    }
  }

  return candidates
}

function solveAxis(
  axis: 'x' | 'y',
  moving: CardRect,
  others: CardRect[],
  thresholdWorld: number,
): { delta: number; best: AxisCandidate | null } {
  const mSize = axis === 'x' ? moving.width : moving.height
  const mCenter = axis === 'x' ? moving.cx : moving.cy
  const mAnchors = [mCenter - mSize / 2, mCenter, mCenter + mSize / 2]

  let best: AxisCandidate | null = null

  for (const o of others) {
    const oSize = axis === 'x' ? o.width : o.height
    const oCenter = axis === 'x' ? o.cx : o.cy
    const oAnchors = [oCenter - oSize / 2, oCenter, oCenter + oSize / 2]

    for (const mA of mAnchors) {
      for (const oA of oAnchors) {
        const delta = oA - mA
        const absDelta = Math.abs(delta)
        if (absDelta <= thresholdWorld && (!best || absDelta < best.absDelta)) {
          best = {
            delta,
            absDelta,
            kind: 'align',
            linePos: oA,
            spacings: [],
          }
        }
      }
    }
  }

  const spacingCandidates = findSpacingCandidates(axis, moving, others, thresholdWorld)
  for (const cand of spacingCandidates) {
    if (!best || cand.absDelta < best.absDelta) {
      best = cand
    }
  }

  return { delta: best ? best.delta : 0, best }
}

/**
 * Pure Figma-style card snapping: aligns edges and centres (plus equal spacing
 * between adjacent cards) within `thresholdPx` screen pixels scaled by `zoom`.
 */
export function computeSnap(
  moving: CardRect,
  others: CardRect[],
  zoom: number,
  thresholdPx = DEFAULT_SNAP_THRESHOLD_PX,
): SnapResult {
  const safeZoom = zoom > 0 && Number.isFinite(zoom) ? zoom : 1
  const thresholdWorld = thresholdPx / safeZoom

  const filtered = others.filter((o) => o.id !== moving.id)
  if (filtered.length === 0 || thresholdWorld <= 0) {
    return {
      cx: moving.cx,
      cy: moving.cy,
      snappedX: false,
      snappedY: false,
      guides: [],
      spacings: [],
    }
  }

  const xRes = solveAxis('x', moving, filtered, thresholdWorld)
  const yRes = solveAxis('y', moving, filtered, thresholdWorld)

  const nextMoving: CardRect = {
    ...moving,
    cx: moving.cx + xRes.delta,
    cy: moving.cy + yRes.delta,
  }
  const mBounds = getBounds(nextMoving)

  const guides: SnapGuide[] = []
  const spacings: SpacingIndicator[] = []

  if (xRes.best?.kind === 'align') {
    const pos = xRes.best.linePos
    let minY = mBounds.top
    let maxY = mBounds.bottom
    for (const o of filtered) {
      const ob = getBounds(o)
      if (
        Math.abs(ob.left - pos) <= EPS ||
        Math.abs(ob.cx - pos) <= EPS ||
        Math.abs(ob.right - pos) <= EPS
      ) {
        minY = Math.min(minY, ob.top)
        maxY = Math.max(maxY, ob.bottom)
      }
    }
    guides.push({ axis: 'x', pos, start: minY - 12, end: maxY + 12, kind: 'align' })
  } else if (xRes.best?.kind === 'spacing') {
    spacings.push(...xRes.best.spacings)
  }

  if (yRes.best?.kind === 'align') {
    const pos = yRes.best.linePos
    let minX = mBounds.left
    let maxX = mBounds.right
    for (const o of filtered) {
      const ob = getBounds(o)
      if (
        Math.abs(ob.top - pos) <= EPS ||
        Math.abs(ob.cy - pos) <= EPS ||
        Math.abs(ob.bottom - pos) <= EPS
      ) {
        minX = Math.min(minX, ob.left)
        maxX = Math.max(maxX, ob.right)
      }
    }
    guides.push({ axis: 'y', pos, start: minX - 12, end: maxX + 12, kind: 'align' })
  } else if (yRes.best?.kind === 'spacing') {
    spacings.push(...yRes.best.spacings)
  }

  return {
    cx: nextMoving.cx,
    cy: nextMoving.cy,
    snappedX: xRes.best !== null,
    snappedY: yRes.best !== null,
    guides,
    spacings,
  }
}
