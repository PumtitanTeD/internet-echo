import { ApiError, validationError } from './errors.js';

export const MIN_WORDS = 1;
export const MAX_WORDS = 50;
export const MAX_WORD_LENGTH = 32;
export const MAX_SENTENCE_LENGTH = MAX_WORDS * (MAX_WORD_LENGTH + 1);

export type EditOperation = 'replace' | 'insert' | 'delete';
export type RevisionOperation = EditOperation | 'create' | 'revert' | 'admin_edit';

const WORD_PATTERN = /^[A-Za-z]+$/;

/** Validate and canonicalize one word. Throws ApiError 422 on invalid input. */
export function validateWord(raw: unknown, field = 'word'): string {
  if (typeof raw !== 'string') {
    throw validationError('Word is required', field);
  }
  if (raw.length === 0) {
    throw validationError('Word cannot be empty', field);
  }
  if (raw !== raw.trim()) {
    throw validationError('Word cannot contain surrounding whitespace', field);
  }
  if (!WORD_PATTERN.test(raw)) {
    throw validationError('Use ASCII letters A-Z only (no spaces, digits, or punctuation)', field);
  }
  if (raw.length > MAX_WORD_LENGTH) {
    throw validationError(`Words are limited to ${MAX_WORD_LENGTH} letters`, field);
  }
  return raw.toUpperCase();
}

/** Parse and normalize an admin-entered starting sentence. */
export function parseSentence(raw: unknown, field = 'startingSentence'): string[] {
  if (typeof raw !== 'string') {
    throw validationError('A starting sentence is required', field);
  }
  const text = raw.trim();
  if (!text) {
    throw validationError('The sentence cannot be empty', field);
  }
  if (text.length > MAX_SENTENCE_LENGTH) {
    throw validationError('The sentence is too long', field);
  }
  if (/[\r\n\t]/.test(text)) {
    throw validationError('The sentence must be a single line of words', field);
  }
  const parts = text.split(' ');
  if (parts.some((part) => part.length === 0)) {
    throw validationError('Use exactly one space between words', field);
  }
  if (parts.length < MIN_WORDS || parts.length > MAX_WORDS) {
    throw validationError(`The sentence must contain ${MIN_WORDS}-${MAX_WORDS} words`, field);
  }
  return parts.map((part, index) => validateWord(part, `${field}[${index}]`));
}

export function formatSentence(words: readonly string[]): string {
  return words.join(' ');
}

export function cooldownRemainingSeconds(
  lastEditAt: string | null,
  cooldownSeconds: number,
  nowMs = Date.now(),
): number {
  if (!lastEditAt || cooldownSeconds <= 0) return 0;
  const last = Date.parse(lastEditAt);
  if (!Number.isFinite(last)) return 0;
  const elapsed = Math.floor((nowMs - last) / 1000);
  return Math.max(0, cooldownSeconds - Math.max(0, elapsed));
}

export interface OperationResult {
  words: string[];
  position: number;
  oldWord: string | null;
  newWord: string | null;
}

/**
 * Apply exactly one word operation to a token array.
 * Pure function: all bounds and length rules are enforced here.
 */
export function applyOperation(
  words: readonly string[],
  op: EditOperation,
  rawIndex: unknown,
  rawWord: unknown = null,
): OperationResult {
  const n = words.length;
  if (!Number.isInteger(rawIndex)) {
    throw validationError('Word position must be a whole number', 'index');
  }
  const index = rawIndex as number;
  if (n < MIN_WORDS) {
    throw validationError('The sentence has no words');
  }

  if (op === 'replace') {
    if (index < 0 || index >= n) {
      throw validationError(`Position must be between 0 and ${n - 1}`, 'index');
    }
    const word = validateWord(rawWord);
    if (words[index] === word) {
      throw new ApiError(422, 'NO_OP', 'That word is already in that position', { field: 'word' });
    }
    const next = [...words];
    next[index] = word;
    return { words: next, position: index, oldWord: words[index] ?? null, newWord: word };
  }

  if (op === 'insert') {
    if (index < 0 || index > n) {
      throw validationError(`Insert position must be between 0 and ${n}`, 'index');
    }
    if (n >= MAX_WORDS) {
      throw validationError(`The sentence cannot exceed ${MAX_WORDS} words`);
    }
    const word = validateWord(rawWord);
    const next = [...words.slice(0, index), word, ...words.slice(index)];
    return { words: next, position: index, oldWord: null, newWord: word };
  }

  if (op === 'delete') {
    if (index < 0 || index >= n) {
      throw validationError(`Position must be between 0 and ${n - 1}`, 'index');
    }
    if (n <= MIN_WORDS) {
      throw validationError('The sentence must keep at least one word');
    }
    const next = [...words.slice(0, index), ...words.slice(index + 1)];
    return { words: next, position: index, oldWord: words[index] ?? null, newWord: null };
  }

  throw validationError('Unknown operation', 'op');
}

export function isEditOperation(value: unknown): value is EditOperation {
  return value === 'replace' || value === 'insert' || value === 'delete';
}

export function normalizedSentenceEquals(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((word, index) => word === b[index]);
}
