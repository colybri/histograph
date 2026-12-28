import {
  type Calendar,
  type HistoricalDate,
  toPostgresDays,
  usualCalendar,
} from '@histograph/domain';
import { useMemo, useState } from 'react';
import { ApiError } from './api.ts';
import { DateField } from './date-field.tsx';
import { Fold } from './form.tsx';
import t from './i18n/es.json';

const CALENDARS = { julian: 'JULIAN', gregorian: 'GREGORIAN' } as const;

/** As the API gives it. */
interface Found {
  first: HistoricalDate;
  last: HistoricalDate;
  approximate: boolean;
  calendar: 'JULIAN' | 'GREGORIAN';
}
/** Without what else the API says of it. */
export const readDate = ({ year, month, day }: HistoricalDate): HistoricalDate => ({
  ...{ year, month, day },
});
const isSame = (a: HistoricalDate, b: HistoricalDate) =>
  a.year === b.year && a.month === b.month && a.day === b.day;

interface Dates {
  first: HistoricalDate;
  /** Nothing if it was over at once. */
  last: HistoricalDate | null;
  approximate: boolean;
  /** Nothing for the one that sources use at that time. */
  calendar: Calendar | null;
}
const readDates = ({ first, last, approximate, calendar }: Found): Dates => ({
  first: readDate(first),
  last: isSame(first, last) ? null : readDate(last),
  approximate,
  calendar: calendar === 'JULIAN' ? 'julian' : 'gregorian',
});

/** When something happened, as exact as its source. */
export function useDating(start: Found | null, fresh: Pick<Dates, 'first' | 'last'>) {
  const [dates, setDates] = useState<Dates>(() =>
    start ? readDates(start) : { ...fresh, approximate: false, calendar: null },
  );
  return useMemo(() => {
    const { first, last, approximate } = dates;
    const calendar = dates.calendar ?? usualCalendar(first);
    const dating = { first, last: last ?? first, approximate, calendar };
    return {
      ...{ dates, dating, setDates },
      from: dating.first.year,
      to: dating.last.year,
      read: (found: Found) => setDates(readDates(found)),
      /** What is sent. It fails if there is no such date. */
      toInput: () => {
        requireDates(dating.first, dating.last, calendar);
        return { first, last, approximate, calendar: CALENDARS[calendar] };
      },
    };
  }, [dates]);
}

export function requireDates(first: HistoricalDate, last: HistoricalDate, calendar: Calendar) {
  try {
    toPostgresDays({ first, last, approximate: false, calendar });
  } catch {
    throw new ApiError('WRONG_DATE', 'Not a date');
  }
}

export function DatingFields({ value }: { value: ReturnType<typeof useDating> }) {
  const { dates, dating, setDates } = value;
  const { first, last, approximate } = dates;
  const hasMonth = first.month !== null || (last !== null && last.month !== null);
  const edit = (changed: Partial<Dates>) => setDates((all) => ({ ...all, ...changed }));
  return (
    <>
      <DateField
        label={last ? t.firstDate : t.date}
        value={first}
        onChange={(date) => edit({ first: date })}
      />
      {last && (
        <DateField label={t.lastDate} value={last} onChange={(date) => edit({ last: date })} />
      )}
      <label className="choice">
        <input
          type="checkbox"
          checked={last !== null}
          onChange={({ target }) => edit({ last: target.checked ? first : null })}
        />
        {t.lasted}
      </label>
      <Fold
        title={t.aboutDate}
        summary={[approximate && t.approximateShort, hasMonth && t.calendars[dating.calendar]]
          .filter(Boolean)
          .join(', ')}
      >
        <label className="choice">
          <input
            type="checkbox"
            checked={approximate}
            onChange={({ target }) => edit({ approximate: target.checked })}
          />
          {t.approximateDate}
        </label>
        {/* A whole year is the same one in both. */}
        {hasMonth && (
          <label className="field">
            {t.calendar}
            <select
              value={dating.calendar}
              onChange={({ target }) => edit({ calendar: target.value as Calendar })}
            >
              <option value="julian">{t.calendars.julian}</option>
              <option value="gregorian">{t.calendars.gregorian}</option>
            </select>
            <small>{t.calendarHint}</small>
          </label>
        )}
      </Fold>
    </>
  );
}
