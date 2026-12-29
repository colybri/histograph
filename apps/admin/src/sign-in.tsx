import { authenticate } from './api.ts';
import { Field, Form } from './form.tsx';
import t from './i18n/es.json';
import { Logo, ThemeButton } from './navigation.tsx';

export function SignIn({ notice, onDone }: { notice: string; onDone: () => void }) {
  return (
    <main className="door">
      <div className="threshold">
        <Logo />
        <ThemeButton />
      </div>
      <h1>{t.title}</h1>
      <p role="status">{notice}</p>
      <Form
        label={t.signIn}
        submit={t.signIn}
        onSubmit={async ({ email, password }) => {
          await authenticate('sign-in/email', { email, password });
          onDone();
        }}
      >
        <Field label={t.email} name="email" type="email" autoComplete="username" />
        <Field label={t.password} name="password" type="password" autoComplete="current-password" />
      </Form>
      <p>{t.forgotten}</p>
    </main>
  );
}
