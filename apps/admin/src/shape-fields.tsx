import { readShape, type Shape } from '@histograph/map/editor';
import { useState } from 'react';
import { ErrorMessage } from './form.tsx';
import t from './i18n/es.json';

interface Props {
  /** All that has been drawn, to go back. The last one is the one that counts. */
  shapes: (Shape | null)[];
  onShapes: (shapes: (Shape | null)[]) => void;
  error: string;
}
/** What can be done with a shape besides drawing it on the map. */
export function ShapeFields({ shapes, onShapes, error }: Props) {
  const shape = shapes.at(-1);
  return (
    <>
      <div className="actions">
        <button
          type="button"
          className="secondary"
          disabled={shapes.length < 2}
          onClick={() => onShapes(shapes.slice(0, -1))}
        >
          {t.undo}
        </button>
        <button
          type="button"
          className="secondary"
          disabled={!shape}
          onClick={() => onShapes([...shapes, null])}
        >
          {t.clear}
        </button>
      </div>
      <p role="status">{shape ? t.drawn : t.notDrawn}</p>
      <ErrorMessage>{error}</ErrorMessage>
      <PasteGeojson
        read={readShape}
        onPaste={(pasted) => onShapes([...shapes, pasted])}
        wrong={t.wrongGeojson}
      />
    </>
  );
}

interface PasteProps<Drawing> {
  /** Null if the text has none. */
  read: (text: string) => Drawing | null;
  onPaste: (drawing: Drawing) => void;
  /** What to say then. */
  wrong: string;
}
/** For whoever has the borders or the lines in a file, or cannot draw with a pointer. */
export function PasteGeojson<Drawing>({ read, onPaste, wrong: message }: PasteProps<Drawing>) {
  const [text, setText] = useState('');
  const [wrong, setWrong] = useState(false);
  return (
    <details>
      <summary>{t.pasteTitle}</summary>
      <label className="field">
        {t.geojson}
        <textarea
          rows={4}
          spellCheck={false}
          value={text}
          onChange={({ target }) => setText(target.value)}
        />
      </label>
      <ErrorMessage>{wrong ? message : ''}</ErrorMessage>
      <button
        type="button"
        className="secondary"
        onClick={() => {
          const drawing = read(text);
          setWrong(!drawing);
          if (!drawing) return;
          onPaste(drawing);
          setText('');
        }}
      >
        {t.paste}
      </button>
    </details>
  );
}
