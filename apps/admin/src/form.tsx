import { type InputHTMLAttributes, type ReactNode, useId, useState } from 'react';
import { ApiError } from './api.ts';
import t from './i18n/es.json';

export function errorText(error: unknown): string {
  const code = error instanceof ApiError ? error.code : 'UNKNOWN';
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

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  name: string;
  hint?: string;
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

interface FormProps {
  label: string;
  submit: string;
  className?: string;
  onSubmit: (values: Record<string, string>, form: HTMLFormElement) => Promise<void>;
  children: ReactNode;
}
export function Form({ label, submit, className = 'form', onSubmit, children }: FormProps) {
  const { busy, error, run } = useAction();
  return (
    <form
      className={className}
      aria-label={label}
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const values = Object.fromEntries(new FormData(form)) as Record<string, string>;
        run(() => onSubmit(values, form));
      }}
    >
      {children}
      <ErrorMessage>{error}</ErrorMessage>
      <button type="submit" disabled={busy}>
        {submit}
      </button>
    </form>
  );
}
