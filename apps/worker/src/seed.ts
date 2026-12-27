/** Imports the historical sources and publishes the map. `make seed` runs it. */
import { createDatabase } from '@histograph/db';
import cliopatria from '../../../data/cliopatria.json' with { type: 'json' };
import naturalEarth from '../../../data/natural-earth.json' with { type: 'json' };
import referenceCases from '../../../data/reference-cases.json' with { type: 'json' };
import { download, unzipSingle } from './import/download.ts';
import { importCliopatria } from './import/import-cliopatria.ts';
import type { ReferenceCase } from './import/quality.ts';
import { saveSource } from './import/source.ts';
import { publishTiles } from './tiles/publish.ts';
import { S3Storage } from './tiles/storage.ts';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

const database = createDatabase(required('DATABASE_URL'));
const storage = new S3Storage({
  bucketUrl: required('TILES_BUCKET_URL'),
  accessKeyId: required('S3_ACCESS_KEY'),
  secretAccessKey: required('S3_SECRET_KEY'),
});

try {
  const file = unzipSingle(await download(cliopatria.file));
  const { warnings, ...imported } = await importCliopatria(
    database,
    cliopatria.source,
    cliopatria,
    referenceCases as unknown as ReferenceCase[],
    file,
  );
  await saveSource(database, naturalEarth.source);
  for (const warning of warnings) console.log(`Warning: ${warning}`);
  console.log(
    `Imported ${imported.entities} entities, ${imported.territories} territories and ` +
      `${imported.relations} relations, with ${warnings.length} warnings`,
  );

  if (process.env.TILES_PUBLIC_READ === 'true') await storage.allowPublicRead();
  const published = await publishTiles(database, storage, naturalEarth.files);
  console.log(
    `Published ${published.epochs} epochs, ${(published.bytes / 1e6).toFixed(1)} MB. ` +
      `The heaviest tile has ${Math.round(published.heaviestTile / 1000)} KB`,
  );
} finally {
  await database.destroy();
}
