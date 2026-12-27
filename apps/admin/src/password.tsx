import { useState } from 'react';
import { ApiError, authenticate } from './api.ts';
import { Field, Form } from './form.tsx';
import t from './i18n/es.json';

function NewPassword() {
  const input = { type: 'password', autoComplete: 'new-password', minLength: 12, maxLength: 128 };
  return (
    <>
      <Field label={t.newPassword} name="newPassword" hint={t.passwordHint} {...input} />
      <Field label={t.repeatPassword} name="repeated" {...input} />
    </>
  );
}

function checkRepeated({ newPassword, repeated }: Record<string, string>) {
  if (newPassword !== repeated) throw new ApiError('DIFFERENT_PASSWORDS', 'They are different');
}

/** Where the link of an administrator leads. */
export function ChoosePassword({ token, onDone }: { token: string; onDone: () => void }) {
  return (
    <main className="door">
      <h1>{t.choosePassword}</h1>
      <Form
        label={t.choosePassword}
        submit={t.savePassword}
        onSubmit={async (values) => {
          checkRepeated(values);
          await authenticate('reset-password', { token, newPassword: values.newPassword });
          onDone();
        }}
      >
        <NewPassword />
      </Form>
    </main>
  );
}

export function ChangePassword({ email }: { email: string }) {
  const [saved, setSaved] = useState(false);
  return (
    <>
      <h1>{t.account}</h1>
      <Form
        label={t.account}
        submit={t.savePassword}
        onSubmit={async (values, form) => {
          setSaved(false);
          checkRepeated(values);
          const { currentPassword, newPassword } = values;
          await authenticate('change-password', {
            currentPassword,
            newPassword,
            revokeOtherSessions: true,
          });
          form.reset();
          setSaved(true);
        }}
      >
        {/* Password managers need to know whose password it is. */}
        <input type="hidden" name="email" autoComplete="username" value={email} readOnly />
        <Field
          label={t.currentPassword}
          name="currentPassword"
          type="password"
          autoComplete="current-password"
        />
        <NewPassword />
      </Form>
      <p role="status">{saved && t.passwordSaved}</p>
    </>
  );
}
