export interface VirtualRowRange {
  start: number;
  end: number;
  top: number;
  bottom: number;
  total: number;
}

/** Prefix offsets include the terminal offset, so row i occupies offsets[i]..offsets[i + 1]. */
export function rowOffsets(heights: readonly number[]): number[] {
  const offsets = [0];
  for (const height of heights) offsets.push(offsets[offsets.length - 1] + Math.max(0, height));
  return offsets;
}

export function rowIndexAt(offsets: readonly number[], position: number): number {
  const count = Math.max(0, offsets.length - 1);
  if (!count) return 0;
  let low = 0;
  let high = count;
  const target = Math.max(0, position);
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (offsets[middle] <= target) low = middle;
    else high = middle - 1;
  }
  return Math.min(count - 1, low);
}

export function virtualRowRange(
  offsets: readonly number[],
  scrollTop: number,
  viewportHeight: number,
  overscan = 8,
): VirtualRowRange {
  const count = Math.max(0, offsets.length - 1);
  const total = offsets[count] ?? 0;
  if (!count || viewportHeight <= 0) {
    const end = Math.min(count, Math.max(1, overscan * 2));
    return { start: 0, end, top: 0, bottom: Math.max(0, total - (offsets[end] ?? 0)), total };
  }
  const start = Math.max(0, rowIndexAt(offsets, scrollTop) - overscan);
  const end = Math.min(count, rowIndexAt(offsets, scrollTop + viewportHeight) + overscan + 1);
  return {
    start,
    end,
    top: offsets[start],
    bottom: Math.max(0, total - offsets[end]),
    total,
  };
}
