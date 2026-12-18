import { describe, expect, it } from 'vitest';
import {
  applyOperation,
  cooldownRemainingSeconds,
  formatSentence,
  parseSentence,
  validateWord,
} from '../../src/domain/tokens.js';

describe('word validation', () => {
  it('accepts ASCII letters and canonicalizes to uppercase', () => {
    expect(validateWord('echo')).toBe('ECHO');
    expect(validateWord('AbCdEf')).toBe('ABCDEF');
  });

  it.each(['', 'two words', 'hello!', 'h3llo', 'café', '😀', 'A'.repeat(33)])(
    'rejects invalid word %j',
    (word) => {
      expect(() => validateWord(word)).toThrow();
    },
  );

  it('rejects non-string and padded input', () => {
    expect(() => validateWord(null)).toThrow();
    expect(() => validateWord(' WORD')).toThrow();
    expect(() => validateWord('WORD ')).toThrow();
  });
});

describe('starting sentence parsing', () => {
  it('normalizes case and whitespace around the sentence', () => {
    expect(parseSentence('  the quick brown fox  ')).toEqual(['THE', 'QUICK', 'BROWN', 'FOX']);
  });

  it('rejects empty, multi-space, newline, punctuation, and out-of-range input', () => {
    expect(() => parseSentence('')).toThrow();
    expect(() => parseSentence('TWO  SPACES')).toThrow();
    expect(() => parseSentence('LINE\nBREAK')).toThrow();
    expect(() => parseSentence('HELLO, WORLD')).toThrow();
    expect(() => parseSentence('WORD '.repeat(51).trim())).toThrow();
  });

  it('accepts exactly 50 words', () => {
    const words = parseSentence(Array.from({ length: 50 }, () => 'ECHO').join(' '));
    expect(words).toHaveLength(50);
  });

  it('formats with single spaces', () => {
    expect(formatSentence(['A', 'B', 'C'])).toBe('A B C');
  });
});

describe('edit operations', () => {
  const base = ['THE', 'QUICK', 'BROWN', 'FOX'];

  it('replaces at a valid index', () => {
    const result = applyOperation(base, 'replace', 1, 'slow');
    expect(result.words).toEqual(['THE', 'SLOW', 'BROWN', 'FOX']);
    expect(result.position).toBe(1);
    expect(result.oldWord).toBe('QUICK');
    expect(result.newWord).toBe('SLOW');
  });

  it('rejects a replace no-op', () => {
    expect(() => applyOperation(base, 'replace', 1, 'QUICK')).toThrow(/already/i);
  });

  it('inserts at start, middle, and end', () => {
    expect(applyOperation(base, 'insert', 0, 'SO').words).toEqual(['SO', 'THE', 'QUICK', 'BROWN', 'FOX']);
    expect(applyOperation(base, 'insert', 2, 'AND').words).toEqual([
      'THE',
      'QUICK',
      'AND',
      'BROWN',
      'FOX',
    ]);
    expect(applyOperation(base, 'insert', 4, 'END').words).toEqual([
      'THE',
      'QUICK',
      'BROWN',
      'FOX',
      'END',
    ]);
  });

  it('deletes at a valid index', () => {
    expect(applyOperation(base, 'delete', 0).words).toEqual(['QUICK', 'BROWN', 'FOX']);
  });

  it('rejects delete when only one word remains', () => {
    expect(() => applyOperation(['SOLO'], 'delete', 0)).toThrow(/at least one/i);
  });

  it('rejects out-of-range indices', () => {
    expect(() => applyOperation(base, 'replace', 4, 'X')).toThrow();
    expect(() => applyOperation(base, 'replace', -1, 'X')).toThrow();
    expect(() => applyOperation(base, 'insert', 5, 'X')).toThrow();
    expect(() => applyOperation(base, 'insert', -1, 'X')).toThrow();
    expect(() => applyOperation(base, 'delete', 4)).toThrow();
  });

  it('rejects an insert that would exceed 50 words', () => {
    const fifty = Array.from({ length: 50 }, () => 'ECHO');
    expect(() => applyOperation(fifty, 'insert', 0, 'MORE')).toThrow(/50/);
  });

  it('rejects multiword and punctuated replacements', () => {
    expect(() => applyOperation(base, 'replace', 0, 'TWO WORDS')).toThrow();
    expect(() => applyOperation(base, 'replace', 0, 'NOPE!')).toThrow();
  });
});

describe('cooldown math', () => {
  const now = Date.parse('2026-11-26T12:00:00.000Z');

  it('returns zero with no previous edit or a zero cooldown', () => {
    expect(cooldownRemainingSeconds(null, 300, now)).toBe(0);
    expect(cooldownRemainingSeconds('2026-11-26T11:59:59.000Z', 0, now)).toBe(0);
  });

  it('counts down and floors at zero', () => {
    expect(cooldownRemainingSeconds('2026-11-26T11:58:00.000Z', 300, now)).toBe(180);
    expect(cooldownRemainingSeconds('2026-11-26T11:50:00.000Z', 300, now)).toBe(0);
  });

  it('handles invalid timestamps safely', () => {
    expect(cooldownRemainingSeconds('not-a-date', 300, now)).toBe(0);
  });
});
