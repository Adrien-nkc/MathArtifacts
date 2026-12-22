export function termTileClass(
  kind: 'const' | 'x',
  showTileColors: boolean,
  isFusing: boolean,
): string {
  const padding = showTileColors
    ? 'px-4 py-2.5 sm:px-5 sm:py-3'
    : 'px-1 py-1 sm:px-1.5 sm:py-1.5'
  const bg = isFusing
    ? 'bg-[#7482C4]'
    : showTileColors
      ? kind === 'x'
        ? 'bg-[var(--tile-x)]'
        : 'bg-[var(--tile-const)]'
      : 'bg-transparent'
  return `relative touch-none cursor-grab rounded-2xl text-3xl font-bold text-[#303030] transition-all duration-300 ease-out hover:ring-4 hover:ring-[#303030] active:cursor-grabbing sm:text-5xl ${padding} ${bg}`
}

export function shouldShowLeadingSign(idx: number, inProduct = false): boolean {
  return !inProduct && idx > 0
}

/** Scales the whole equation only when its natural width overflows available space. */
export function computeEquationScale(
  availableWidth: number,
  naturalWidth: number,
): number {
  if (naturalWidth <= 0 || availableWidth <= 0 || naturalWidth <= availableWidth) {
    return 1
  }
  return Math.max(0.32, availableWidth / naturalWidth)
}

export function cloneDragTile(source: HTMLElement): string {
  const clone = source.cloneNode(true) as HTMLElement
  const { display, fontSize, fontWeight, lineHeight } = getComputedStyle(source)
  Object.assign(clone.style, { display, fontSize, fontWeight, lineHeight })
  return clone.outerHTML
}

export function hideDragSource(source: HTMLElement, isGroup = false): () => void {
  const { style } = source
  // Group opacity hides the container and descendants in one paint.
  const property = isGroup ? 'opacity' : 'visibility'
  const originalValue = style[property]
  const { transitionProperty, pointerEvents } = style

  const setHiddenStyle = (value: string, hitTesting: string) => {
    style.transitionProperty = 'none'
    style[property] = value
    if (isGroup) style.pointerEvents = hitTesting
    // Commit the style before re-enabling the tile's CSS transitions.
    getComputedStyle(source).getPropertyValue(property)
    style.transitionProperty = transitionProperty
  }

  setHiddenStyle(isGroup ? '0' : 'hidden', 'none')
  return () => setHiddenStyle(originalValue, pointerEvents)
}
