import { useEffect, useState } from 'react';
import { fetchVersion } from './api.ts';
import t from './i18n/es.json';

export function App() {
  const [message, setMessage] = useState(t.connecting);

  useEffect(() => {
    const controller = new AbortController();
    fetchVersion(controller.signal).then(
      (version) => setMessage(`${t.connected} ${version}`),
      () => {
        if (!controller.signal.aborted) setMessage(t.disconnected);
      },
    );
    return () => controller.abort();
  }, []);

  return (
    <main>
      <h1>{t.title}</h1>
      <p role="status">{message}</p>
    </main>
  );
}
