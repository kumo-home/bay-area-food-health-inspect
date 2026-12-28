import { expect, it } from 'vitest';
import css from '../styles.css?raw';
import type { Place } from '../lib/types';
import { COLOR, pinId } from './pins';

it('地图图标和网页用同一套牌色', () => {
  const page = (name: string) => new RegExp(`--color-${name}-card: (#\\w+)`).exec(css)?.[1];
  const names = { closure: 'red', conditional_pass: 'yellow', unsatisfactory: 'orange', noted: 'yellow', pass: 'green', unknown: 'gray', excellent: 'excellent', good: 'good', okay: 'okay', improve: 'orange', none: 'gray' };
  expect(COLOR).toEqual(Object.fromEntries(Object.entries(names).map(([tone, name]) => [tone, page(name)])));
});

it('事件图标按最前面三类、各自的牌色和展开到第几格分图，评分图标不变', () => {
  const place = { kind: 'closure', badge: '', passedOn: null, event: { types: ['roach', 'temp', 'water', 'hands'], visits: [{ date: '2026-12-20', result: 'conditional_pass', types: ['temp', 'roach'] }, { date: '2026-12-01', result: 'closure', types: ['water', 'temp'] }], live: true } } as unknown as Place;
  expect(pinId(place, 3)).toBe('cards|conditional_pass,conditional_pass,closure|0|roach,temp,water|3');
  expect(pinId({ ...place, badge: '70', event: undefined }, 3)).toBe('pin|closure|70|0|0|0');
  expect(pinId({ ...place, kind: 'unsatisfactory', sign: 'good', alert: true, badge: '−5', event: undefined })).toBe('pin|good|−5|0|0|0|1');
});
