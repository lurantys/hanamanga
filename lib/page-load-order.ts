/**
 * Load the visible spread first, then alternate sides by distance: up to
 * `ahead` pages past it and `behind` pages before it, nearest first.
 */
export function pageLoadOrder(start: number, count: number, width = 1, ahead = 4, behind = 4) {
  const order: number[] = [];
  for (let i = start; i < start + width; i++) order.push(i);
  for (let distance = 1; distance <= Math.max(ahead, behind); distance++) {
    if (distance <= ahead) order.push(start + width - 1 + distance);
    if (distance <= behind) order.push(start - distance);
  }
  return order.filter((index) => index >= 0 && index < count);
}
