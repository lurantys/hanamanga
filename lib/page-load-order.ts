/** Load the visible spread first, then alternate sides by distance. */
export function pageLoadOrder(start: number, count: number, width = 1) {
  const order: number[] = [];
  for (let i = start; i < start + width; i++) order.push(i);
  for (let distance = 1; distance <= 4; distance++) {
    order.push(start + width - 1 + distance, start - distance);
  }
  return order.filter((index) => index >= 0 && index < count);
}
