import type { RGB } from './types.js';

/** Thrown when a color string is not a strict opaque sRGB hex value. */
export class HexParseError extends Error {
  /** The raw value that failed to parse. */
  readonly input: string;

  constructor(input: string, reason: string) {
    super(`Invalid color ${JSON.stringify(input)}: ${reason}`);
    this.name = 'HexParseError';
    this.input = input;
  }
}

const SHORT = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i;
const LONG = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;

/**
 * Parse a strict opaque sRGB hex color: `#RGB` or `#RRGGBB`, case-insensitive,
 * with surrounding whitespace trimmed. Alpha (`#RGBA`, `#RRGGBBAA`), named
 * colors, `rgb()` and anything else are rejected rather than guessed.
 */
export function parseHex(input: string): RGB {
  if (typeof input !== 'string') {
    throw new HexParseError(String(input), 'expected a string');
  }
  const value = input.trim();
  if (!value.startsWith('#')) {
    throw new HexParseError(input, 'expected a value starting with "#", like #1a2b3c');
  }
  const short = SHORT.exec(value);
  if (short) {
    const [r, g, b] = short.slice(1).map((d) => parseInt(d + d, 16)) as [number, number, number];
    return { r, g, b };
  }
  const long = LONG.exec(value);
  if (long) {
    const [r, g, b] = long.slice(1).map((d) => parseInt(d, 16)) as [number, number, number];
    return { r, g, b };
  }
  const digits = value.length - 1;
  if ((digits === 4 || digits === 8) && /^#[0-9a-f]+$/i.test(value)) {
    throw new HexParseError(input, 'alpha transparency is not supported; use an opaque #RGB or #RRGGBB color');
  }
  throw new HexParseError(input, 'expected #RGB or #RRGGBB with hex digits 0-9 and a-f');
}

function assertChannel(name: string, value: number): void {
  if (!Number.isInteger(value) || value < 0 || value > 255) {
    throw new RangeError(`Channel ${name} must be an integer from 0 to 255, got ${value}`);
  }
}

/** Format an RGB color as lowercase `#rrggbb`. Throws RangeError on invalid channels. */
export function formatHex(rgb: RGB): string {
  assertChannel('r', rgb.r);
  assertChannel('g', rgb.g);
  assertChannel('b', rgb.b);
  return `#${[rgb.r, rgb.g, rgb.b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

/** Normalize any accepted hex input to lowercase `#rrggbb`. */
export function normalizeHex(input: string): string {
  return formatHex(parseHex(input));
}
