import { download, type RemoteFile } from '../import/download.ts';
import { buildTiles } from './tippecanoe.ts';

export type BaseFiles = Record<'land' | 'lakes' | 'rivers', RemoteFile>;

interface Feature {
  properties: { featurecla: string; min_zoom?: number };
  geometry: { type: string } | null;
}

/** Coasts, rivers and lakes, without anything built by modern states. */
export async function buildBase(files: BaseFiles): Promise<Buffer> {
  const layer = async (name: keyof BaseFiles) => {
    const { features } = JSON.parse((await download(files[name])).toString()) as {
      features: Feature[];
    };
    return { name, features: features.filter(isTimeless).map(toLine) };
  };
  return buildTiles(await Promise.all([layer('land'), layer('lakes'), layer('rivers')]), [
    '-Z0',
    '-z8',
    '--no-feature-limit',
    '--no-tile-size-limit',
    '--detect-shared-borders',
  ]);
}

/** A reservoir is the work of the last two centuries. The river that crosses it stays. */
const isTimeless = ({ properties, geometry }: Feature) =>
  geometry !== null && properties.featurecla !== 'Reservoir';

const toLine = ({ properties, geometry }: Feature) =>
  JSON.stringify({
    type: 'Feature',
    properties: {},
    tippecanoe: { minzoom: Math.min(8, Math.max(0, Math.floor(properties.min_zoom ?? 0) - 1)) },
    geometry,
  });
