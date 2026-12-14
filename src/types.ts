/** An opaque sRGB color with integer channels from 0 to 255. */
export type RGB = { r: number; g: number; b: number };

/** WCAG conformance level for the contrast check. */
export type Level = 'AA' | 'AAA';

/** WCAG text size category ("large" is at least 18pt, or 14pt bold). */
export type TextSize = 'normal' | 'large';
