import { describe, expect, it } from 'vitest';
import { highlight, sections } from './notes';

const marks = (text: string) => highlight(text).filter((p) => p.tone).map((p) => `${p.tone}:${p.text}`);

describe('sections', () => {
  it('按标记分段，标记本身不留', () => {
    expect(sections('Cheese at 50F.\n\n[CA] Hold at 41°F or below.\n[Corrected on Site] Moved to cooler. [SA] Use ice.')).toEqual([
      { kind: 'found', text: 'Cheese at 50F.' },
      { kind: 'required', text: 'Hold at 41°F or below.' },
      { kind: 'corrected', text: 'Moved to cooler.' },
      { kind: 'interim', text: 'Use ice.' },
    ]);
  });
  it('换行后的编号是下一条发现', () => {
    expect(sections('1. No soap. [CA] Provide soap.\n2. Leak at sink. [CA] Repair.').map((s) => s.kind)).toEqual(['found', 'required', 'found', 'required']);
  });
  it('少了左括号也认得，没有标记就是一整段', () => {
    expect(sections('Rice at 90F. CA] Hold hot.').map((s) => s.kind)).toEqual(['found', 'required']);
    expect(sections('Observed fruit flies.')).toEqual([{ kind: 'found', text: 'Observed fruit flies.' }]);
    expect(sections('')).toEqual([]);
  });
});

describe('highlight', () => {
  it('不合格的温度、时间和 0 ppm', () => {
    expect(marks('Batter measured between 46-50F. Portioned about 3.5 hours prior.')).toEqual(['measure:46-50F', 'measure:3.5 hours']);
    expect(marks('Dishwasher measured 0ppm chlorine.')).toEqual(['measure:0ppm']);
    expect(marks('Curry made about 1 hour and 50 minutes ago.')).toEqual(['measure:1 hour and 50 minutes']);
  });
  it('合格的温度、标准和期限不标', () => {
    expect(marks('Ambient at 37F. Soup at 165F. Milk held above 41F. Hot water at 120F. Chlorine at 100 ppm.')).toEqual([]);
    expect(marks('Food shall be cooled to 70F. Left out less than 2 hours. Remove within 3 days.')).toEqual([]);
  });
  it('虫鼠、缺少用品、漏水、发霉、重复违规', () => {
    expect(marks('Observed a dead cockroach near rodent droppings.')).toEqual(['issue:dead cockroach', 'issue:rodent droppings']);
    expect(marks('Sink lacked paper towels and soap.')).toEqual(['issue:lacked paper towels and soap']);
    expect(marks('REPEAT VIOLATION. Leak at faucet. Mold-like growth in ice machine.')).toEqual(['issue:REPEAT VIOLATION', 'issue:Leak', 'issue:Mold-like growth']);
  });
  it('同一个词只标第一次', () => {
    expect(marks('A cockroach on the floor. A frozen cockroach in the freezer.')).toEqual(['issue:cockroach']);
  });
  it('没看到的、可能会有的、捕虫工具不标', () => {
    expect(marks('No live cockroaches or droppings observed. Gap may allow entry of rodents. Roach traps in place.')).toEqual([]);
  });
  it('不改原文', () => {
    const text = '1. No soap.\n2. Milk 50°F, eggs 52F overnight; flies.';
    expect(highlight(text).map((p) => p.text).join('')).toBe(text);
  });
});
