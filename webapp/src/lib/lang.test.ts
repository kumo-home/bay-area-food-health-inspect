import { afterEach, describe, expect, it } from 'vitest';
import { browserLang, count, setLang, t } from './lang';
import { estimateText, formatDate, label, points } from './places';
import { zipText } from './zips';

afterEach(() => setLang('zh'));

describe('language', () => {
  it('follows the browser, and any Chinese entry wins', () => {
    expect(browserLang(['en-US', 'zh-CN'])).toBe('zh');
    expect(browserLang(['zh-TW'])).toBe('zh');
    expect(browserLang(['en-US', 'es'])).toBe('en');
    expect(browserLang([])).toBe('en');
  });
  it('counts in English', () => {
    expect(count(1, 'place')).toBe('1 place');
    expect(count(0, 'place')).toBe('0 places');
  });
  it('switches every formatted text', () => {
    const text = () => [t('列表', 'List'), label('closure'), points(88), formatDate('2025-12-03', new Date(2026, 0, 1)), estimateText({ score: 80, low: 70, high: 90 } as never), zipText(['94301', '94303'])];
    expect(text()).toEqual(['列表', '红牌，关停', '88 分', '2025年12月3日', '≈80（70–90）', '邮编 94301、94303']);
    setLang('en');
    expect(text()).toEqual(['List', 'Red, closed', 'Score 88', 'Dec 3, 2025', '≈80 (70–90)', 'ZIP 94301, 94303']);
  });
});
