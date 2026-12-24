import { expect, it } from 'vitest';
import css from '../styles.css?raw';
import { COLOR } from './pins';

it('地图图标和网页用同一套牌色', () => {
  const page = (name: string) => new RegExp(`--color-${name}-card: (#\\w+)`).exec(css)?.[1];
  expect(COLOR).toEqual({ closure: page('red'), conditional_pass: page('yellow'), pass: page('green'), unknown: page('gray') });
});
