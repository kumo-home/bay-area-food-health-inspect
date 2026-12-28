import { expect, it } from 'vitest';
import python from '../../server/regions.py?raw';
import * as bay from './bay';
import { REGIONS } from './list';
import * as seattle from './seattle';
import type { Region } from './types';

// The type also checks files that the current build does not use.
const ALL: Record<keyof typeof REGIONS, Region> = { bay, seattle };

it.each(Object.entries(ALL))('%s：编号和服务器一致，标题和构建时写进网页的一致', (name, region) => {
  expect(python).toContain(`id="${region.id}"`);
  expect(python).toContain(`path="${REGIONS[name as keyof typeof REGIONS].path}"`);
  expect(REGIONS[name as keyof typeof REGIONS].id).toBe(region.id);
  expect(region.title()).toBe(REGIONS[name as keyof typeof REGIONS].title);
});

it('每个地区记自己的店，湾区沿用原来的键', () => {
  const prefixes = Object.values(ALL).map((r) => r.storage);
  expect(new Set(prefixes).size).toBe(prefixes.length);
  expect(bay.storage).toBe('');
});
