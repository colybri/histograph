import { operations, type RouteKind, type RouteSubtypesQuery } from '@histograph/contracts/panel';
import { useEffect, useState } from 'react';
import { ask } from './api.ts';
import { ErrorMessage, Field, Form, useAction } from './form.tsx';
import t from './i18n/es.json';

/** All but the rivers, which are not routes. */
export const ROUTE_CLASSES: RouteKind[] = [
  ...(['TRADE', 'MILITARY', 'EXPLORATION', 'MIGRATION', 'CULTURAL', 'ROAD'] as const),
];

/** What a route can be inside its class. Administrators add the ones that are missing. */
export function RouteSubtypes() {
  const [subtypes, setSubtypes] = useState<RouteSubtypesQuery['routeSubtypes']>();
  const { busy, error, run } = useAction();
  const load = async () => setSubtypes((await ask(operations.RouteSubtypes, {})).routeSubtypes);
  // Only when the page opens.
  useEffect(() => void run(load), []);

  return (
    <>
      <h1>{t.routeSubtypes}</h1>
      <p>{t.routeSubtypesHint}</p>
      <ErrorMessage>{error}</ErrorMessage>
      {!subtypes && !error && <p>{t.loading}</p>}
      {subtypes && (
        <table>
          <thead>
            <tr>
              <th scope="col">{t.name}</th>
              <th scope="col">{t.routeClass}</th>
              <th scope="col">{t.typeCode}</th>
              <th scope="col">{t.actions}</th>
            </tr>
          </thead>
          <tbody>
            {ROUTE_CLASSES.flatMap((kind) => subtypes.filter((one) => one.kind === kind)).map(
              ({ code, kind, name, custom }) => (
                <tr key={code}>
                  <th scope="row">{name}</th>
                  <td>{t.routeKinds[kind]}</td>
                  <td>
                    <code>{code}</code>
                  </td>
                  <td className="actions">
                    {custom && (
                      <button
                        type="button"
                        className="secondary"
                        aria-label={`${t.delete}: ${name}`}
                        disabled={busy}
                        onClick={() =>
                          run(async () => {
                            await ask(operations.DeleteRouteSubtype, { code });
                            await load();
                          })
                        }
                      >
                        {t.delete}
                      </button>
                    )}
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      )}

      <h2>{t.newRouteSubtype}</h2>
      <Form
        label={t.newRouteSubtype}
        submit={t.add}
        onSubmit={async ({ name = '', kind }, form) => {
          await ask(operations.AddRouteSubtype, { name, kind: kind as RouteKind });
          form.reset();
          await load();
        }}
      >
        <label className="field">
          {t.routeClass}
          <select name="kind">
            {ROUTE_CLASSES.map((kind) => (
              <option key={kind} value={kind}>
                {t.routeKinds[kind]}
              </option>
            ))}
          </select>
        </label>
        <Field label={t.name} name="name" maxLength={60} autoComplete="off" />
      </Form>
    </>
  );
}
