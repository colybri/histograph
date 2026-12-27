import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface Layer {
  name: string;
  /** GeoJSON features, one per line. */
  features: string[];
}

/** Runs tippecanoe and returns the PMTiles file. */
export async function buildTiles(layers: Layer[], options: string[]): Promise<Buffer> {
  const folder = await mkdtemp(join(tmpdir(), 'tiles-'));
  try {
    const output = join(folder, 'tiles.pmtiles');
    const inputs: string[] = [];
    for (const { name, features } of layers) {
      const file = join(folder, `${name}.ndjson`);
      await writeFile(file, features.join('\n'));
      inputs.push('--named-layer', `${name}:${file}`);
    }
    const process_ = spawn(
      'tippecanoe',
      ['--quiet', '--output', output, '--temporary-directory', folder, ...options, ...inputs],
      { stdio: 'inherit' },
    );
    const [code] = await once(process_, 'exit');
    if (code !== 0) throw new Error(`tippecanoe ended with code ${code}`);
    return await readFile(output);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
