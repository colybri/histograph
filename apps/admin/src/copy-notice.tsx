import { useState } from 'react';
import t from './i18n/es.json';

interface Props {
  title: string;
  hint: string;
  label: string;
  value: string;
}
/** Something that is only shown once, to take it somewhere else. */
export function CopyNotice({ title, hint, label, value }: Props) {
  const [copied, setCopied] = useState(false);
  return (
    <section className="message" aria-label={title}>
      <h2>{title}</h2>
      <p>{hint}</p>
      <div className="link">
        <input
          readOnly
          aria-label={label}
          value={value}
          onFocus={(event) => event.currentTarget.select()}
        />
        <button
          type="button"
          onClick={() =>
            navigator.clipboard.writeText(value).then(
              () => setCopied(true),
              () => {},
            )
          }
        >
          {copied ? t.copied : t.copy}
        </button>
      </div>
    </section>
  );
}
