import { describe, expect, it } from 'vitest';
import { googleLink, spellOut } from './translate';

describe('text handed to a translator', () => {
  it('spells out inspector shorthand', () => {
    expect(spellOut("PHF's at 50F.\n[CA] Keep PHF cold.\n[COS] PIC moved it. See VC&D report.")).toBe(
      'potentially hazardous foods at 50F.\nCorrective action: Keep potentially hazardous food cold.\nCorrected on site: person in charge moved it. See voluntary condemnation and destruction report.',
    );
  });
  it('leaves no Chinese marker in the English', () => {
    expect(spellOut('Emailed to [邮箱已隐藏].')).toBe('Emailed to [email hidden].');
  });
  it('keeps symbols in the link and stays under the Google limit', () => {
    const text = (s: string) => new URL(googleLink(s)).searchParams.get('text');
    expect(text('1/4" gap & 41°F #3')).toBe('1/4" gap & 41°F #3');
    expect(text('a'.repeat(6000))).toHaveLength(5000);
  });
});
