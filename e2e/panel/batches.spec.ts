import { expect, test } from '@playwright/test';
import { expectAccessible } from '../accessible.ts';
import { addAdmin, choosePassword, openForm, signIn } from './access.ts';

const HEADER = 'nombre;inicio;fin;lat;lon;since';

test('a file says which rows are wrong and, once corrected, reaches the map', async ({ page }) => {
  // The worker rebuilds the cities.
  test.setTimeout(240_000);
  const run = Date.now().toString(36) + test.info().project.name;
  const email = `files-${run}@example.org`;
  await choosePassword(page, addAdmin(email, 'Editora'));
  await signIn(page, email);
  await page.getByRole('link', { name: 'Cambios' }).click();

  const upload = async (since: string, save = true) => {
    const rows = [`Gadir ${run}`, `Malaka ${run}`].map(
      (name, index) => `${name};-800;100;36,5;-${6 - index},3;${since}`,
    );
    await page.getByLabel('Arrastra aquí tus ficheros').setInputFiles({
      name: `${run}.csv`,
      mimeType: 'text/csv',
      buffer: Buffer.from([HEADER, ...rows].join('\r\n')),
    });
    if (save) await page.getByRole('button', { name: 'Guardar como borradores' }).click();
  };
  await openForm(page, 'Importar ficheros');
  await page.getByText('Cómo preparar un fichero').click();
  await page
    .getByLabel('Buscar un estado, una región, una ciudad o un yacimiento')
    .fill('imperio romano');
  await page.getByRole('button', { name: /^Imperio romano 31 a. C./ }).click();
  await expect(page.getByText('roman-empire', { exact: true })).toBeVisible();
  await expectAccessible(page);
  await page.getByText('Cómo preparar un fichero').click();
  await upload('founded', false);
  // Nobody has said where it comes from.
  const before = page.getByRole('region', { name: 'Antes de guardar' });
  await expect(before).toContainText('0 de 2 filas listas');
  await expect(before).toContainText(`${run}.csv, fila 3, Título de la fuente: falta`);
  await page.getByLabel('Título de la fuente').fill('Un atlas');
  await expect(before).toContainText('2 de 2 filas listas');
  await expect(page.getByLabel('Va a: lat')).toHaveValue('latitude');

  // What only the API knows is said in the same place, and nothing is lost.
  await upload('built');
  await expect(page.getByRole('alert')).toContainText('No se ha guardado nada');
  await expect(before).toContainText('fila 3, Qué se sabe de su primer año: No es uno');
  await expect(page.getByLabel('Título de la fuente')).toHaveValue('Un atlas');
  await expectAccessible(page);

  await upload('founded');
  await expect(page).toHaveURL(/#\/cambios\/lote\//);
  await expect(page.getByRole('status')).toHaveText('2 cambios, 2 borradores');
  await page.getByRole('button', { name: 'Enviar todos a revisión' }).click();
  await expect(page.getByRole('status')).toHaveText('2 cambios, 2 en revisión');
  await expect(page.getByRole('row', { name: `Malaka ${run}` })).toContainText('Fila 2');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Publicar todos' }).click();
  await expect(page.getByRole('status')).toHaveText('2 cambios, 2 publicados');
  await expect(page.getByText('El mapa público se está actualizando.')).toHaveCount(0, {
    timeout: 100_000,
  });

  const reader = await page.context().newPage();
  await reader.goto(process.env.MAP_URL ?? 'http://localhost:4321');
  await reader.getByRole('searchbox').fill(`Malaka ${run}`);
  await expect(reader.getByRole('button', { name: new RegExp(`Malaka ${run}`) })).toBeVisible();
  await reader.close();

  await page.getByRole('button', { name: 'Quitar todos del mapa' }).click();
  await expect(page.getByRole('status')).toHaveText('2 cambios');
  await page.getByRole('link', { name: 'Volver a los cambios' }).click();
  await expect(page.getByRole('row', { name: `${run}.csv` }).first()).toBeVisible();

  // Whoever looks for a city does not know that it came in a file.
  await page.getByLabel('Buscar por nombre').fill(`malaka ${run}`);
  await expect(page.getByRole('row', { name: `Malaka ${run}` })).toContainText('Deshecho');
  await expect(page.getByRole('row', { name: `Gadir ${run}` })).toHaveCount(0);
  await page.getByLabel('Situación').selectOption('Publicado');
  await expect(page.getByText('No hay ningún cambio así.')).toBeVisible();
  await expectAccessible(page);
});

test('brings a new culture with its stages, its sites and its routes, after seeing them', async ({
  page,
}) => {
  // The worker draws its borders.
  test.setTimeout(240_000);
  const run = Date.now().toString(36) + test.info().project.name;
  const email = `culture-${run}@example.org`;
  const name = `Cultura ${run}`;
  await choosePassword(page, addAdmin(email, 'Editora'));
  await signIn(page, email);
  await page.getByRole('link', { name: 'Cambios' }).click();
  await openForm(page, 'Importar ficheros');

  const file = (called: string, features: [object, object][]) => ({
    name: `${called}.geojson`,
    mimeType: 'application/geo+json',
    buffer: Buffer.from(
      JSON.stringify({
        type: 'FeatureCollection',
        features: features.map(([properties, geometry]) => ({
          ...{ type: 'Feature', properties, geometry },
        })),
      }),
    ),
  });
  // Far from the one of the other project: with both on the map, the site would be in only one.
  const west = test.info().project.name === 'mobile' ? -7 : -3;
  const land = (size: number) => {
    const [east, north] = [west + size, 37 + size];
    const ring = [
      ...[
        [west, 37],
        [east, 37],
        [east, north],
        [west, north],
      ],
      [west, 37],
    ];
    return { type: 'Polygon', coordinates: [ring] };
  };
  const phase = (nombre: string, start_year: number, end_year: number, size: number) =>
    [{ nombre, start_year, end_year, fase_id: 1 }, land(size)] as [object, object];
  await page.getByLabel('Arrastra aquí tus ficheros').setInputFiles([
    file('territorios', [
      phase('Fase 1: Origen (c. 2200-2000 a. C.)', -2200, -2000, 0.5),
      phase('Fase 2: Expansión (c. 1950-1800 a. C.)', -1950, -1800, 1),
    ]),
    file('yacimientos', [
      [
        { nombre: `Poblado ${run}`, start_year: -2200, end_year: -1800 },
        { type: 'Point', coordinates: [west + 0.2, 37.2] },
      ],
    ]),
    file('rutas', [
      [
        { ...{ nombre: `Ruta ${run}`, start_year: -2200, end_year: -1800 }, subtipo: 'comercial' },
        {
          type: 'LineString',
          coordinates: [
            [west + 0.2, 37.2],
            [west + 0.6, 37.6],
          ],
        },
      ],
    ]),
  ]);
  const stages = page.getByRole('group', { name: 'territorios.geojson' });
  await expect(stages.getByLabel('Qué hay en este fichero')).toHaveValue('stages');
  await stages.getByLabel('Nombre en español').fill(name);
  await stages.getByLabel('Es una cultura arqueológica').check();
  await page.getByLabel('Título de la fuente').fill('Un atlas');
  await expect(page.getByRole('region', { name: 'Antes de guardar' })).toContainText(
    'sin fronteras en 1999 a. C. – 1951 a. C. (se mantienen las anteriores)',
  );
  const preview = page.getByRole('region', { name: 'Cómo quedaría' });
  await expect(preview.locator('.editor-map[data-ready=true]')).toBeVisible();
  await expect(preview.getByRole('status')).toHaveText(
    `${name}: Fase 1: Origen · 1 lugar · 1 ruta`,
  );
  await preview.getByRole('button', { name: /^Fase 2: Expansión/ }).click();
  await expect(preview.getByRole('status')).toHaveText(
    `${name}: Fase 2: Expansión · 1 lugar · 1 ruta`,
  );
  await expectAccessible(page);

  await page.getByRole('button', { name: 'Guardar como borradores' }).click();
  await expect(page).toHaveURL(/#\/cambios\/lote\//);
  const summary = page.getByRole('status');
  await expect(summary).toHaveText('5 cambios, 5 borradores');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Enviar todos a revisión' }).click();
  await expect(summary).toHaveText('5 cambios, 5 en revisión');
  await page.getByRole('button', { name: 'Publicar todos' }).click();
  await expect(summary).toHaveText('5 cambios, 5 publicados');
  await expect(page.getByText('El mapa público se está actualizando.')).toHaveCount(0, {
    timeout: 100_000,
  });

  const reader = await page.context().newPage();
  await reader.goto(`${process.env.MAP_URL ?? 'http://localhost:4321'}/?year=-1900`);
  await reader.getByRole('searchbox').fill(name);
  await reader.getByRole('button', { name: new RegExp(`^${name}`) }).click();
  await expect(reader.getByText('Cultura arqueológica')).toBeVisible();
  await expect(reader.getByText('Fase 2: Expansión').first()).toBeVisible();
  await reader.getByRole('button', { name: 'Ficha completa' }).click();
  await expect(reader.getByRole('button', { name: `Poblado ${run}` }).first()).toBeVisible();
  await reader.close();

  await page.getByRole('button', { name: 'Quitar todos del mapa' }).click();
  await expect(summary).toHaveText('5 cambios');
});
