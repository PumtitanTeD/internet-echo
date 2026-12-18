import { Fragment } from 'react';
import type { LastChange } from '../types';

interface EchoSentenceProps {
  words: string[];
  version: number;
  interactive: boolean;
  lastChange: LastChange | null;
  onEditWord: (index: number) => void;
  onInsertAt: (index: number) => void;
  selectedIndex?: number | null;
}

export function EchoSentence({
  words,
  version,
  interactive,
  lastChange,
  onEditWord,
  onInsertAt,
  selectedIndex = null,
}: EchoSentenceProps) {
  if (words.length === 0) {
    return (
      <p className="sentence sentence--empty">
        <span className="sentence__placeholder">AWAITING TRANSMISSION</span>
      </p>
    );
  }

  const changedIndex =
    lastChange && lastChange.version === version
      ? lastChange.position !== null && lastChange.position < words.length
        ? lastChange.position
        : null
      : null;

  return (
    <div
      className="sentence"
      role="group"
      aria-label={`The shared sentence, version ${version}: ${words.join(' ')}`}
    >
      <button
        type="button"
        className="sentence-gap sentence-gap--start"
        tabIndex={-1}
        aria-hidden="true"
        onClick={() => interactive && onInsertAt(0)}
        disabled={!interactive}
        title="Insert at the beginning"
      >
        +
      </button>
      {words.map((word, index) => (
        <Fragment key={`${version}-${index}`}>
          <button
            type="button"
            className={`sentence-word ${changedIndex === index ? 'is-changed' : ''} ${
              selectedIndex === index ? 'is-selected' : ''
            }`}
            onClick={() => interactive && onEditWord(index)}
            disabled={!interactive}
            data-index={index}
            aria-label={`Word ${index + 1} of ${words.length}: ${word}${
              interactive ? '. Activate to edit.' : ''
            }`}
            title={interactive ? `Edit word ${index + 1}` : word}
          >
            {word}
          </button>
          <button
            type="button"
            className="sentence-gap"
            tabIndex={-1}
            aria-hidden="true"
            onClick={() => interactive && onInsertAt(index + 1)}
            disabled={!interactive}
            title={`Insert after ${word}`}
          >
            +
          </button>
        </Fragment>
      ))}
    </div>
  );
}
