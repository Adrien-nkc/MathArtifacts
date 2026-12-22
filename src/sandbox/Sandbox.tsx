import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  dotGridMetrics,
  nextCardWorldPosition,
  panCamera,
  pointDistance,
  pointMidpoint,
  wheelZoomFactor,
  worldToScreen,
  zoomAtPoint,
  type Camera,
  type Point,
} from './canvasMath'
import { EquationCard } from './EquationCard'
import { convertSlashesToFractions } from './formatLatex'
import { SandboxInput } from './SandboxInput'
import {
  getSandboxSession,
  saveSandboxSession,
  type SandboxCard,
} from './sessionState'
import {
  computeSnap,
  type CardRect,
  type SnapGuide,
  type SpacingIndicator,
} from './snapMath'

type DragState =
  | {
      kind: 'pan'
      pointerId: number
      lastX: number
      lastY: number
    }
  | {
      kind: 'card'
      pointerId: number
      cardId: string
      startPointerX: number
      startPointerY: number
      startCardX: number
      startCardY: number
      width: number
      height: number
      others: CardRect[]
    }

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'MATH-FIELD' ||
    target.isContentEditable
  )
}

export function Sandbox() {
  const initial = getSandboxSession()
  const [cards, setCards] = useState<SandboxCard[]>(() => initial.cards)
  const [camera, setCamera] = useState<Camera>(() => initial.camera)
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null)
  const [spacePressed, setSpacePressed] = useState(false)
  const [activeCardId, setActiveCardId] = useState<string | null>(null)
  const [isPanning, setIsPanning] = useState(false)
  const [snapOverlay, setSnapOverlay] = useState<{
    guides: SnapGuide[]
    spacings: SpacingIndicator[]
  }>({ guides: [], spacings: [] })

  const viewportRef = useRef<HTMLDivElement | null>(null)
  const cameraRef = useRef<Camera>(camera)
  const cardsRef = useRef<SandboxCard[]>(cards)
  const nextIdRef = useRef<number>(initial.nextId)
  const deletedRef = useRef<SandboxCard[]>(initial.deleted)
  const dragRef = useRef<DragState | null>(null)
  const touchPointsRef = useRef<Map<number, Point>>(new Map())
  const pinchRef = useRef<{ dist: number; mid: Point } | null>(null)

  useEffect(() => {
    cameraRef.current = camera
    cardsRef.current = cards
    saveSandboxSession(cards, camera, nextIdRef.current, deletedRef.current)
  }, [cards, camera])

  // Space-to-pan, Delete/Backspace to remove selected card, Ctrl+Z to restore last deleted card.
  // Ignored while typing inside MathLive or any editable field.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target)) return
      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault()
        setSpacePressed(true)
        return
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedCardId) {
        e.preventDefault()
        const target = cardsRef.current.find((c) => c.id === selectedCardId)
        if (!target) return
        deletedRef.current = [...deletedRef.current, target]
        setCards((prev) => prev.filter((c) => c.id !== selectedCardId))
        setSelectedCardId(null)
        return
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        const last = deletedRef.current[deletedRef.current.length - 1]
        if (!last) return
        e.preventDefault()
        deletedRef.current = deletedRef.current.slice(0, -1)
        setCards((prev) => [...prev, last])
        setSelectedCardId(last.id)
      }
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return
      setSpacePressed(false)
    }
    const onBlur = () => setSpacePressed(false)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [selectedCardId])

  // Wheel pan & Ctrl/Meta+wheel zoom around cursor (non-passive so browser zoom stays blocked)
  useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      if (e.ctrlKey || e.metaKey) {
        const anchor = {
          x: e.clientX - rect.left,
          y: e.clientY - rect.top,
        }
        const factor = wheelZoomFactor(e.deltaY)
        setCamera((prev) => zoomAtPoint(prev, anchor, prev.zoom * factor))
      } else {
        setCamera((prev) => panCamera(prev, -e.deltaX, -e.deltaY))
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const startPan = (pointerId: number, clientX: number, clientY: number) => {
    dragRef.current = {
      kind: 'pan',
      pointerId,
      lastX: clientX,
      lastY: clientY,
    }
    setIsPanning(true)
  }

  const handleViewportPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = viewportRef.current
    if (!el) return

    if (e.pointerType === 'touch') {
      touchPointsRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (touchPointsRef.current.size === 2) {
        const [a, b] = Array.from(touchPointsRef.current.values())
        pinchRef.current = {
          dist: pointDistance(a, b),
          mid: pointMidpoint(a, b),
        }
        dragRef.current = null
        setActiveCardId(null)
        setIsPanning(false)
        el.setPointerCapture(e.pointerId)
        return
      }
    }

    if (e.button === 0 || e.button === 1) {
      setSelectedCardId(null)
      el.setPointerCapture(e.pointerId)
      startPan(e.pointerId, e.clientX, e.clientY)
    }
  }

  const handleCardPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>, card: SandboxCard) => {
      if (spacePressed || e.button === 1) {
        // Let the viewport handle Space+drag / middle-button panning.
        return
      }
      if (e.button !== 0) return
      if (e.pointerType === 'touch' && touchPointsRef.current.size >= 1) {
        return
      }
      e.stopPropagation()
      if (isEditableTarget(document.activeElement)) {
        ;(document.activeElement as HTMLElement).blur()
      }
      viewportRef.current?.setPointerCapture(e.pointerId)
      const viewport = viewportRef.current
      const sizeMap = new Map<string, { width: number; height: number }>()
      if (viewport) {
        viewport
          .querySelectorAll<HTMLElement>('[data-card-id]')
          .forEach((node) => {
            const id = node.dataset.cardId
            if (id) {
              sizeMap.set(id, {
                width: node.offsetWidth,
                height: node.offsetHeight,
              })
            }
          })
      }
      const grabbedSize = sizeMap.get(card.id) ?? { width: 0, height: 0 }
      const others: CardRect[] = cardsRef.current
        .filter((c) => c.id !== card.id)
        .map((c) => {
          const s = sizeMap.get(c.id) ?? { width: 0, height: 0 }
          return {
            id: c.id,
            cx: c.x,
            cy: c.y,
            width: s.width,
            height: s.height,
          }
        })
      dragRef.current = {
        kind: 'card',
        pointerId: e.pointerId,
        cardId: card.id,
        startPointerX: e.clientX,
        startPointerY: e.clientY,
        startCardX: card.x,
        startCardY: card.y,
        width: grabbedSize.width,
        height: grabbedSize.height,
        others,
      }
      setSelectedCardId(card.id)
      setActiveCardId(card.id)
      setSnapOverlay({ guides: [], spacings: [] })
      // Bring grabbed card to front without changing its world position.
      setCards((prev) => {
        const idx = prev.findIndex((c) => c.id === card.id)
        if (idx === -1 || idx === prev.length - 1) return prev
        const next = [...prev]
        const [moved] = next.splice(idx, 1)
        next.push(moved)
        return next
      })
    },
    [spacePressed],
  )

  const handleViewportPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = viewportRef.current
    if (!el) return

    if (e.pointerType === 'touch' && touchPointsRef.current.has(e.pointerId)) {
      touchPointsRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (touchPointsRef.current.size === 2 && pinchRef.current) {
        const [a, b] = Array.from(touchPointsRef.current.values())
        const nextDist = pointDistance(a, b)
        const nextMid = pointMidpoint(a, b)
        const rect = el.getBoundingClientRect()
        const anchor = { x: nextMid.x - rect.left, y: nextMid.y - rect.top }
        const panDx = nextMid.x - pinchRef.current.mid.x
        const panDy = nextMid.y - pinchRef.current.mid.y
        const scale =
          pinchRef.current.dist > 0 ? nextDist / pinchRef.current.dist : 1
        pinchRef.current = { dist: nextDist, mid: nextMid }
        setCamera((prev) => {
          const panned = panCamera(prev, panDx, panDy)
          return zoomAtPoint(panned, anchor, panned.zoom * scale)
        })
        return
      }
    }

    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return

    if (drag.kind === 'pan') {
      const dx = e.clientX - drag.lastX
      const dy = e.clientY - drag.lastY
      drag.lastX = e.clientX
      drag.lastY = e.clientY
      setCamera((prev) => panCamera(prev, dx, dy))
    } else {
      const zoom = cameraRef.current.zoom || 1
      const rawCx = drag.startCardX + (e.clientX - drag.startPointerX) / zoom
      const rawCy = drag.startCardY + (e.clientY - drag.startPointerY) / zoom
      if (e.altKey) {
        setSnapOverlay({ guides: [], spacings: [] })
        setCards((prev) =>
          prev.map((c) =>
            c.id === drag.cardId ? { ...c, x: rawCx, y: rawCy } : c,
          ),
        )
      } else {
        const snap = computeSnap(
          {
            id: drag.cardId,
            cx: rawCx,
            cy: rawCy,
            width: drag.width,
            height: drag.height,
          },
          drag.others,
          zoom,
        )
        setSnapOverlay({ guides: snap.guides, spacings: snap.spacings })
        setCards((prev) =>
          prev.map((c) =>
            c.id === drag.cardId ? { ...c, x: snap.cx, y: snap.cy } : c,
          ),
        )
      }
    }
  }

  const endPointer = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') {
      touchPointsRef.current.delete(e.pointerId)
      if (touchPointsRef.current.size < 2) {
        pinchRef.current = null
      }
    }
    const drag = dragRef.current
    if (drag && drag.pointerId === e.pointerId) {
      dragRef.current = null
      setIsPanning(false)
      setActiveCardId(null)
      setSnapOverlay({ guides: [], spacings: [] })
    }
    if (viewportRef.current?.hasPointerCapture(e.pointerId)) {
      viewportRef.current.releasePointerCapture(e.pointerId)
    }
  }

  const handleAddCard = useCallback((latex: string) => {
    const el = viewportRef.current
    const rect = el?.getBoundingClientRect()
    const pos = nextCardWorldPosition(
      {
        width: rect?.width ?? window.innerWidth,
        height: rect?.height ?? window.innerHeight,
      },
      cameraRef.current,
      cardsRef.current.length,
    )
    const formattedLatex = convertSlashesToFractions(latex)
    const card: SandboxCard = {
      id: `sb-${nextIdRef.current++}`,
      latex: formattedLatex,
      x: pos.x,
      y: pos.y,
    }
    setCards((prev) => [...prev, card])
  }, [])

  const grid = dotGridMetrics(camera)
  const dotBg = `radial-gradient(circle, rgba(48, 48, 48, 0.16) ${grid.radius}px, transparent ${grid.radius + 0.5}px)`

  return (
    <div
      ref={viewportRef}
      onPointerDown={handleViewportPointerDown}
      onPointerMove={handleViewportPointerMove}
      onPointerUp={endPointer}
      onPointerCancel={endPointer}
      style={{
        backgroundColor: '#F9EFE3',
        backgroundImage: dotBg,
        backgroundSize: `${grid.size}px ${grid.size}px`,
        backgroundPosition: `${grid.offsetX}px ${grid.offsetY}px`,
      }}
      className={`relative h-full w-full flex-1 touch-none overflow-hidden select-none ${
        isPanning
          ? 'cursor-grabbing'
          : spacePressed
            ? 'cursor-grab'
            : 'cursor-default'
      }`}
    >
      {/* Single world-space layer; cards stay put across pan & zoom */}
      <div
        style={{
          transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})`,
          transformOrigin: '0 0',
        }}
        className="pointer-events-auto absolute left-0 top-0 h-0 w-0"
      >
        {cards.map((card) => (
          <EquationCard
            key={card.id}
            card={card}
            isSelected={selectedCardId === card.id}
            isDragging={activeCardId === card.id}
            panMode={spacePressed || isPanning}
            onPointerDown={handleCardPointerDown}
          />
        ))}
      </div>

      {/* Screen-space snap guide lines & equal-spacing indicators */}
      {(snapOverlay.guides.length > 0 || snapOverlay.spacings.length > 0) && (
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-20 h-full w-full overflow-visible"
        >
          {snapOverlay.guides.map((g, i) => {
            if (g.axis === 'x') {
              const p1 = worldToScreen({ x: g.pos, y: g.start }, camera)
              const p2 = worldToScreen({ x: g.pos, y: g.end }, camera)
              return (
                <line
                  key={`gx-${i}`}
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  stroke="#FF8B7B"
                  strokeWidth={1.5}
                />
              )
            }
            const p1 = worldToScreen({ x: g.start, y: g.pos }, camera)
            const p2 = worldToScreen({ x: g.end, y: g.pos }, camera)
            return (
              <line
                key={`gy-${i}`}
                x1={p1.x}
                y1={p1.y}
                x2={p2.x}
                y2={p2.y}
                stroke="#FF8B7B"
                strokeWidth={1.5}
              />
            )
          })}
          {snapOverlay.spacings.map((s, i) => {
            if (s.axis === 'x') {
              const p1 = worldToScreen({ x: s.start, y: s.cross }, camera)
              const p2 = worldToScreen({ x: s.end, y: s.cross }, camera)
              return (
                <g key={`sx-${i}`}>
                  <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke="#7482C4" strokeWidth={1.5} />
                  <line x1={p1.x} y1={p1.y - 5} x2={p1.x} y2={p1.y + 5} stroke="#7482C4" strokeWidth={1.5} />
                  <line x1={p2.x} y1={p2.y - 5} x2={p2.x} y2={p2.y + 5} stroke="#7482C4" strokeWidth={1.5} />
                </g>
              )
            }
            const p1 = worldToScreen({ x: s.cross, y: s.start }, camera)
            const p2 = worldToScreen({ x: s.cross, y: s.end }, camera)
            return (
              <g key={`sy-${i}`}>
                <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke="#7482C4" strokeWidth={1.5} />
                <line x1={p1.x - 5} y1={p1.y} x2={p1.x + 5} y2={p1.y} stroke="#7482C4" strokeWidth={1.5} />
                <line x1={p2.x - 5} y1={p2.y} x2={p2.x + 5} y2={p2.y} stroke="#7482C4" strokeWidth={1.5} />
              </g>
            )
          })}
        </svg>
      )}

      <SandboxInput onAdd={handleAddCard} />
    </div>
  )
}
