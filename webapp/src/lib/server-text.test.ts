/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setLang } from './lang';
import { serverText } from './server-text';

const SERVER = import.meta.glob<string>('../../server/*.py', { query: '?raw', import: 'default', eager: true });
const CHINESE = /[\u4e00-\u9fff]/;
/** Terminal-only messages never reach the UI. */
const TERMINAL = /print\(|log\(|help=|description=|SystemExit|sys\.exit|stderr/;

/** Chinese strings from Python code. {variable} replaced with numbers */
function strings(file: string): string[] {
  const code = SERVER[`../../server/${file}`]!.replace(/"""[\s\S]*?"""/g, '""');
  return code.split('\n').filter((l) => !TERMINAL.test(l)).flatMap((l) => [...l.replace(/(^|\s)#.*$/, '').matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]!.replace(/\{[^}]*\}/g, '3'))).filter((s) => CHINESE.test(s));
}

describe('server messages in English', () => {
  beforeEach(() => setLang('en'));
  afterEach(() => setLang('zh'));
  it.each(['server.py', 'cloud.py', 'estimate.py', 'matching.py', 'events.py'])('%s has no message without English', (file) => {
    expect(strings(file).filter((s) => CHINESE.test(serverText(s)))).toEqual([]);
  });
  it('fills in numbers and addresses', () => {
    expect(serverText('找到 2 家同名门店，门牌号都没对上')).toBe('Found 2 places with this name, but none has this street number');
    expect(serverText('Call [邮箱已隐藏] now')).toBe('Call [email hidden] now');
  });
});
