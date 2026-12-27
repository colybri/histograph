import {
  type ApiKeysQuery,
  type CreateApiKeyMutation,
  operations,
} from '@histograph/contracts/panel';
import { useEffect, useState } from 'react';
import { ask } from './api.ts';
import { CopyNotice } from './copy-notice.tsx';
import { ErrorMessage, Field, Form, useAction } from './form.tsx';
import t from './i18n/es.json';
import { formatDate } from './years.ts';

type Key = ApiKeysQuery['apiKeys'][number];

const works = ({ revoked, expiresAt }: Key) => !revoked && new Date(expiresAt) > new Date();
const statusOf = (key: Key) =>
  key.revoked
    ? t.keyRevoked
    : `${works(key) ? t.keyExpires : t.keyExpired} ${formatDate(key.expiresAt)}`;

export function ApiKeys() {
  const [keys, setKeys] = useState<Key[]>();
  const [fresh, setFresh] = useState<CreateApiKeyMutation['createApiKey']>();
  /** The one that waits for a second press before it is revoked. */
  const [doomed, setDoomed] = useState('');
  const { busy, error, run } = useAction();
  const load = async () => setKeys((await ask(operations.ApiKeys, {})).apiKeys);
  // Only when the page opens.
  useEffect(() => void run(load), []);

  return (
    <>
      <h1>{t.apiKeys}</h1>
      <p>{t.apiKeysHint}</p>
      <ErrorMessage>{error}</ErrorMessage>
      {fresh && (
        <CopyNotice
          key={fresh.secret}
          title={`${t.keyTitle} ${fresh.apiKey.name}`}
          hint={t.keyHint}
          label={t.key}
          value={fresh.secret}
        />
      )}
      {!keys && !error && <p>{t.loading}</p>}
      {keys?.length === 0 && <p>{t.noKeys}</p>}
      {keys && keys.length > 0 && (
        <table>
          <thead>
            <tr>
              <th scope="col">{t.name}</th>
              <th scope="col">{t.keyCan}</th>
              <th scope="col">{t.keyLastUse}</th>
              <th scope="col">{t.status}</th>
              <th scope="col">{t.actions}</th>
            </tr>
          </thead>
          <tbody>
            {keys.map((key) => {
              const { id, name, author, canPublish, lastUsedAt } = key;
              const text = doomed === id ? t.reallyRevoke : t.revoke;
              return (
                <tr key={id}>
                  <th scope="row">
                    {name}
                    <small>{author}</small>
                  </th>
                  <td>{canPublish ? t.keyPublishes : t.keyProposes}</td>
                  <td>{lastUsedAt ? formatDate(lastUsedAt) : t.never}</td>
                  <td>{statusOf(key)}</td>
                  <td className="actions">
                    {works(key) && (
                      <button
                        type="button"
                        className="secondary"
                        aria-label={`${text}: ${name}`}
                        disabled={busy}
                        onBlur={() => setDoomed('')}
                        onClick={() => {
                          if (doomed !== id) return setDoomed(id);
                          run(async () => {
                            await ask(operations.RevokeApiKey, { id });
                            await load();
                          });
                        }}
                      >
                        {text}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <h2>{t.newKey}</h2>
      <Form
        label={t.newKey}
        submit={t.createKey}
        onSubmit={async ({ name = '', days, can }, form) => {
          const input = { name, days: Number(days), canPublish: can === 'publish' };
          setFresh((await ask(operations.CreateApiKey, input)).createApiKey);
          form.reset();
          await load();
        }}
      >
        <Field label={t.name} name="name" hint={t.keyNameHint} maxLength={100} autoComplete="off" />
        <label className="field">
          {t.keyCan}
          <select name="can">
            <option value="propose">{t.keyProposes}</option>
            <option value="publish">{t.keyPublishes}</option>
          </select>
        </label>
        <label className="field">
          {t.keyDays}
          <select name="days" defaultValue="90">
            {Object.entries(t.keyDurations).map(([days, text]) => (
              <option key={days} value={days}>
                {text}
              </option>
            ))}
          </select>
        </label>
      </Form>
    </>
  );
}
