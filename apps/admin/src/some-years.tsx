import { YearField } from './form.tsx';
import t from './i18n/es.json';

export interface Years {
  from: number;
  to: number;
}

/** Whether these are the years of a part, or it has all the ones of what it is in. */
export const toSome = ({ from, to }: Years, whole: Years): Years | null =>
  from === whole.from && to === whole.to ? null : { from, to };
export const isOut = (years: Years | null, whole: Years): boolean =>
  years !== null && (years.from < whole.from || years.to > whole.to || years.to < years.from);

interface Props {
  /** What the box says: during all of it. */
  label: string;
  /** Nothing for all of them. */
  years: Years | null;
  whole: Years;
  onYears: (years: Years | null) => void;
}
export const SomeYears = ({ label, years, whole, onYears }: Props) => (
  <>
    <label className="choice">
      <input
        type="checkbox"
        checked={!years}
        onChange={({ target }) => onYears(target.checked ? null : whole)}
      />
      {label}
    </label>
    {years && (
      <div className="pair">
        <YearField
          label={t.from}
          value={years.from}
          onChange={(from) => onYears({ ...years, from })}
        />
        <YearField label={t.to} value={years.to} onChange={(to) => onYears({ ...years, to })} />
      </div>
    )}
  </>
);
