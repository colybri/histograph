import type { ExpressionSpecification, HillshadeLayerSpecification } from 'maplibre-gl';
import type { Theme } from './theme.ts';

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
export const LIGHTNESS = [42, 52, 62];
/** With the light theme the land is pale, and the colour is in the borders. */
const PALE = [76, 83, 89];

/** What the map draws with. The style reads each colour from the state of the map: see `themed`. */
interface Palette {
  land: string;
  sea: string;
  /** Of rivers and lakes. */
  water: string;
  coast: string;
  ink: string;
  /** Around the names, and inside the marks. */
  paper: string;
  halo: string;
  /** Of the names of places and of peoples, to tell them from the ones of states and cities. */
  toponyms: string;
  ethnonyms: string;
  /** Of the classes of routes, which also have a mark each, without counting on the colour. */
  trade: string;
  military: string;
  exploration: string;
  migration: string;
  cultural: string;
  road: string;
  river: string;
  /** Of the marks of the events, whose drawings tell their kinds apart. */
  event: string;
  shadow: string;
  highlight: string;
  /** Of the borders of the state whose evolution is being seen. */
  lit: string;
  /** Of the names of the states. */
  font: string[];
  /** Of the rest of the names. */
  smallFont: string[];
}

export const PALETTES: Record<Theme, Palette> = {
  light: {
    land: '#fafaf7',
    sea: '#d3e8ea',
    water: '#7db2bc',
    coast: '#33616c',
    ink: '#16202a',
    paper: '#ffffff',
    halo: 'rgba(255, 255, 255, 0.88)',
    toponyms: '#7a3d0c',
    ethnonyms: '#4b2c83',
    trade: '#8a5200',
    military: '#a3142e',
    exploration: '#1d6b35',
    migration: '#5b2a9c',
    cultural: '#a81e72',
    road: '#3d3d3d',
    river: '#14507a',
    event: '#9c1236',
    shadow: 'rgba(22, 32, 42, 0.6)',
    highlight: 'rgba(255, 255, 255, 0.6)',
    lit: '#b3153c',
    font: ['Newsreader Semibold'],
    smallFont: ['Public Medium'],
  },
  dark: {
    land: '#39324a',
    sea: '#17121f',
    water: '#4c4663',
    coast: '#7f759a',
    ink: '#ffffff',
    paper: '#17121f',
    halo: 'rgba(23, 18, 31, 0.82)',
    toponyms: '#ffe2b8',
    ethnonyms: '#d9c6ff',
    trade: '#ffd86b',
    military: '#ff8f85',
    exploration: '#7fe0a0',
    migration: '#c9b0ff',
    cultural: '#ff9fd6',
    road: '#e6e6ee',
    river: '#8fd0f5',
    event: '#ff9d7d',
    shadow: 'rgba(10, 6, 16, 0.85)',
    highlight: 'rgba(255, 240, 230, 0.3)',
    lit: '#fff3ec',
    font: ['Hanken Semibold'],
    smallFont: ['Hanken Semibold'],
  },
};
/** The rest of the world while the evolution of a state is being seen. */
const IN_SHADOW: Record<Theme, Partial<Palette>> = {
  light: { land: '#a3acb2', sea: '#87a0a7', water: '#75919a', coast: '#536a73' },
  dark: { land: '#1f1a2a', sea: '#0c0911', water: '#2a2538', coast: '#3d3650' },
};
/** For what is only drawn in one theme: the maps of the panel and the ground of a battle. */
export const { ink: INK, paper: PAPER, sea: SEA, event: EVENT_INK } = PALETTES.light;
export const FONT = 'Public Medium';

/** Reads it from the state of the map, so that changing the theme only changes that state. */
export const themed = (key: keyof Palette): ExpressionSpecification => ['global-state', key];
const byTheme = (light: ExpressionSpecification, dark: ExpressionSpecification) =>
  ['case', ['==', ['global-state', 'theme'], 'dark'], dark, light] as ExpressionSpecification;
/** The map only takes fonts written in the expression itself. */
export const themedFont = (key: 'font' | 'smallFont'): ExpressionSpecification =>
  byTheme(['literal', PALETTES.light[key]], ['literal', PALETTES.dark[key]]);
/** The state of the map with a theme, and in shadow or not. */
export const stateOf = (theme: Theme, inShadow = false): Record<string, unknown> => ({
  theme,
  ...PALETTES[theme],
  ...(inShadow && IN_SHADOW[theme]),
});

/** Lit from the north-west, as printed maps are. */
export const RELIEF: NonNullable<HillshadeLayerSpecification['paint']> = {
  'hillshade-method': 'standard',
  'hillshade-illumination-direction': 315,
  'hillshade-exaggeration': ['interpolate', ['linear'], ['zoom'], 0, 0.55, 4, 0.5, 8, 0.4],
  'hillshade-shadow-color': themed('shadow'),
  'hillshade-highlight-color': themed('highlight'),
  'hillshade-accent-color': themed('shadow'),
};

const hsl = (hue: number, lightness = 52): string => {
  const [h, s] = HUES[hue] ?? [0, 0];
  return `hsl(${h}, ${s}%, ${lightness}%)`;
};
export const colourOf = (hue: number, shade: number): string => hsl(hue, LIGHTNESS[shade]);

/** The most sides that a war has. */
export const MAX_SIDES = 10;
/** Of the sides of a war, while it is open. Its card says which is which. */
const SIDES = ['#2b6496', '#b23a24', '#4f7a34', '#7b4f93', '#b07a1c', '#3f7f7c'];
/** Counting from 1. */
export const sideColour = (side: number): string => SIDES[(side - 1) % SIDES.length] ?? INK;
/** Of the arrow of an army: the one of its side, or the ink if it has none, which is 0. */
export const armyColour = (side: number, theme: Theme): string =>
  side > 0 ? sideColour(side) : PALETTES[theme].ink;
/** Each side with its colour, for a `match`. */
export const SIDE_COLOURS = Array.from({ length: MAX_SIDES }, (_, i) => [
  i + 1,
  sideColour(i + 1),
]).flat();
/** Of the way of an army: the one of its side, or the ink if it has none, which is 0. */
export const wayColour = [
  'match',
  ['get', 'side'],
  ...SIDE_COLOURS,
  themed('ink'),
] as unknown as ExpressionSpecification;

/** Reads `hue` and `shade` from the tiles. */
const byColour = (lightness: number[]) =>
  [
    'match',
    ['+', ['*', ['get', 'hue'], LIGHTNESS.length], ['get', 'shade']],
    ...HUES.flatMap((_, hue) =>
      lightness.flatMap((value, shade) => [hue * LIGHTNESS.length + shade, hsl(hue, value)]),
    ),
    '#888',
  ] as unknown as ExpressionSpecification;
const territoryColour = byTheme(byColour(PALE), byColour(LIGHTNESS));
/** One value for the state whose evolution is being seen, and another for the rest. */
export const whenLit = <T extends number | ExpressionSpecification>(lit: T, other: T) =>
  ['case', ['boolean', ['feature-state', 'lit'], false], lit, other] as ExpressionSpecification;
/** Of the borders of a territory. */
export const borderColour = whenLit(themed('lit'), byTheme(byColour(LIGHTNESS), themed('sea')));

/** The colour of its side, if there is one, or its own. */
export const shownColour = [
  'match',
  ['coalesce', ['feature-state', 'side'], 0],
  ...SIDE_COLOURS,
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
