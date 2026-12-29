import { type Era, toAstronomicalYear, toHistoricalYear } from '@histograph/domain';
import { type InputHTMLAttributes, type ReactNode, useId, useState } from 'react';
import { ApiError } from './api.ts';
import t from './i18n/es.json';

export function errorText(error: unknown): string {
  const { code, column = '' } = error instanceof ApiError ? error : { code: 'UNKNOWN' };
  if (code === 'BAD_INPUT' && column in t.wrongFields) {
    return t.wrongFields[column as keyof typeof t.wrongFields];
  }
  return code in t.errors ? t.errors[code as keyof typeof t.errors] : t.errors.UNKNOWN;
}

/** Runs one action at a time, and keeps what went wrong with the last one. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (problem) {
      setError(errorText(problem));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

export const ErrorMessage = ({ children }: { children: string }) =>
  children ? (
    <p className="message error" role="alert">
      {children}
    </p>
  ) : null;

/** Years are astronomical: 0 is 1 BC. */
export function YearField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (year: number) => void;
}) {
  const id = useId();
  const { year, era } = toHistoricalYear(value);
  /** While someone types, the field can be empty or half written. */
  const [typed, setTyped] = useState<string>();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="year">
        <input
          id={id}
          type="number"
          min={1}
          max={4000}
          required
          value={typed ?? year}
          onBlur={() => setTyped(undefined)}
          onChange={({ target }) => {
            setTyped(target.value);
            const next = Number(target.value);
            if (Number.isInteger(next) && next >= 1 && next <= 4000)
              onChange(toAstronomicalYear({ year: next, era }));
          }}
        />
        <select
          aria-label={`${t.era}: ${label}`}
          value={era}
          onChange={({ target }) =>
            onChange(toAstronomicalYear({ year, era: target.value as Era }))
          }
        >
          <option value="BC">{t.bc}</option>
          <option value="AD">{t.ad}</option>
        </select>
      </div>
    </div>
  );
}

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  name: string;
  hint?: string | undefined;
}
export function Field({ label, hint, ...input }: FieldProps) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        required
        aria-describedby={hint ? `${id}-hint` : undefined}
        autoCapitalize="none"
        {...input}
      />
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  );
}

interface FoldProps {
  title: string;
  /** What is in it, for whoever does not open it. */
  summary?: string | false | null | undefined;
  /** Whether it begins open. Later it is whoever uses it who opens and closes it. */
  open?: boolean;
  children: ReactNode;
}
/** Something that most changes do not need, or that is already filled in. */
export function Fold({ title, summary, open = false, children }: FoldProps) {
  const [startsOpen] = useState(open);
  return (
    <fieldset className="fold" aria-label={title}>
      <details open={startsOpen}>
        <summary>
          <strong>{title}</strong> {summary && <small>{summary}</small>}
        </summary>
        <div className="inside">{children}</div>
      </details>
    </fieldset>
  );
}

interface FormProps {
  label: string;
  submit: string;
  className?: string;
  /** Reading, but not writing. */
  disabled?: boolean;
  /** What to say beside the button, which then stays in sight however long the form is. */
  status?: string;
  onEdit?: () => void;
  onSubmit: (values: Record<string, string>, form: HTMLFormElement) => Promise<void>;
  children: ReactNode;
}
export function Form({
  label,
  submit,
  className = 'form',
  disabled,
  status,
  onEdit,
  onSubmit,
  children,
}: FormProps) {
  const { busy, error, run } = useAction();
  const button = !disabled && (
    <button type="submit" disabled={busy}>
      {submit}
    </button>
  );
  return (
    <form
      className={className}
      aria-label={label}
      onChange={onEdit}
      onInvalidCapture={({ target }) => {
        // The browser cannot show what is wrong with a field that is folded.
        const field = target as HTMLElement;
        for (let fold = field.closest('details'); fold; ) {
          fold.open = true;
          fold = fold.parentElement?.closest('details') ?? null;
        }
      }}
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const values = Object.fromEntries(new FormData(form)) as Record<string, string>;
        run(() => onSubmit(values, form));
      }}
    >
      {children}
      {status === undefined || disabled ? (
        <>
          <ErrorMessage>{error}</ErrorMessage>
          {button}
        </>
      ) : (
        <div className="save">
          <ErrorMessage>{error}</ErrorMessage>
          {button}
          <span role="status">{status}</span>
        </div>
      )}
    </form>
  );
}
