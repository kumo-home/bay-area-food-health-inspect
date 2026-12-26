import { expect, it } from 'vitest';
import { landmarkNames, landmarks } from './landmarks';

it('地标都在湾区范围内，名字不重复', () => {
  const names = landmarks.features.map((f) => f.properties.name);
  expect(new Set(names).size).toBe(names.length);
  for (const { properties, geometry } of landmarks.features) {
    const [lng, lat] = geometry.coordinates as [number, number];
    expect(lat > 36.9 && lat < 38.6 && lng > -123.1 && lng < -121.2, properties.name).toBe(true);
  }
});

it('地标在瓦片里的原名和弯引号写法都会被排除，避免画两遍', () => {
  expect(landmarkNames).toEqual(expect.arrayContaining(['UC Berkeley', 'University of California, Berkeley', "Levi's Stadium", 'Levi’s Stadium']));
});
