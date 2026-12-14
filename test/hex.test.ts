import { describe, expect, it } from 'vitest';
import { HexParseError, formatHex, normalizeHex, parseHex } from '../src/hex.js';

describe('parseHex', () => {
  it.each([
    ['#000', { r: 0, g: 0, b: 0 }],
    ['#fff', { r: 255, g: 255, b: 255 }],
    ['#FFF', { r: 255, g: 255, b: 255 }],
    ['#1a2', { r: 0x11, g: 0xaa, b: 0x22 }],
    ['#1A2b3C', { r: 0x1a, g: 0x2b, b: 0x3c }],
    ['#777777', { r: 119, g: 119, b: 119 }],
    ['  #abcdef\n', { r: 0xab, g: 0xcd, b: 0xef }],
  ])('parses %j', (input, expected) => {
    expect(parseHex(input)).toEqual(expected);
  });

  it.each(['#1234', '#11223344', '#abcd'])('rejects alpha form %j with a clear message', (input) => {
    expect(() => parseHex(input)).toThrow(/alpha transparency is not supported/);
  });

  it.each([
    '',
    '   ',
    '#',
    '#12',
    '#12345',
    '#1234567',
    '#ggg',
    '#12 34 56',
    'fff',
    'ffffff',
    'red',
    'rgb(0, 0, 0)',
    'transparent',
    'linear-gradient(#fff, #000)',
    '##fff',
  ])('rejects %j', (input) => {
    expect(() => parseHex(input)).toThrow(HexParseError);
  });

  it('keeps the raw input on the error', () => {
    try {
      parseHex(' red ');
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(HexParseError);
      expect((error as HexParseError).input).toBe(' red ');
      expect((error as HexParseError).name).toBe('HexParseError');
    }
  });

  it('rejects non-string input at runtime', () => {
    expect(() => parseHex(42 as unknown as string)).toThrow(/expected a string/);
  });
});

describe('formatHex', () => {
  it('formats lowercase six-digit hex', () => {
    expect(formatHex({ r: 0, g: 10, b: 255 })).toBe('#000aff');
  });

  it.each([
    { r: -1, g: 0, b: 0 },
    { r: 0, g: 256, b: 0 },
    { r: 0, g: 0, b: 1.5 },
    { r: Number.NaN, g: 0, b: 0 },
  ])('rejects invalid channels %j', (rgb) => {
    expect(() => formatHex(rgb)).toThrow(RangeError);
  });

  it('round-trips every channel value', () => {
    for (let v = 0; v <= 255; v++) {
      const rgb = { r: v, g: 255 - v, b: (v * 7) % 256 };
      expect(parseHex(formatHex(rgb))).toEqual(rgb);
    }
  });
});

describe('normalizeHex', () => {
  it.each([
    ['#ABC', '#aabbcc'],
    [' #A1B2C3 ', '#a1b2c3'],
  ])('normalizes %j to %j', (input, expected) => {
    expect(normalizeHex(input)).toBe(expected);
  });
});
