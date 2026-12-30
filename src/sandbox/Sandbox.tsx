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
  screenToWorld,
  wheelZoomFactor,
  worldToScreen,
  zoomAtPoint,
  type Camera,
  type Point,
} from './canvasMath'
import {
  applyUndo,
  duplicateCard,
  pasteCard,
  pushUndo,
  upsertDefinition,
  type UndoEntry,
} from './cardOps'
import { DefinitionsDrawer } from './DefinitionsDrawer'
import { EquationCard } from './EquationCard'
import { convertSlashesToFractions } from './formatLatex'
import { SandboxInput, type SandboxInputHandle } from './SandboxInput'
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
import {
  containsVariable,
  parseDefinition,
  substituteOneVariable,
  substituteVariables,
  type VarDefinition,
} from './variables'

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
      /** True once the pointer moves past drag threshold and pointer capture is taken. */
      hasMoved: boolean
      /** Definition being dragged (when dragging a `let` card, not duplicating). */
      draggedDef: VarDefinition | null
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

function findDropTargetCardId(
  worldPt: Point,
  draggedDef: VarDefinition,
  others: CardRect[],
  cards: SandboxCard[],
): string | null {
  // Iterate in reverse paint order (topmost card wins)
  const rectById = new Map<string, CardRect>()
  for (const r of others) rectById.set(r.id, r)

  for (let i = cards.length - 1; i >= 0; i -= 1) {
    const c = cards[i]
    if (c.def) continue
    const r = rectById.get(c.id)
    if (!r) continue
    const inside =
      worldPt.x >= r.cx - r.width / 2 &&
      worldPt.x <= r.cx + r.width / 2 &&
      worldPt.y >= r.cy - r.height / 2 &&
      worldPt.y <= r.cy + r.height / 2
    if (!inside) continue
    if (containsVariable(c.latex, draggedDef)) {
      return c.id
    }
  }
  return null
}

