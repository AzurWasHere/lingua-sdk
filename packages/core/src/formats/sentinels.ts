import { LinguaError } from "../errors";

export interface Tokenizer {
  token(original: string): string;
  originals: string[];
}

/**
 * Sentinel tokens are `[[0]]`, `[[1]]`, …: digits between double brackets. They are not a word
 * or acronym in any language, so no engine translates or transliterates them (`LNG0` came back
 * from LibreTranslate as `GNL0`), and the brackets keep a token apart from neighbouring words.
 */
export function createTokenizer(): Tokenizer {
  const originals: string[] = [];
  return {
    originals,
    token(original) {
      originals.push(original);
      return `[[${originals.length - 1}]]`;
    },
  };
}

const OPEN = "[\\[\\uFF3B]";
const CLOSE = "[\\]\\uFF3D]";
/** Whitespace and the bidi marks (LRM, RLM, ALM) engines insert around tokens in RTL text. */
const GAP = "[\\s\\u200E\\u200F\\u061C]*";
/** ASCII, fullwidth, Arabic-Indic and Extended Arabic-Indic digits. */
const DIGITS = "[0-9\\uFF10-\\uFF19\\u0660-\\u0669\\u06F0-\\u06F9]+";

/**
 * Matches a token as engines return it: fullwidth brackets or digits (`ja`, `zh`), Arabic-Indic
 * digits and bidi marks (`ar`, `fa`), inner spaces, or one bracket dropped on one side.
 * A single-bracketed number (`[1]`) is never a token: it is ordinary text, including a plural
 * example number placed between brackets (`[#]` → `[1]`). Literal text that matches is
 * protected as a token of its own, so a match is never ambiguous.
 */
export const TOKEN_PATTERN = new RegExp(
  `(?=${OPEN}${GAP}${OPEN}|${OPEN}${GAP}${DIGITS}${GAP}${CLOSE}${GAP}${CLOSE})` +
    `${OPEN}(?:${GAP}${OPEN})?${GAP}(${DIGITS})${GAP}${CLOSE}(?:${GAP}${CLOSE})?`,
  "g",
);

const ONLY_TOKENS = new RegExp(`^\\s*(?:${TOKEN_PATTERN.source}\\s*)*$`);

/** True when the text holds nothing to translate: only tokens and whitespace. */
export function isTokensOnly(text: string): boolean {
  return ONLY_TOKENS.test(text);
}

const DIGIT_ZEROS = [0x30, 0xff10, 0x0660, 0x06f0];

function asciiDigits(digits: string): string {
  return [...digits]
    .map((char) => {
      const code = char.charCodeAt(0);
      const zero = DIGIT_ZEROS.find((start) => code >= start && code <= start + 9) ?? 0x30;
      return String(code - zero);
    })
    .join("");
}

const OPENERS = new RegExp(OPEN, "g");
const CLOSERS = new RegExp(CLOSE, "g");

/**
 * True when the translation holds more opening or closing brackets outside tokens than the
 * segment sent. Engines add brackets around tokens (`[[[0]]]]`); a tolerant match restores the
 * token but would leave the extra bracket in the message.
 */
function hasStrayBrackets(translated: string, sent: string): boolean {
  const outside = (text: string) => text.replace(TOKEN_PATTERN, "");
  const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;
  const [got, want] = [outside(translated), outside(sent)];
  return count(got, OPENERS) > count(want, OPENERS) || count(got, CLOSERS) > count(want, CLOSERS);
}

/**
 * `ok` is true only when every original appears exactly once, no unknown token remains, and the
 * translation adds no bracket that the segment `sent` did not hold outside its tokens.
 */
export function restoreTokens(
  text: string,
  originals: string[],
  sent: string,
): { text: string; ok: boolean } {
  const seen = originals.map(() => 0);
  let ok = true;
  const restored = text.replace(TOKEN_PATTERN, (match, digits: string) => {
    const index = asciiDigits(digits);
    const original = originals[Number(index)];
    if (original === undefined || (index !== "0" && index.startsWith("0"))) {
      ok = false;
      return match;
    }
    seen[Number(index)] = (seen[Number(index)] ?? 0) + 1;
    return original;
  });
  const complete = seen.every((count) => count === 1);
  return { text: restored, ok: ok && complete && !hasStrayBrackets(text, sent) };
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&");

/**
 * Replaces each term occurrence (case-sensitive, longest first) with a token. Literal text that
 * looks like a token (`[1]`, `[[2]]`) is tokenized too, so restore never mistakes it for one.
 */
export function protectTerms(
  text: string,
  terms: string[],
  tokenizer: Pick<Tokenizer, "token">,
): string {
  const sorted = terms.filter((term) => term !== "").sort((a, b) => b.length - a.length);
  const pattern = [...sorted.map(escapeRegExp), TOKEN_PATTERN.source].join("|");
  return text.replace(new RegExp(pattern, "g"), (match) => tokenizer.token(match));
}

const CATEGORY_ORDER = ["zero", "one", "two", "few", "many", "other"];

export function pluralCategories(
  locale: string,
  type: "cardinal" | "ordinal" = "cardinal",
): string[] {
  const categories: string[] = new Intl.PluralRules(locale, { type }).resolvedOptions()
    .pluralCategories;
  return CATEGORY_ORDER.filter((category) => categories.includes(category));
}

// Positive numbers first so "other" reads naturally (en: 2, en ordinal: 4, ru: 1.5); 0 and 0.5 only as a last resort.
const CANDIDATES = [
  ...Array.from({ length: 1000 }, (_, i) => i + 1),
  0,
  ...Array.from({ length: 100 }, (_, i) => i + 1.5),
  0.5,
];
const examples = new Map<string, Map<string, number>>();

export function exampleNumber(
  locale: string,
  category: string,
  type: "cardinal" | "ordinal" = "cardinal",
): number {
  const key = `${locale}|${type}`;
  let byCategory = examples.get(key);
  if (!byCategory) {
    const rules = new Intl.PluralRules(locale, { type });
    byCategory = CANDIDATES.reduce((map, n) => {
      const selected = rules.select(n);
      if (!map.has(selected)) map.set(selected, n);
      return map;
    }, new Map<string, number>());
    examples.set(key, byCategory);
  }
  const n = byCategory.get(category);
  if (n === undefined) {
    throw new LinguaError(
      `No example number for plural category "${category}" (${type}) in locale "${locale}".`,
      "plural",
    );
  }
  return n;
}

/** Replaces exactly one standalone occurrence of `n` (not part of a longer number or a token). */
export function swapExampleNumber(
  text: string,
  n: number,
  replacement: string,
): { text: string; ok: boolean } {
  const pattern = new RegExp(
    `(?<!\\d|\\d[.,]|${OPEN}${GAP}${OPEN}${GAP})${escapeRegExp(String(n))}(?!\\d|[.,]\\d)`,
    "g",
  );
  const count = text.match(pattern)?.length ?? 0;
  if (count !== 1) return { text, ok: false };
  return { text: text.replace(pattern, () => replacement), ok: true };
}
