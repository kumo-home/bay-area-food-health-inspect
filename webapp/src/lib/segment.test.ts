import { expect, test } from 'vitest';
import { heldAt, landing, type Slot } from './segment';

const slots: Slot[] = [[0, 80], [80, 160], [160, 240]];

test('the held block follows the pointer and is squeezed at the ends', () => {
  expect(heldAt(50, 80, 240)).toEqual([50, 130]);
  const [left, right] = heldAt(-40, 80, 240);
  expect(left).toBe(0);
  expect(right).toBeGreaterThan(40);
  expect(right).toBeLessThan(80);
  const end = heldAt(200, 80, 240);
  expect(end[1]).toBe(240);
  expect(end[0]).toBeGreaterThan(160);
  expect(end[0]).toBeLessThan(200);
});

test('let go: the nearest option, a flick moves on by one, never past the ends', () => {
  expect(landing(slots, [30, 110], 0, 0)).toBe(0);
  expect(landing(slots, [50, 130], 0, 0)).toBe(1);
  expect(landing(slots, [10, 90], 0.2, 0)).toBe(1);
  expect(landing(slots, [160, 240], 2, 2)).toBe(2);
  expect(landing(slots, [0, 80], -2, 0)).toBe(0);
});
