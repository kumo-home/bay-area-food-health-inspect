import { describe, expect, it } from 'vitest';
import type { Violation } from './types';
import { zhTitle, zhType } from './violations';

const v = (x: Partial<Violation>) => ({ code: null, description: null, critical: null, comment: null, ...x }) as Violation;

describe('violation titles in Chinese', () => {
  it('uses the fixed title of a Santa Clara code', () => {
    const r = zhTitle(v({ code: 'K07', description: 'Some new wording' }));
    expect(r).toMatch(/^[\u4e00-\u9fff]/);
    expect(r).not.toContain('类别：');
  });
  it('marks a category as not being a translation of the sentence', () => {
    expect(zhTitle(v({ description: 'A sentence nobody has seen', form_item: { item: 7, title: 'Proper hot and cold holding' } }))).toMatch(/^类别：/);
  });
  it('leaves unknown text alone', () => {
    expect(zhTitle(v({ description: 'A sentence nobody has seen' }))).toBeNull();
    expect(zhType('Something Else')).toBe('Something Else');
    expect(zhType('Routine Inspection')).toBe('例行检查');
  });
});
