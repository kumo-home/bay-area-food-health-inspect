import { describe, expect, it } from 'vitest';
import { shareUrl } from './url';

describe('shareUrl', () => {
  it('keeps the official id readable and survives a round trip', () => {
    expect(shareUrl('scc:PR0300002', 'https://x.test')).toBe('https://x.test/sf-bay-area/?shop=scc:PR0300002');
    expect(new URL(shareUrl('sf:A&B 1', 'https://x.test')).searchParams.get('shop')).toBe('sf:A&B 1');
  });
  it('never shares a local address', () => {
    expect(shareUrl('scc:A')).toMatch(/^https:\/\/food\./);
  });
});
