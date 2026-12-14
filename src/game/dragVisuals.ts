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
