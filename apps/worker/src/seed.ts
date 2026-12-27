/**
 * Fills an empty database with the historical sources, and publishes the map. `make seed` runs it.
 * With a database that is already full, it only publishes the map again.
 */
import { createDatabase } from '@histograph/db';
import citiesFile from '../../../data/cities.json' with { type: 'json' };
import cliopatria from '../../../data/cliopatria.json' with { type: 'json' };
import contributionsFile from '../../../data/contributions.json' with { type: 'json' };
import disputesFile from '../../../data/disputes.json' with { type: 'json' };
import spanishNames from '../../../data/names-es.json' with { type: 'json' };
import naturalEarth from '../../../data/natural-earth.json' with { type: 'json' };
import referenceCases from '../../../data/reference-cases.json' with { type: 'json' };
import { applyChanges } from './changes/apply.ts';
import { importOnce, mapUpdated, withMapLock } from './changes/update-map.ts';
import { required } from './environment.ts';
import { importCities } from './import/cities.ts';
import { type ContributionsFile, importContributions } from './import/contributions.ts';
import { type Dispute, importDisputes } from './import/disputes.ts';
import { download, unzipSingle } from './import/download.ts';
import { importCliopatria } from './import/import-cliopatria.ts';
import { importSpanishNames } from './import/names.ts';
import { checkPrecision } from './import/precision.ts';
import type { ReferenceCase } from './import/quality.ts';
import { publishTiles } from './tiles/publish.ts';
import { storageFromEnvironment } from './tiles/storage.ts';

const database = createDatabase(required('DATABASE_URL'));
const storage = storageFromEnvironment();

try {
  await withMapLock(database, async () => {
    if (!(await importOnce(database, importSources))) {
      console.log('The sources were already imported, and the data is not touched');
    }
    await applyChanges(database);
    if (process.env.TILES_PUBLIC_READ === 'true') await storage.allowPublicRead();
    const published = await publishTiles(database, storage, naturalEarth.files);
    console.log(
      `Published ${published.epochs} epochs, ${(published.bytes / 1e6).toFixed(1)} MB. ` +
        `The heaviest tile has ${Math.round(published.heaviestTile / 1000)} KB`,
    );
    await mapUpdated(database);
  });
} finally {
  await database.destroy();
}

async function importSources(): Promise<void> {
  const file = unzipSingle(await download(cliopatria.file));
  const { warnings, ...imported } = await importCliopatria(
    database,
    cliopatria.source,
    cliopatria,
    referenceCases as unknown as ReferenceCase[],
    file,
  );
  const { ocean, lakes } = naturalEarth.files;
  const contributed = await importContributions(
    database,
    contributionsFile as ContributionsFile,
    await download(ocean),
  );
  const matched = await checkPrecision(database, naturalEarth.source, {
    borders: await download(naturalEarth.borders),
    water: [await download(ocean), await download(lakes)],
  });
  const untranslated = await importSpanishNames(database, spanishNames);
  const disputes = await importDisputes(
    database,
    naturalEarth.source,
    await download(disputesFile.file),
    disputesFile.disputes as Dispute[],
  );
  const { cities, warnings: cityWarnings } = await importCities(database, citiesFile);
  warnings.push(...cityWarnings);
  for (const name of untranslated) warnings.push(`${name} has no Spanish name`);
  for (const warning of warnings) console.log(`Warning: ${warning}`);
  console.log(
    `Imported ${imported.entities} entities, ${imported.territories} territories, ` +
      `${imported.relations} relations, ${cities} cities and ${disputes} disputes, with ${warnings.length} warnings`,
  );

  console.log(`Added ${contributed} states of our own`);
  console.log(`The borders of ${matched} territories match the ones of today`);
}
