import {
  type AddMemberMutation,
  type MemberRole,
  type MembersQuery,
  operations,
} from '@histograph/contracts/panel';
import { useCallback, useEffect, useState } from 'react';
import { ask } from './api.ts';
import { ErrorMessage, Field, Form, useAction } from './form.tsx';
import t from './i18n/es.json';

type Link = AddMemberMutation['addMember'];
const ROLES: MemberRole[] = ['READER', 'EDITOR', 'ADMIN'];
const roleOptions = ROLES.map((role) => (
  <option key={role} value={role}>
    {t.roles[role].name}
  </option>
));
const date = new Intl.DateTimeFormat('es', { dateStyle: 'long', timeStyle: 'short' });

function LinkNotice({ link }: { link: Link }) {
  const [copied, setCopied] = useState(false);
  return (
    <section className="message" aria-label={`${t.linkTitle} ${link.member.name}`}>
      <h2>
        {t.linkTitle} {link.member.name}
      </h2>
      <p>
        {t.linkHint} {date.format(new Date(link.expiresAt))}.
      </p>
      <div className="link">
        <input
          readOnly
          aria-label={t.link}
          value={link.url}
          onFocus={(event) => event.currentTarget.select()}
        />
        <button
          type="button"
          onClick={() =>
            navigator.clipboard.writeText(link.url).then(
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

export function Members({ viewerId, onChange }: { viewerId: string; onChange: () => void }) {
  const [members, setMembers] = useState<MembersQuery['members']>();
  const [link, setLink] = useState<Link>();
  const { busy, error, run } = useAction();

  const load = useCallback(async () => setMembers((await ask(operations.Members, {})).members), []);
  // Only when the page opens.
  useEffect(() => void run(load), []);

  /** Someone can change their own role, and then this page may no longer be for them. */
  const change = (id: string, action: () => Promise<unknown>) =>
    run(async () => {
      await action();
      if (id === viewerId) onChange();
      else await load();
    });

  return (
    <>
      <h1>{t.members}</h1>
      <ErrorMessage>{error}</ErrorMessage>
      {link && <LinkNotice key={link.url} link={link} />}
      {members ? (
        <table>
          <thead>
            <tr>
              <th scope="col">{t.name}</th>
              <th scope="col">{t.role}</th>
              <th scope="col">{t.access}</th>
              <th scope="col">{t.actions}</th>
            </tr>
          </thead>
          <tbody>
            {members.map(({ id, name, email, role, active }) => (
              <tr key={id}>
                <th scope="row">
                  {name}
                  <small>{email}</small>
                </th>
                <td>
                  <select
                    aria-label={`${t.role}: ${name}`}
                    value={role}
                    disabled={busy}
                    onChange={({ target }) =>
                      change(id, () =>
                        ask(operations.SetMemberRole, {
                          memberId: id,
                          role: target.value as MemberRole,
                        }),
                      )
                    }
                  >
                    {roleOptions}
                  </select>
                </td>
                <td>{active ? t.active : t.closed}</td>
                <td className="actions">
                  {active && (
                    <button
                      type="button"
                      className="secondary"
                      aria-label={`${t.newLink}: ${name}`}
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          const answer = await ask(operations.CreateAccessLink, { memberId: id });
                          setLink(answer.createAccessLink);
                        })
                      }
                    >
                      {t.newLink}
                    </button>
                  )}
                  <button
                    type="button"
                    className="secondary"
                    aria-label={`${active ? t.closeAccess : t.openAccess}: ${name}`}
                    disabled={busy}
                    onClick={() =>
                      change(id, () =>
                        ask(operations.SetMemberActive, { memberId: id, active: !active }),
                      )
                    }
                  >
                    {active ? t.closeAccess : t.openAccess}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        !error && <p>{t.loading}</p>
      )}

      <h2>{t.addMember}</h2>
      <Form
        label={t.addMember}
        submit={t.add}
        className="form row"
        onSubmit={async ({ name = '', email = '', role }, form) => {
          const answer = await ask(operations.AddMember, { name, email, role: role as MemberRole });
          setLink(answer.addMember);
          form.reset();
          await load();
        }}
      >
        <Field label={t.name} name="name" maxLength={100} autoComplete="off" />
        <Field label={t.email} name="email" type="email" autoComplete="off" />
        <label className="field">
          <span>{t.role}</span>
          <select name="role">{roleOptions}</select>
        </label>
      </Form>
      <dl>
        {ROLES.map((role) => (
          <div key={role}>
            <dt>{t.roles[role].name}</dt>
            <dd>{t.roles[role].can}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
