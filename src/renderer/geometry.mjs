// All coordinates are viewport coordinates. No computed value is written to a native control.
export function sceneGeometry(area, protectedRight, summary, mode, options) {
  const bounds = { left: area.left, top: area.top, width: area.width, height: area.height };
  if (area.width < 280 || area.height < 200) return null;
  if (mode === 'home') {
    return { ...bounds, cropped: area.width < 976, edge: 0, artHeight: area.height, fade: 0 };
  }
  const edge = Math.max(0, protectedRight - area.left);
  const gap = area.width - edge;
  const freeHeight = summary && summary.left >= protectedRight && summary.left < area.left + area.width
    ? Math.max(0, area.top + area.height - summary.bottom) : area.height;
  const hidden = gap < options.minMargin || freeHeight < 345;
  return {
    ...bounds, edge, cropped: hidden,
    artHeight: hidden ? 0 : Math.min(area.height, gap * 1.96, freeHeight + 48),
    fade: Math.min(144, Math.max(0, gap * 0.36))
  };
}

// Find a real, empty slot in the title bar, starting at the right edge.
export function freeSlot(rect, occupied, width, height) {
  if (rect.height < height || rect.width < width + 16) return null;
  const top = rect.top + (rect.height - height) / 2;
  let left = rect.right - width - 8;
  for (const other of occupied.slice().sort((a, b) => b.right - a.right)) {
    if (other.bottom <= top || other.top >= top + height || other.width < 1) continue;
    if (left < other.right + 6 && left + width + 6 > other.left) left = other.left - width - 6;
  }
  return left < rect.left + 8 ? null : { left, top, width, height };
}
