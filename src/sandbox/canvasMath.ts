export interface Point {
  x: number
  y: number
}

/**
 * Camera transform mapping world coordinates `(wx, wy)` to viewport-local
 * screen coordinates `(sx, sy)`:
 *   sx = wx * zoom + x
 *   sy = wy * zoom + y
 */
export interface Camera {
  x: number
  y: number
  zoom: number
}

export const MIN_ZOOM = 0.2
export const MAX_ZOOM = 4
export const DOT_GRID_STEP = 28

export const INITIAL_CAMERA: Camera = { x: 0, y: 0, zoom: 1 }

export function clampZoom(
  zoom: number,
  min = MIN_ZOOM,
  max = MAX_ZOOM,
): number {
  if (!Number.isFinite(zoom)) return 1
  return Math.min(max, Math.max(min, zoom))
}

export function screenToWorld(screen: Point, camera: Camera): Point {
  return {
    x: (screen.x - camera.x) / camera.zoom,
    y: (screen.y - camera.y) / camera.zoom,
  }
}

export function worldToScreen(world: Point, camera: Camera): Point {
  return {
    x: world.x * camera.zoom + camera.x,
    y: world.y * camera.zoom + camera.y,
  }
}

export function panCamera(camera: Camera, dx: number, dy: number): Camera {
  return {
    x: camera.x + dx,
    y: camera.y + dy,
    zoom: camera.zoom,
  }
}

/**
 * Zooms the camera to `nextZoom` while keeping the world point currently under
 * `anchor` (in viewport-local screen pixels) pinned to that same screen pixel.
 */
export function zoomAtPoint(
  camera: Camera,
  anchor: Point,
  nextZoom: number,
  min = MIN_ZOOM,
  max = MAX_ZOOM,
): Camera {
  const clamped = clampZoom(nextZoom, min, max)
  if (clamped === camera.zoom) return camera
  const world = screenToWorld(anchor, camera)
  return {
    x: anchor.x - world.x * clamped,
    y: anchor.y - world.y * clamped,
    zoom: clamped,
  }
}

/** Converts a wheel `deltaY` into a smooth multiplicative zoom factor. */
export function wheelZoomFactor(deltaY: number, intensity = 0.0022): number {
  // Clamp extreme spikes from notched mice while staying smooth on trackpads.
  const clampedDelta = Math.max(-250, Math.min(250, deltaY))
  return Math.exp(-clampedDelta * intensity)
}

export interface DotGridMetrics {
  size: number
  offsetX: number
  offsetY: number
  radius: number
}

/** Computes CSS radial-gradient dot-grid spacing/offset synchronized to `camera`. */
export function dotGridMetrics(
  camera: Camera,
  baseStep = DOT_GRID_STEP,
): DotGridMetrics {
  const size = Math.max(8, baseStep * camera.zoom)
  const mod = (n: number, m: number) => ((n % m) + m) % m
  const radius = Math.min(2.2, Math.max(0.8, 1.35 * camera.zoom))
  return {
    size,
    offsetX: mod(camera.x, size),
    offsetY: mod(camera.y, size),
    radius,
  }
}

export function pointDistance(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y)
}

export function pointMidpoint(a: Point, b: Point): Point {
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
  }
}

/** Computes a staggered world-space position near the current viewport center. */
export function nextCardWorldPosition(
  viewportSize: { width: number; height: number },
  camera: Camera,
  existingCount: number,
): Point {
  const center = screenToWorld(
    { x: viewportSize.width / 2, y: viewportSize.height * 0.44 },
    camera,
  )
  const step = 28
  const slot = existingCount % 6
  const offset = (slot - 2.5) * step
  return {
    x: Math.round(center.x + (existingCount === 0 ? 0 : offset)),
    y: Math.round(center.y + (existingCount === 0 ? 0 : (slot % 3 - 1) * step)),
  }
}
