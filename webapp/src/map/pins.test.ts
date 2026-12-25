import { expect, it } from 'vitest';
import css from '../styles.css?raw';
import type { Place } from '../lib/types';
import { COLOR, pinId } from './pins';

it('地图图标和网页用同一套牌色', () => {
  const page = (name: string) => new RegExp(`--color-${name}-card: (#\\w+)`).exec(css)?.[1];
  expect(COLOR).toEqual({ closure: page('red'), conditional_pass: page('yellow'), pass: page('green'), unknown: page('gray') });
});

it('事件图标按最前面三类、各自的牌色和展开到第几格分图，评分图标不变', () => {
  const place = { kind: 'closure', badge: '', passedOn: null, event: { types: ['roach', 'temp', 'water', 'hands'], visits: [{ date: '2026-12-20', result: 'conditional_pass', types: ['temp', 'roach'] }, { date: '2026-12-01', result: 'closure', types: ['water', 'temp'] }], live: true } } as unknown as Place;
  expect(pinId(place, 3)).toBe('cards|conditional_pass,conditional_pass,closure|0|roach,temp,water|3');
  expect(pinId({ ...place, badge: '70', event: undefined }, 3)).toBe('pin|closure|70|0|0|0');
});
