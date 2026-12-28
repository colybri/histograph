import { type ReactNode, useState } from 'react';
import t from './i18n/es.json';

/** An empire can have a hundred borders. The rest wait for whoever wants them. */
const SHORT = 6;

/** The first cell of each row is its name. */
export function Table({ columns, rows }: { columns: string[]; rows: ReactNode[][] }) {
  const [isWhole, setIsWhole] = useState(false);
  if (!rows.length) return <p>{t.noneYet}</p>;
  return (
    <>
      <table>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {(isWhole ? rows : rows.slice(0, SHORT)).map(([name, ...cells], i) => (
            // They never move: the list comes whole, and in order of time.
            <tr key={i}>
              <th scope="row">{name}</th>
              {cells.map((cell, j) => (
                <td key={columns[j + 1]}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!isWhole && rows.length > SHORT && (
        <p>
          <button type="button" className="secondary" onClick={() => setIsWhole(true)}>
            {t.seeAll} ({rows.length})
          </button>
        </p>
      )}
    </>
  );
}
