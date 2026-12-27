/** Publishes the relief of the map up to a zoom: `make relief zoom=6` runs it. */
import { createHash } from 'node:crypto';
import { createReadStream, openAsBlob } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import mapterhorn from '../../../data/mapterhorn.json' with { type: 'json' };
import { extractRelief, RemoteRanges } from './relief/extract.ts';
import { storageFromEnvironment } from './tiles/storage.ts';

const maxZoom = Number(process.argv[2] ?? 8);
if (!Number.isInteger(maxZoom) || maxZoom < 0 || maxZoom > 8) {
  throw new Error('The zoom goes from 0 to 8');
}

const storage = storageFromEnvironment();
const folder = await mkdtemp(join(tmpdir(), 'histograph-relief-'));
try {
  const path = join(folder, 'relief.pmtiles');
  let shown = 0;
  await extractRelief(new RemoteRanges(mapterhorn.file), path, maxZoom, (done, total) => {
    const percentage = Math.floor((done / total) * 10) * 10;
    if (percentage > shown) console.log(`${percentage} % of ${total} tiles`);
    shown = Math.max(shown, percentage);
  });

  const hash = createHash('sha256');
  await pipeline(createReadStream(path), hash);
  const tiles = `relief/${hash.digest('hex').slice(0, 16)}.pmtiles`;
  const content = await openAsBlob(path);
  await storage.put(tiles, content, { type: 'application/vnd.pmtiles', immutable: true });

  // Apart from the manifest of the territories, because each one is published on its own.
  const { title, url, license, attribution } = mapterhorn.source;
  const relief = { tiles, maxZoom, source: { title, url, license, attribution } };
  await storage.put('relief.json', JSON.stringify(relief), {
    type: 'application/json',
    immutable: false,
  });
  if (process.env.TILES_PUBLIC_READ === 'true') await storage.allowPublicRead();
  console.log(`Published the relief up to zoom ${maxZoom}, ${(content.size / 1e6).toFixed(0)} MB`);
} finally {
  await rm(folder, { recursive: true, force: true });
}
