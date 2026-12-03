/** Formats a coordinate for writing back into SVG: at most 3 decimals, no trailing zeros. */
export function formatNumber(value: number): string {
  const rounded = Math.round(value * 1000) / 1000;
  if (Object.is(rounded, -0) || rounded === 0) return '0';
  return String(rounded);
}

const PLAIN_LENGTH = /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)(?:px)?\s*$/i;

/**
 * A length attribute as user units, or null when it uses units the editor cannot convert
 * (%, em, mm, ...) or is not a single number. Missing attributes default to `fallback`.
 */
export function parseUserLength(value: string | undefined, fallback = 0): number | null {
  if (value === undefined) return fallback;
  const match = PLAIN_LENGTH.exec(value);
  return match ? Number(match[1]) : null;
}

/** Parses a whitespace/comma separated number list such as `points`. */
export function parseNumberList(value: string): number[] | null {
  const parts = value
    .trim()
    .split(/[\s,]+/)
    .filter(Boolean);
  const nums = parts.map(Number);
  return nums.every(Number.isFinite) ? nums : null;
}
