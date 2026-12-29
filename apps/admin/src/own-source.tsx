import { Field } from './form.tsx';
import t from './i18n/es.json';

/** Of a part that can have another source than the whole. */
export interface OwnSource {
  title: string;
  url: string;
  locator: string;
}
export const readOwnSource = (
  source: { title: string; url: string | null; locator: string } | null,
): OwnSource | null =>
  source && { title: source.title, url: source.url ?? '', locator: source.locator };

interface Props {
  /** What the box says: the same as the whole. */
  label: string;
  /** Before the names of the inputs. */
  name: string;
  /** Nothing if it is the one of the whole. */
  source: OwnSource | null;
  onSource: (source: OwnSource | null) => void;
}
export const OwnSourceFields = ({ label, name, source, onSource }: Props) => (
  <>
    <label className="choice">
      <input
        type="checkbox"
        checked={!source}
        onChange={({ target }) =>
          onSource(target.checked ? null : { title: '', url: '', locator: '' })
        }
      />
      {label}
    </label>
    {source && (
      <>
        <Field
          label={t.sourceTitle}
          name={`${name}Source`}
          maxLength={300}
          value={source.title}
          onChange={({ target }) => onSource({ ...source, title: target.value })}
        />
        <Field
          label={t.sourceUrl}
          name={`${name}Url`}
          type="url"
          maxLength={2000}
          required={false}
          value={source.url}
          onChange={({ target }) => onSource({ ...source, url: target.value })}
        />
        <Field
          label={t.locator}
          name={`${name}Locator`}
          maxLength={300}
          required={false}
          value={source.locator}
          onChange={({ target }) => onSource({ ...source, locator: target.value })}
        />
      </>
    )}
  </>
);
