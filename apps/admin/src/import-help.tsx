import { useState } from 'react';
import { type Entity, EntityPicker } from './entity-picker.tsx';
import t from './i18n/es.json';
import { type Content, FIELDS_OF, type Field } from './import-rows.ts';

const texts = t.import;
const SHAPES: Partial<Record<Content, string>> = {
  ...{ stages: 'Polygon', states: 'Polygon', regions: 'Polygon' },
  routes: 'LineString',
};
const REQUIRED: Record<Content, readonly Field[]> = {
  stages: ['stage', 'from', 'to'],
  states: ['name', 'from', 'to'],
  regions: ['name', 'from', 'to'],
  cities: ['name', 'from', 'to', 'latitude', 'longitude'],
  sites: ['name', 'from', 'to', 'latitude', 'longitude'],
  routes: ['name', 'from', 'to'],
  relations: ['type', 'slug', 'object', 'from', 'to'],
};
const EXAMPLES: Record<Content, string> = {
  stages: 'etapas.geojson',
  states: 'estados.geojson',
  regions: 'regiones.geojson',
  cities: 'ciudades.csv',
  sites: 'yacimientos.geojson',
  routes: 'rutas.geojson',
  relations: 'relaciones.csv',
};

/** An empty file with all the columns, to fill it in. */
function template(content: Content): { name: string; href: string } {
  const fields = FIELDS_OF[content];
  const isShape = content in SHAPES;
  const feature = {
    type: 'Feature',
    properties: Object.fromEntries(fields.map((field) => [field, ''])),
    geometry: { type: SHAPES[content], coordinates: [] },
  };
  const text = isShape
    ? JSON.stringify({ type: 'FeatureCollection', features: [feature] }, null, 2)
    : `${fields.join(',')}\n`;
  const type = isShape ? 'application/geo+json' : 'text/csv';
  return {
    name: `${texts.template}-${EXAMPLES[content].split('.')[0]}.${isShape ? 'geojson' : 'csv'}`,
    href: `data:${type};charset=utf-8,${encodeURIComponent(text)}`,
  };
}

/** How to prepare a file, with an example of each thing. */
export function ImportHelp() {
  const [content, setContent] = useState<Content>('stages');
  const [found, setFound] = useState<Entity | null>(null);
  const empty = template(content);
  return (
    <details className="help">
      <summary>
        <strong>{texts.help}</strong>
      </summary>
      <ul>
        {texts.tips.map((tip) => (
          <li key={tip}>{tip}</li>
        ))}
      </ul>
      <label className="field">
        {texts.helpAbout}
        <select value={content} onChange={({ target }) => setContent(target.value as Content)}>
          {(Object.keys(FIELDS_OF) as Content[]).map((one) => (
            <option key={one} value={one}>
              {texts.contents[one].name}
            </option>
          ))}
        </select>
      </label>
      <p>{texts.contents[content].help}</p>
      <p>
        <a href={`/ejemplos/${EXAMPLES[content]}`} download>
          {texts.downloadExample}
        </a>
        {' · '}
        <a href={empty.href} download={empty.name}>
          {texts.downloadTemplate}
        </a>
      </p>
      <table>
        <thead>
          <tr>
            <th scope="col">{texts.column}</th>
            <th scope="col">{texts.whatGoes}</th>
          </tr>
        </thead>
        <tbody>
          {FIELDS_OF[content].map((field) => (
            <tr key={field}>
              <th scope="row">
                <code>{field}</code>
              </th>
              <td>
                {texts.fields[field]}. {texts.fieldTexts[field]}{' '}
                {REQUIRED[content].includes(field) && <strong>{texts.required}</strong>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>{t.findSlug}</h2>
      <div className="form">
        <EntityPicker label={t.findAny} hint={t.findSlugHint} entity={found} onChoose={setFound} />
      </div>
    </details>
  );
}
