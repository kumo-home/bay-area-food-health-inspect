import { expect, it } from 'vitest';
import { droppedFiles } from './import';

const file = (name: string) => ({ isFile: true, isDirectory: false, name, file: (ok: (f: File) => void) => ok(new File(['x'], name)) });
const folder = (name: string, inside: object[]) => ({ isFile: false, isDirectory: true, name, createReader: () => { const left = [...inside]; return { readEntries: (ok: (e: object[]) => void) => ok(left.splice(0, 2)) }; } });
const drop = (entries: object[], files: File[] = []) => ({ files, items: entries.map((e) => ({ webkitGetAsEntry: () => e })) }) as unknown as DataTransfer;

it('拖进来的是文件夹，就把里面的 CSV、JSON、zip 都拿出来', async () => {
  const names = (await droppedFiles(drop([folder('Takeout', [file('archive_browser.html'), folder('Saved', [file('a.csv'), file('b.csv'), file('c.csv')]), file('x.png')])]))).map((f) => f.name);
  expect(names).toEqual(['a.csv', 'b.csv', 'c.csv']);
});
it('只有文件时原样返回，扩展名不对的也交给后面报错', async () => {
  const f = new File(['x'], 'x.txt');
  expect(await droppedFiles(drop([file('x.txt')], [f]))).toEqual([f]);
});
