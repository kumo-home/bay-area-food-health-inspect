/** Inspector notes: Segment by [CA], [COS], [SA] tags, then identify key terms. Add color only; keep
 * original text unchanged. */
export type SectionKind = 'found' | 'required' | 'corrected' | 'interim';
export interface Section { kind: SectionKind; text: string }
/** "issue" is a found issue, "measure" is the measured value and timestamp */
export type Tone = 'issue' | 'measure';
export interface Part { text: string; tone?: Tone }

const MARKER = /(?:\[\s*|\b(?=[A-Za-z ]{2,24}\]))(?:(CA|Corrective Actions?)|(COS|Corrected On[- ]?Site)|(SA|Suitable Alternatives?))\s*\]\s*:?|\n\s*(?=\d{1,2}[.)]\s)/gi;

export function sections(text: string): Section[] {
  const out: Section[] = [];
  let kind: SectionKind = 'found';
  let from = 0;
  const push = (to: number) => {
    const part = text.slice(from, to).trim();
    const last = out.at(-1);
    if (!part) return;
    if (last?.kind === kind) last.text += `\n${part}`;
    else out.push({ kind, text: part });
  };
  for (const m of text.matchAll(MARKER)) {
    push(m.index);
    from = m.index + m[0].length;
    if (m[1]) kind = 'required';
    else if (m[2]) kind = 'corrected';
    else if (m[3]) kind = 'interim';
    // The line-numbered entry is the next finding.
    else kind = 'found';
  }
  push(text.length);
  return out;
}

const SUPPLY = String.raw`(?:(?:hand|liquid|single[- ]use|sanitary|disposable|dispensed|paper)\s+)*(?:(?:(?:chlorine|quat\w*|sanitizer|sanitizing|chemical|appropriate|applicable)\s+)*test strips?|soap|(?:paper\s+|hand\s+)?towels?|(?:hot|warm)(?:\s+(?:and|or|or\s+cold|and\s+cold))?\s+(?:running\s+)?water|running water|(?:sanitizers?|sanitizing solution|chlorine)(?!\s+(?:test|bucket|spray|bottle))|thermometers?|hair restraints?|food handler (?:cards?|certificates?)|food safety certificates?)`;
const SUPPLIES = String.raw`${SUPPLY}(?:(?:\s*,\s*(?:and\s+|or\s+)?|\s+(?:and|or|nor)\s+|\s*(?:/|&)\s*)(?:no\s+)?${SUPPLY})*`;
const PEST = String.raw`(?:(?:live|dead|adult|nymph|fruit|drain|house|german|rodent|mouse|rat|cockroach|roach|fly)\s+)*(?:cockroach(?:es)?|roach(?:es)?|rodents?|rats?|mouse|mice|droppings?|fly|flies|ants?|gnats?|weevils?|vermin(?!:))\b(?![- ]*(?:sticky|traps?|strips?|swatters?|paper|baits?|proof|control|screens?|fans?|zappers?|sprays?|killers?|lights?|glue))`;

const ISSUES: RegExp[] = [
  new RegExp(String.raw`\b${PEST}`, 'gi'),
  new RegExp(String.raw`\b(?:lack(?:s|ed|ing)?(?:\s+of)?|missing|without|no)\s+(?:(?:any|adequate|measurable|detectable|available|accurate)\s+)*${SUPPLIES}\b`, 'gi'),
  new RegExp(String.raw`\b${SUPPLIES}\s+(?:dispensers?\s+)?(?:(?:is|are|was|were)\s+)?(?:observed\s+)?(?:(?:to be\s+)?(?:(?:not|could not be)\s+(?:readily\s+)?(?:available|provided|supplied|stocked)|unavailable|missing|empty))\b`, 'gi'),
  /\b(?:raw\s+)?sewage(?:\s+(?:back(?:ing)?[- ]?up|overflow|leak))?\b/gi,
  /\b(?:water\s+)?leak(?:s|ing|ed|age)?\b/gi,
  /\b(?:black\s+|pink\s+)?mold(?:[- ]like)?(?:\s+(?:growth|substances?|residue|grime|slime|build[- ]?up|accumulation))?\b/gi,
  /\brepeat(?:ed)?\s+(?:\w+\s+)?violations?\b/gi,
];
/** Say 'no' or 'possibly' — that's not a finding. */
const NOT_SEEN = /\b(?:no|not|none|without|free of|never|absence|denie[sd]|prevent\w*|avoid\w*|entry|entrance|enter|allow\w*|against|harbor\w*|attract\w*|potential\w*|possible|may|could|eliminat\w*|exterminat\w*)\b(?:(?!\b(?:but|however|although)\b)[^;]){0,60}$/i;
/** Don't list rules as violations; don't confuse standards with actual findings. */
const RULE = /\b(?:shall|must|should|ensure|required to|needs? to be)\b/i;

