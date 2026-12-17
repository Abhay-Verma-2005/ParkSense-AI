/** 3-way Dutch National Flag partition: orders items into buckets 0 -> 1 -> 2 in O(n). */
export function dnfSort<T>(items: readonly T[], bucket: (item: T) => 0 | 1 | 2): T[] {
  const a = [...items];
  let low = 0, mid = 0, high = a.length - 1;
  while (mid <= high) {
    const b = bucket(a[mid]);
    if (b === 0) {
      [a[low], a[mid]] = [a[mid], a[low]];
      low++;
      mid++;
    } else if (b === 1) {
      mid++;
    } else {
      [a[mid], a[high]] = [a[high], a[mid]];
      high--;
    }
  }
  return a;
}
