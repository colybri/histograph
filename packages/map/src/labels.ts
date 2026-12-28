import type { Territory } from './data.ts';

export const MIN_LABEL_SIZE = 11;
export const MAX_LABEL_SIZE = 26;

export interface Label {
  type: 'Feature';
  geometry: { type: 'Point'; coordinates: [number, number] };
  properties: {
    name: string;
    composed: boolean;
    area: number;
    /** Size of the letters that fills the territory at zoom 0. It doubles at every level. */
    size: number;
    /** Of another state than the one that stands out. */
    dim: boolean;
  };
}

/** World width in pixels at zoom 0. */
const WORLD = 512;
/** A letter is about half as wide as tall, and a name can be about twice as wide as the free circle. */
const FIT = (2 * 2.2) / 0.5;

/**
 * A name for each territory. When the core of an empire has the same name it goes once, on the
 * core: the name of France belongs on France, not on its largest colony.
 */
export function toLabels(
  territories: readonly Territory[],
  isDim: (territory: Territory) => boolean = () => false,
): Label[] {
  const isCore = ({ name, realm, slug, cardSlug }: Territory) =>
    name === realm && cardSlug !== slug;
  const cores = new Map(territories.filter(isCore).map((t) => [t.name, t]));
  return territories
    .filter((territory) => !isCore(territory))
    .map((territory) => {
      const { name, composed, areaKm2 } = territory;
      const { center, radius } = (composed && cores.get(name)) || territory;
      // Long names break into lines of about 12 letters.
      const letters = Math.max(4, Math.min(name.length, 12));
      return {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: center },
        properties: {
          ...{ name, composed, area: areaKm2, dim: isDim(territory) },
          size: (radius * WORLD * FIT) / letters,
        },
      };
    });
}