const NUM = String.raw`\d{1,3}(?:\.\d+)?`;
const DEG = String.raw`\s*(?:°|º|˚|\*|o(?=F)|deg(?:rees?)?\.?)?\s*`;
const TEMPERATURE = new RegExp(String.raw`(?<![\d.])(${NUM})(?:${DEG}F?\s*(?:-|–|to|and)\s*(${NUM}))?${DEG}F(?:ahrenheit)?\b`, 'gi');
const PPM = /(?<![\d.,])(?:0|zero)\s*ppm\b/gi;
const TIME = /(?<![\w.])(?:\d+(?:\.\d+)?|one|two|three|four|five|six|several)\+?(?:\s*(?:-|–|to)\s*\d+(?:\.\d+)?)?\s*(?:(?:hours?|hrs?)(?:\s*(?:and\s*)?\d+(?:\s*(?:-|–|to)\s*\d+)?\s*(?:minutes?|mins?))?|days?)\b(?!\s+notice)|\b(?:overnight|last night|yesterday|the (?:day|night) before|previous (?:day|night))/gi;
const LIMIT = /\b(?:within|every|under|in|after|max(?:imum)?(?: of)?|up to|least|exceed(?:s|ed|ing)?|than|for the|next)\s*$/i;

/** Chilled: below 41°F, hot held: above 135°F. Water temp: not marked if 100°F or above. */
function offLimits(m: RegExpMatchArray, before: string): boolean {
  const water = /\b(?:water|faucet|rinse|sinks?|dish ?washer|dish ?machine|ware ?wash\w*)\b/i.test(before);
  return [m[1], m[2]].some((n) => n != null && Number(n) > 41 && Number(n) < (water ? 100 : 135));
}

export function highlight(text: string): Part[] {
  const hits: { from: number; to: number; tone: Tone }[] = [];
  const add = (from: number, to: number, tone: Tone) => { if (!hits.some((h) => from < h.to && to > h.from)) hits.push({ from, to, tone }); };
  const seen = new Set<string>();
  // Decimal and 'deg.' should not be split.
  for (const s of text.matchAll(/(?:[^.!?\n]|[.!?](?!\s|$))+/g)) {
    const line = s[0];
    if (RULE.test(line)) continue;
    const at = (m: RegExpMatchArray, tone: Tone) => add(s.index + m.index!, s.index + m.index! + m[0].length, tone);
    for (const re of ISSUES) for (const m of line.matchAll(re)) {
      // Same term only once; after 'rodent droppings' is used, just say 'droppings' thereafter.
      const key = m[0].toLowerCase().replace(/e?s$/, '');
      if ([...seen].some((k) => k.endsWith(key)) || NOT_SEEN.test(line.slice(0, m.index))) continue;
      seen.add(key);
      at(m, 'issue');
    }
    for (const m of line.matchAll(TEMPERATURE)) if (offLimits(m, line.slice(0, m.index))) at(m, 'measure');
    for (const m of line.matchAll(PPM)) at(m, 'measure');
    for (const m of line.matchAll(TIME)) if (!LIMIT.test(line.slice(0, m.index))) at(m, 'measure');
  }
  const parts: Part[] = [];
  let from = 0;
  for (const h of hits.sort((a, b) => a.from - b.from)) {
    if (h.from > from) parts.push({ text: text.slice(from, h.from) });
    parts.push({ text: text.slice(h.from, h.to), tone: h.tone });
    from = h.to;
  }
  if (from < text.length) parts.push({ text: text.slice(from) });
  return parts;
}
