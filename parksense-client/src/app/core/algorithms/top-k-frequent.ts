import { MinHeap } from './min-heap';
/** Top-K frequent — port of TopKFrequent.java. Frequency map + size-K min-heap: O(n log k). */
export function topKFrequent(items: readonly string[], k: number): { item: string; count: number }[] {
  const freq = new Map<string, number>();
  for (const it of items) freq.set(it, (freq.get(it) ?? 0) + 1);
  const limit = Math.min(k, freq.size); if (limit <= 0) return [];
  const heap = new MinHeap<[string, number]>((a, b) => a[1] - b[1]);
  for (const e of freq) { heap.push(e); if (heap.size > limit) heap.pop(); }
  const out: { item: string; count: number }[] = [];
  while (heap.size) { const [item, count] = heap.pop() as [string, number]; out.push({ item, count }); }
  return out.reverse();
}
