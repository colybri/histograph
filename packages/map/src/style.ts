import type { ExpressionSpecification, HillshadeLayerSpecification } from 'maplibre-gl';

/** Twelve hues that stay apart from the sea and the bare land, as [hue, saturation]. */
export const HUES: [number, number][] = [
  [8, 58],
  [205, 42],
  [84, 36],
  [280, 28],
  [36, 72],
  [172, 36],
  [335, 42],
  [55, 56],
  [235, 36],
  [125, 28],
  [20, 40],
  [305, 26],
];
/** The members of an empire share its hue: the middle shade is the one of independent states. */
export const LIGHTNESS = [44, 55, 66];

export const SEA = '#1d4256';
export const LAND = '#e9dfc9';
export const WATER = '#3a6d85';
/** Of the names of places and of peoples, to tell them from the ones of states and cities. */
export const NAME_INK = { toponyms: '#7a3418', ethnonyms: '#4a3473' };
/** Of the routes. The lines of each kind are also different, without counting on the colour. */
export const ROUTE_INK = { road: '#8a2b12', river: '#14507a', trade: '#6b4a00' };
/** Of the marks of the events, whose drawings tell their kinds apart. */
export const EVENT_INK = '#7d1a1a';
export const INK = '#2a1d14';
export const PAPER = '#f6efdf';
export const FONT = 'Alegreya Sans';

/** Lit from the north-west, as printed maps are. */
export const RELIEF: NonNullable<HillshadeLayerSpecification['paint']> = {
  'hillshade-method': 'standard',
  'hillshade-illumination-direction': 315,
  'hillshade-exaggeration': ['interpolate', ['linear'], ['zoom'], 0, 0.55, 4, 0.5, 8, 0.4],
  'hillshade-shadow-color': 'rgba(42, 29, 20, 0.85)',
  'hillshade-highlight-color': 'rgba(255, 248, 230, 0.55)',
  'hillshade-accent-color': 'rgba(42, 29, 20, 0.35)',
};

export const colourOf = (hue: number, shade: number): string => {
  const [h, s] = HUES[hue] ?? [0, 0];
  return `hsl(${h}, ${s}%, ${LIGHTNESS[shade] ?? 55}%)`;
};

/** The most sides that a war has. */
export const MAX_SIDES = 10;
/** Of the sides of a war, while it is open. Its card says which is which. */
const SIDES = ['#2b6496', '#b23a24', '#4f7a34', '#7b4f93', '#b07a1c', '#3f7f7c'];
/** Counting from 1. */
export const sideColour = (side: number): string => SIDES[(side - 1) % SIDES.length] ?? INK;
/** Of the way of an army: the one of its side, or the ink if it has none, which is 0. */
export const wayColour = (side: number): string => (side > 0 ? sideColour(side) : INK);

/** Reads `hue` and `shade` from the tiles. */
export const territoryColour = [
  'match',
  ['+', ['*', ['get', 'hue'], LIGHTNESS.length], ['get', 'shade']],
  ...HUES.flatMap((_, hue) =>
    LIGHTNESS.flatMap((_, shade) => [hue * LIGHTNESS.length + shade, colourOf(hue, shade)]),
  ),
  '#888',
] as unknown as ExpressionSpecification;

/** The colour of its side, if there is one, or its own. */
export const shownColour = [
  'match',
  ['coalesce', ['feature-state', 'side'], 0],
  ...Array.from({ length: MAX_SIDES }, (_, i) => [i + 1, sideColour(i + 1)]).flat(),
  territoryColour,
] as unknown as ExpressionSpecification;

/** One value for the borders that match the ones of today, and another for the approximate ones. */
export const whenExact = (exact: number, approximate: number): ExpressionSpecification => [
  'case',
  ['boolean', ['get', 'exact'], false],
  exact,
  approximate,
];

/**
 * The tiles hold a whole epoch. Only the territories of the chosen year are turned on, and the
 * dim ones give way to the state whose evolution is being seen.
 */
export const whenOn = (value: number): ExpressionSpecification => [
  'case',
  ['boolean', ['feature-state', 'on'], false],
  ['case', ['boolean', ['feature-state', 'dim'], false], value * 0.3, value],
  0,
];
