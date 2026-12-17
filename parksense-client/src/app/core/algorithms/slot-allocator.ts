import { MinHeap } from './min-heap';
/** Lowest free slot first — same ordering as Slot.compareTo (available before occupied, then slot number). */
export function allocateSlot(total: number, occupied: ReadonlySet<number>): number | null {
  const heap = new MinHeap<{ n: number; occ: boolean }>((a, b) => (a.occ === b.occ ? a.n - b.n : Number(a.occ) - Number(b.occ)));
  for (let n = 1; n <= total; n++) heap.push({ n, occ: occupied.has(n) });
  const top = heap.pop();
  return top && !top.occ ? top.n : null;
}
