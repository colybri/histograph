import { DescriptionField } from './change-form.tsx';
import { EntityPicker } from './entity-picker.tsx';
import { Field, Fold } from './form.tsx';
import t from './i18n/es.json';
import {
  type Field as Column,
  type Content,
  FIELDS_OF,
  type FileSettings,
  freshSettings,
  guessMapping,
  guessRouteKind,
  hasYearsInBrackets,
  type ImportFile,
  ROUTE_KINDS,
  type RouteKind,
} from './import-rows.ts';

const texts = t.import;
const LAND: Content[] = ['stages', 'states', 'regions'];

interface Props {
  file: ImportFile;
  onChange: (settings: FileSettings) => void;
  onRemove: () => void;
}
/** What a file has, and where each of its columns goes. */
export function FileSection({ file: { table, settings }, onChange, onRemove }: Props) {
  const { content, mapping, state } = settings;
  const edit = (change: Partial<FileSettings>) => onChange({ ...settings, ...change });
  const editState = (change: Partial<FileSettings['state']>) =>
    edit({ state: { ...state, ...change } });
  const types = new Set(table.rows.map(({ geometry }) => geometry?.type ?? null));
  /** Only what its shapes can be. */
  const contents = (Object.keys(FIELDS_OF) as Content[]).filter((one) =>
    LAND.includes(one)
      ? types.has('Polygon') || types.has('MultiPolygon')
      : one === 'routes'
        ? types.has('LineString') || types.has('MultiLineString')
        : one === 'relations'
          ? types.has(null)
          : types.has('Point') || types.has(null),
  );
  const isPlace = content === 'cities' || content === 'sites';
  const has = (field: Column) => Object.values(mapping).includes(field);
  const count = Object.values(mapping).filter(Boolean).length;
  const kindColumn = table.columns.find((column) => mapping[column] === 'kind');
  const words = new Set(
    content === 'routes'
      ? table.rows.map(({ values }) => (kindColumn && values[kindColumn]?.trim()) || '')
      : [],
  );
  const stages = table.columns.filter((column) => mapping[column] === 'stage');
  const canShorten = table.rows.some(({ values }) =>
    stages.some((column) => hasYearsInBrackets(values[column] ?? '')),
  );

  return (
    <fieldset aria-label={table.name}>
      <legend>{table.name}</legend>
      {contents.length === 0 ? (
        <p>{texts.notYet}</p>
      ) : (
        <>
          <label className="field">
            {texts.content}
            <select
              value={content ?? ''}
              onChange={({ target }) => {
                const next = target.value as Content;
                onChange({ ...freshSettings(table, next), mapping: guessMapping(table, next) });
              }}
            >
              {!content && <option value="">{texts.choose}</option>}
              {contents.map((one) => (
                <option key={one} value={one}>
                  {texts.contents[one].name}
                </option>
              ))}
            </select>
            <small>
              {table.rows.length} {table.rows.length === 1 ? texts.element : texts.elements}
            </small>
          </label>
          {content === 'stages' && (
            <fieldset>
              <legend>{texts.whose}</legend>
              <div className="choices">
                <label className="choice">
                  <input
                    type="radio"
                    checked={!state.slug}
                    onChange={() => editState({ slug: '', title: '' })}
                  />
                  {t.kinds.POLITY.new}
                </label>
              </div>
              {!state.slug && (
                <>
                  <Field
                    label={t.spanishName}
                    name="name"
                    maxLength={200}
                    value={state.name}
                    onChange={({ target }) => editState({ name: target.value })}
                  />
                  <Field
                    label={texts.englishNameIfAny}
                    name="englishName"
                    required={false}
                    maxLength={200}
                    value={state.englishName}
                    onChange={({ target }) => editState({ englishName: target.value })}
                  />
                  <DescriptionField
                    value={state.description}
                    onChange={({ target }) => editState({ description: target.value })}
                  />
                </>
              )}
              <EntityPicker
                kinds={['POLITY']}
                label={texts.orExisting}
                entity={state.slug ? { slug: state.slug, name: state.title } : null}
                onChoose={({ slug, name }) => editState({ slug, title: name })}
              />
            </fieldset>
          )}
          {(content === 'states' || (content === 'stages' && !state.slug)) && !has('kind') && (
            <label className="choice">
              <input
                type="checkbox"
                checked={settings.isCulture}
                onChange={({ target }) => edit({ isCulture: target.checked })}
              />
              {content === 'stages' ? texts.isCulture : texts.areCultures}
            </label>
          )}
          {content === 'routes' && (
            <>
              {[...words].map((word) => (
                <label key={word} className="field">
                  {word ? `${texts.routeKindOf} «${word}»` : texts.routeKind}
                  <select
                    value={settings.routeKinds[word] ?? guessRouteKind(word)}
                    onChange={({ target }) =>
                      edit({
                        routeKinds: { ...settings.routeKinds, [word]: target.value as RouteKind },
                      })
                    }
                  >
                    {ROUTE_KINDS.map((kind) => (
                      <option key={kind} value={kind}>
                        {t.routeKinds[kind.toUpperCase() as keyof typeof t.routeKinds]}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <fieldset>
                <legend>{texts.fields.states}</legend>
                <small>{texts.routeStatesHint}</small>
                <label className="choice">
                  <input
                    type="checkbox"
                    checked={settings.ownStates}
                    onChange={({ target }) => edit({ ownStates: target.checked })}
                  />
                  {texts.ownStates}
                </label>
                {settings.states.map(({ slug, name }) => (
                  <button
                    key={slug}
                    type="button"
                    className="secondary"
                    onClick={() =>
                      edit({ states: settings.states.filter((one) => one.slug !== slug) })
                    }
                  >
                    {texts.remove} {name}
                  </button>
                ))}
                <EntityPicker
                  kinds={['POLITY']}
                  label={texts.orExisting}
                  entity={null}
                  onChoose={({ slug, name }) =>
                    edit({
                      states: [
                        ...settings.states.filter((one) => one.slug !== slug),
                        { slug, name },
                      ],
                    })
                  }
                />
              </fieldset>
            </>
          )}
          {isPlace && !has('since') && (
            <label className="field">
              {t.since}
              <select
                value={settings.since}
                onChange={({ target }) => edit({ since: target.value })}
              >
                {Object.entries(t.sinces).map(([code, name]) => (
                  <option key={code} value={code.toLowerCase()}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {canShorten && (
            <label className="choice">
              <input
                type="checkbox"
                checked={settings.shorten}
                onChange={({ target }) => edit({ shorten: target.checked })}
              />
              {texts.shorten}
            </label>
          )}
          {content && (
            <Fold
              title={texts.columns}
              summary={`${count} ${texts.ofRows} ${table.columns.length}`}
              open
            >
              <table>
                <thead>
                  <tr>
                    <th scope="col">{texts.column}</th>
                    <th scope="col">{texts.goesTo}</th>
                  </tr>
                </thead>
                <tbody>
                  {table.columns.map((column) => (
                    <tr key={column}>
                      <th scope="row">
                        {column}
                        <small className="sample">
                          {table.rows.find(({ values }) => values[column])?.values[column]}
                        </small>
                      </th>
                      <td>
                        <select
                          aria-label={`${texts.goesTo}: ${column}`}
                          value={mapping[column]}
                          onChange={({ target }) =>
                            edit({ mapping: { ...mapping, [column]: target.value as Column | '' } })
                          }
                        >
                          <option value="">{texts.notImported}</option>
                          {FIELDS_OF[content].map((field) => (
                            <option key={field} value={field}>
                              {texts.fields[field]}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Fold>
          )}
        </>
      )}
      <div className="actions">
        <button type="button" className="secondary" onClick={onRemove}>
          {texts.remove} {table.name}
        </button>
      </div>
    </fieldset>
  );
}