export function Sandbox() {
  const initial = getSandboxSession()
  const [cards, setCards] = useState<SandboxCard[]>(() => initial.cards)
  const [camera, setCamera] = useState<Camera>(() => initial.camera)
  const [definitions, setDefinitions] = useState<VarDefinition[]>(
    () => initial.definitions,
  )
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null)
  const [editingCardId, setEditingCardId] = useState<string | null>(null)
  const [spacePressed, setSpacePressed] = useState(false)
  const [activeCardId, setActiveCardId] = useState<string | null>(null)
  const [dropTargetId, setDropTargetId] = useState<string | null>(null)
  const [isPanning, setIsPanning] = useState(false)
  const [snapOverlay, setSnapOverlay] = useState<{
    guides: SnapGuide[]
    spacings: SpacingIndicator[]
  }>({ guides: [], spacings: [] })

  const viewportRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<SandboxInputHandle | null>(null)
  const cameraRef = useRef<Camera>(camera)
  const cardsRef = useRef<SandboxCard[]>(cards)
  const defsRef = useRef<VarDefinition[]>(definitions)
  const nextIdRef = useRef<number>(initial.nextId)
  const undoStackRef = useRef<UndoEntry[]>(initial.undoStack)
  const clipboardRef = useRef<SandboxCard | null>(initial.clipboard)
  const pasteCountRef = useRef<number>(0)
  const dragRef = useRef<DragState | null>(null)
  const dropTargetRef = useRef<string | null>(null)
  const touchPointsRef = useRef<Map<number, Point>>(new Map())
  const pinchRef = useRef<{ dist: number; mid: Point } | null>(null)

  const persistSession = useCallback(
    (
      nextCards: SandboxCard[],
      nextCamera: Camera,
      nextDefs: VarDefinition[],
    ) => {
      saveSandboxSession(
        nextCards,
        nextCamera,
        nextIdRef.current,
        nextDefs,
        undoStackRef.current,
        clipboardRef.current,
      )
    },
    [],
  )

  useEffect(() => {
    cameraRef.current = camera
    cardsRef.current = cards
    defsRef.current = definitions
    persistSession(cards, camera, definitions)
  }, [cards, camera, definitions, persistSession])

  const makeNextId = () => `sb-${nextIdRef.current++}`

  // Keyboard shortcuts (ignored while typing in MathLive or any editable field)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target)) return
      const mod = e.ctrlKey || e.metaKey
      const key = e.key.toLowerCase()

      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault()
        setSpacePressed(true)
        return
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedCardId) {
        e.preventDefault()
        const target = cardsRef.current.find((c) => c.id === selectedCardId)
        if (!target) return
        undoStackRef.current = pushUndo(undoStackRef.current, {
          kind: 'delete',
          card: target,
        })
        setCards((prev) => prev.filter((c) => c.id !== selectedCardId))
        setSelectedCardId(null)
        return
      }

      if (mod && !e.shiftKey && key === 'z') {
        const res = applyUndo(cardsRef.current, undoStackRef.current)
        if (!res.changed) return
        e.preventDefault()
        undoStackRef.current = res.stack
        setCards(res.cards)
        setSelectedCardId(res.selectId)
        persistSession(res.cards, cameraRef.current, defsRef.current)
        return
      }

      if (mod && !e.shiftKey && key === 'd') {
        if (!selectedCardId) return
        const target = cardsRef.current.find((c) => c.id === selectedCardId)
        if (!target) return
        e.preventDefault()
        const copy = duplicateCard(target, makeNextId())
        undoStackRef.current = pushUndo(undoStackRef.current, {
          kind: 'duplicate',
          cardId: copy.id,
        })
        setCards((prev) => [...prev, copy])
        setSelectedCardId(copy.id)
        return
      }

      if (mod && !e.shiftKey && key === 'c') {
        if (!selectedCardId) return
        const target = cardsRef.current.find((c) => c.id === selectedCardId)
        if (!target) return
        e.preventDefault()
        clipboardRef.current = {
          ...target,
          def: target.def ? { ...target.def } : undefined,
        }
        pasteCountRef.current = 0
        persistSession(cardsRef.current, cameraRef.current, defsRef.current)
        return
      }

      if (mod && !e.shiftKey && key === 'v') {
        const clip = clipboardRef.current
        if (!clip) return
        e.preventDefault()
        pasteCountRef.current += 1
        const pasted = pasteCard(clip, makeNextId(), pasteCountRef.current)
        undoStackRef.current = pushUndo(undoStackRef.current, {
          kind: 'duplicate',
          cardId: pasted.id,
        })
        setCards((prev) => [...prev, pasted])
        setSelectedCardId(pasted.id)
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
  }, [selectedCardId, persistSession])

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
        setDropTargetId(null)
        dropTargetRef.current = null
        el.setPointerCapture(e.pointerId)
        return
      }
    }

    if (e.button === 0 || e.button === 1) {
      setSelectedCardId(null)
      setEditingCardId(null)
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
      // Do NOT capture the pointer on viewportRef yet — capturing on pointerdown
      // redirects click/dblclick to the viewport so the card's onDoubleClick never fires.
      // Capture happens in pointermove once the user actually drags.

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

      // Alt at drag start duplicates the card (Figma style) and drags the copy.
      const isAltDuplicate = e.altKey
      let activeCard = card
      if (isAltDuplicate) {
        const copy = duplicateCard(card, makeNextId(), { x: 0, y: 0 })
        undoStackRef.current = pushUndo(undoStackRef.current, {
          kind: 'duplicate',
          cardId: copy.id,
        })
        activeCard = copy
        setCards((prev) => [...prev, copy])
      } else {
        // Bring grabbed card to front without changing its world position.
        setCards((prev) => {
          const idx = prev.findIndex((c) => c.id === card.id)
          if (idx === -1 || idx === prev.length - 1) return prev
          const next = [...prev]
          const [moved] = next.splice(idx, 1)
          next.push(moved)
          return next
        })
      }

      const others: CardRect[] = cardsRef.current
        .filter((c) => c.id !== activeCard.id)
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
        cardId: activeCard.id,
        startPointerX: e.clientX,
        startPointerY: e.clientY,
        startCardX: activeCard.x,
        startCardY: activeCard.y,
        width: grabbedSize.width,
        height: grabbedSize.height,
        others,
        hasMoved: false,
        draggedDef: !isAltDuplicate && activeCard.def ? activeCard.def : null,
      }
      setSelectedCardId(activeCard.id)
      setActiveCardId(activeCard.id)
      setSnapOverlay({ guides: [], spacings: [] })
      setDropTargetId(null)
      dropTargetRef.current = null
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
      return
    }

    if (!drag.hasMoved) {
      const dist = Math.hypot(
        e.clientX - drag.startPointerX,
        e.clientY - drag.startPointerY,
      )
      if (dist < 3) return
      drag.hasMoved = true
      if (!el.hasPointerCapture(e.pointerId)) {
        el.setPointerCapture(e.pointerId)
      }
    }

    const zoom = cameraRef.current.zoom || 1
    const rawCx = drag.startCardX + (e.clientX - drag.startPointerX) / zoom
    const rawCy = drag.startCardY + (e.clientY - drag.startPointerY) / zoom

    // Check if dragging a definition card over a matching equation card
    if (drag.draggedDef) {
      const rect = el.getBoundingClientRect()
      const worldPt = screenToWorld(
        { x: e.clientX - rect.left, y: e.clientY - rect.top },
        cameraRef.current,
      )
      const hitId = findDropTargetCardId(
        worldPt,
        drag.draggedDef,
        drag.others,
        cardsRef.current,
      )
      dropTargetRef.current = hitId
      setDropTargetId(hitId)
    }

    // Holding Ctrl/Cmd during any drag disables snapping (Alt no longer affects snapping).
    if (e.ctrlKey || e.metaKey) {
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

  const endPointer = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') {
      touchPointsRef.current.delete(e.pointerId)
      if (touchPointsRef.current.size < 2) {
        pinchRef.current = null
      }
    }
    const drag = dragRef.current
    if (drag && drag.pointerId === e.pointerId) {
      if (drag.kind === 'card' && drag.draggedDef && dropTargetRef.current) {
        const targetId = dropTargetRef.current
        const def = drag.draggedDef
        const targetCard = cardsRef.current.find((c) => c.id === targetId)
        if (targetCard && !targetCard.def) {
          const nextLatex = convertSlashesToFractions(
            substituteOneVariable(targetCard.latex, def),
          )
          if (nextLatex !== targetCard.latex) {
            undoStackRef.current = pushUndo(undoStackRef.current, {
              kind: 'substitute',
              cardId: targetId,
              prevLatex: targetCard.latex,
            })
          }
          // Replace target card's occurrences and return definition card to its original spot.
          setCards((prev) =>
            prev.map((c) => {
              if (c.id === targetId) return { ...c, latex: nextLatex }
              if (c.id === drag.cardId) {
                return { ...c, x: drag.startCardX, y: drag.startCardY }
              }
              return c
            }),
          )
          setSelectedCardId(targetId)
        }
      }
      dragRef.current = null
      dropTargetRef.current = null
      setDropTargetId(null)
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

    const def = parseDefinition(latex)
    if (def) {
      const formattedBody = convertSlashesToFractions(def.body)
      const storedDef: VarDefinition = { ...def, body: formattedBody }
      setDefinitions((prev) => upsertDefinition(prev, storedDef))
      const card: SandboxCard = {
        id: makeNextId(),
        latex: `${storedDef.name} := ${storedDef.body}`,
        def: storedDef,
        x: pos.x,
        y: pos.y,
      }
      setCards((prev) => [...prev, card])
      return
    }

    const substituted = substituteVariables(latex, defsRef.current)
    const formattedLatex = convertSlashesToFractions(substituted)
    const card: SandboxCard = {
      id: makeNextId(),
      latex: formattedLatex,
      x: pos.x,
      y: pos.y,
    }
    setCards((prev) => [...prev, card])
  }, [])

  const handleStartEdit = useCallback((card: SandboxCard) => {
    setSelectedCardId(card.id)
    setEditingCardId(card.id)
    setActiveCardId(null)
    setSnapOverlay({ guides: [], spacings: [] })
  }, [])

  const handleCancelEdit = useCallback(() => {
    setEditingCardId(null)
  }, [])

  const handleCommitEdit = useCallback((card: SandboxCard, rawLatex: string) => {
    setEditingCardId(null)
    const trimmed = rawLatex.trim()
    if (!trimmed) return

    const originalRaw = card.def
      ? `\\mathrm{let}\\,${card.def.name} = ${card.def.body}`
      : card.latex
    if (trimmed === originalRaw) return

    const def = parseDefinition(trimmed)
    if (def) {
      const formattedBody = convertSlashesToFractions(def.body)
      const storedDef: VarDefinition = { ...def, body: formattedBody }
      const nextLatex = `${storedDef.name} := ${storedDef.body}`
      if (
        card.def &&
        card.def.key === storedDef.key &&
        card.def.body === storedDef.body
      ) {
        return
      }
      undoStackRef.current = pushUndo(undoStackRef.current, {
        kind: 'edit',
        cardId: card.id,
        prevLatex: card.latex,
        prevDef: card.def ? { ...card.def } : undefined,
      })
      setDefinitions((prev) => upsertDefinition(prev, storedDef))
      setCards((prev) =>
        prev.map((c) =>
          c.id === card.id ? { ...c, latex: nextLatex, def: storedDef } : c,
        ),
      )
      return
    }

    const substituted = substituteVariables(trimmed, defsRef.current)
    const formattedLatex = convertSlashesToFractions(substituted)
    if (!card.def && formattedLatex === card.latex) return

    undoStackRef.current = pushUndo(undoStackRef.current, {
      kind: 'edit',
      cardId: card.id,
      prevLatex: card.latex,
      prevDef: card.def ? { ...card.def } : undefined,
    })
    setCards((prev) =>
      prev.map((c) =>
        c.id === card.id ? { ...c, latex: formattedLatex, def: undefined } : c,
      ),
    )
  }, [])

  const handleInsertDefName = useCallback((name: string) => {
    inputRef.current?.insertAtCursor(name)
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
            isDropTarget={dropTargetId === card.id}
            isEditing={editingCardId === card.id}
            panMode={spacePressed || isPanning}
            onPointerDown={handleCardPointerDown}
            onDoubleClick={handleStartEdit}
            onCommitEdit={handleCommitEdit}
            onCancelEdit={handleCancelEdit}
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

      <DefinitionsDrawer
        definitions={definitions}
        onInsertName={handleInsertDefName}
      />

      <SandboxInput ref={inputRef} onAdd={handleAddCard} />
    </div>
  )
}
