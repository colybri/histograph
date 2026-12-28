import { type EntityKind, operations, type RelationTypesQuery } from '@histograph/contracts/panel';
import { useEffect, useState } from 'react';
import { ApiError, ask } from './api.ts';
import { ErrorMessage, Field, Form, useAction } from './form.tsx';
import t from './i18n/es.json';

const KINDS: EntityKind[] = ['POLITY', 'REGION', 'CITY', 'SITE', 'GROUP'];
const kindOptions = KINDS.map((kind) => (
  <option key={kind} value={kind}>
    {t.kinds[kind].name}
  </option>
));

/** The kinds of relation that a change can use. Members add the ones that are missing. */
export function RelationTypes() {
  const [types, setTypes] = useState<RelationTypesQuery['relationTypes']>();
  const { busy, error, run } = useAction();
  const load = async () => setTypes((await ask(operations.RelationTypes, {})).relationTypes);
  // Only when the page opens.
  useEffect(() => void run(load), []);

  return (
    <>
      <h1>{t.relationTypes}</h1>
      <p>{t.relationTypesHint}</p>
      <ErrorMessage>{error}</ErrorMessage>
      {!types && !error && <p>{t.loading}</p>}
      {types && (
        <table>
          <thead>
            <tr>
              <th scope="col">{t.name}</th>
              <th scope="col">{t.inverseName}</th>
              <th scope="col">{t.between}</th>
              <th scope="col">{t.typeCode}</th>
              <th scope="col">{t.actions}</th>
            </tr>
          </thead>
          <tbody>
            {types.map(({ code, name, inverse, subject, object, regions, sites, custom }) => (
              <tr key={code}>
                <th scope="row">{name}</th>
                <td>{inverse}</td>
                <td>
                  {t.kinds[subject].name}
                  {regions && ` / ${t.kinds.REGION.name}`}
                  {sites && ` / ${t.kinds.SITE.name}`} → {t.kinds[object].name}
                </td>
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
                          await ask(operations.DeleteRelationType, { code });
                          await load();
                        })
                      }
                    >
                      {t.delete}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h2>{t.newRelationType}</h2>
      <Form
        label={t.newRelationType}
        submit={t.add}
        onSubmit={async ({ name = '', inverse = '', subject, object }, form) => {
          if (!inverse.trim() && subject !== object) throw new ApiError('NO_INVERSE', 'No inverse');
          await ask(operations.AddRelationType, {
            ...{ name, inverse },
            subject: subject as EntityKind,
            object: object as EntityKind,
          });
          form.reset();
          await load();
        }}
      >
        <Field label={t.name} name="name" hint={t.typeNameHint} maxLength={60} autoComplete="off" />
        <Field
          label={t.inverseName}
          name="inverse"
          hint={t.inverseHint}
          maxLength={60}
          autoComplete="off"
          required={false}
        />
        <label className="field">
          {t.goesFrom}
          <select name="subject">{kindOptions}</select>
        </label>
        <label className="field">
          {t.goesTo}
          <select name="object">{kindOptions}</select>
        </label>
      </Form>
    </>
  );
}
