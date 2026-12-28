import type { HistoricalDate } from '@histograph/domain';
import { useId } from 'react';
import { YearField } from './form.tsx';
import t from './i18n/es.json';

interface Props {
  label: string;
  value: HistoricalDate;
  onChange: (date: HistoricalDate) => void;
}
/** A year and, if the source says them, its month and its day. */
export function DateField({ label, value, onChange }: Props) {
  const id = useId();
  const { month, day } = value;
  return (
    <fieldset>
      <legend>{label}</legend>
      <div className="pair">
        <YearField
          label={t.dateYear}
          value={value.year}
          onChange={(year) => onChange({ ...value, year })}
        />
        <label className="field">
          {t.dateMonth}
          <select
            value={month ?? ''}
            onChange={({ target }) =>
              // A day means nothing without its month.
              onChange(
                target.value
                  ? { ...value, month: Number(target.value) }
                  : { ...value, month: null, day: null },
              )
            }
          >
            <option value="">{t.unknownDate}</option>
            {t.months.map((name, i) => (
              <option key={name} value={i + 1}>
                {name}
              </option>
            ))}
          </select>
        </label>
        {month !== null && (
          <div className="field">
            <label htmlFor={id}>{t.dateDay}</label>
            <input
              id={id}
              type="number"
              min={1}
              max={31}
              value={day ?? ''}
              onChange={({ target }) =>
                onChange({ ...value, day: target.value ? Number(target.value) : null })
              }
            />
          </div>
        )}
      </div>
    </fieldset>
  );
}
