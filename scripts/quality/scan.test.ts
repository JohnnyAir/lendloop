import { describe, expect, test } from 'vitest';
import type { ReadResult } from './scan.ts';
import { MAX_BYTES, UNREADABLE, scanSource } from './scan.ts';

const FAKE_RANDOM = 'f3Kd9Qp2Zx7Lm4Vb8Nc1Rt6Y';

const createSource = (files: Readonly<Record<string, ReadResult>>) => ({
  list: () => Object.keys(files),
  read: (file: string) => files[file],
});

describe('scanSource', () => {
  test('given the source reader returns a secret, should report it from that content', () => {
    const actual = scanSource(createSource({ 'a.env': Buffer.from(`\nAPI_KEY=${FAKE_RANDOM}`) }));
    const expected = ['a.env:2 high-entropy-assignment'];

    expect(actual).toEqual(expected);
  });

  test('given clean content, should report nothing', () => {
    const actual = scanSource(createSource({ 'a.ts': Buffer.from('const a = 1;') }));
    const expected: readonly string[] = [];

    expect(actual).toEqual(expected);
  });

  test('given nothing to read, should skip the file', () => {
    const actual = scanSource(createSource({ 'gone.ts': undefined }));
    const expected: readonly string[] = [];

    expect(actual).toEqual(expected);
  });

  test('given an unreadable file, should fail closed', () => {
    const actual = scanSource(createSource({ 'a.ts': UNREADABLE }));
    const expected = ['a.ts could not be read; the scan fails closed'];

    expect(actual).toEqual(expected);
  });

  test('given a file over the size limit, should report it instead of skipping silently', () => {
    const actual = scanSource(createSource({ 'big.json': Buffer.alloc(MAX_BYTES + 1) }));
    const expected = [
      `big.json is larger than ${String(MAX_BYTES)} bytes; split it or review it by hand`,
    ];

    expect(actual).toEqual(expected);
  });
});
