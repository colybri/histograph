import { toAstronomicalYear } from '@histograph/domain';

/** What the project decides about the source: data/cliopatria.json. */
export interface CliopatriaRules {
  /** Composed records that are a historians' name for independent states, not a state. */
  groups: string[];
  /**
   * Different states that the source calls the same, told apart from a year on. The new name
   * is for their address: people still see the one of the source.
   */
  namesakes: { name: string; from: number; rename: string }[];
}

interface Properties {
  Name: string;
  FromYear: number;
  ToYear: number;
  Type: 'POLITY' | 'RELATION';
  Wikidata: string;
  Components: string;
}

export interface SourceRecord {
  properties: Properties;
  /** GeoJSON, untouched: PostGIS reads it. */
  geometry: string;
}

export interface ImportedTerritory {
  entity: string;
  from: number;
  to: number;
  composed: boolean;
  geometry: string;
  locator: string;
}

export interface ImportedEntity {
  /** The name in the source, which identifies it between imports. */
  key: string;
  name: string;
  kind: 'polity' | 'group';
  slug: string;
  wikidataId: string | null;
}

export interface ImportedRelation {
  subject: string;
  object: string;
  type: string;
  from: number;
  to: number;
  locator: string;
}

/** Reads the file line by line: the source writes one feature on each. */
export function* readRecords(file: Buffer): Generator<SourceRecord> {
  for (let start = 0; start < file.length; ) {
    const next = file.indexOf('\n', start);
    const end = next < 0 ? file.length : next;
    const line = file.toString('utf8', start, end).trim().replace(/,$/, '');
    start = end + 1;
    if (!line.startsWith('{ "type": "Feature",')) {
      // Anything else that looks like a feature means that the format has changed.
      if (/"Feature"/.test(line)) throw new Error(`Unexpected line: ${line.slice(0, 80)}`);
      continue;
    }
    const { properties, geometry } = JSON.parse(line);
    yield { properties, geometry: JSON.stringify(geometry) };
  }
}

/**
 * The source writes 1 BC as -1. It also has a few periods that end in a year 0, right before
 * another that starts in AD 1, so that 0 is 1 BC too.
 */
export function readYear(year: number): number {
  if (year === 0) return 0;
  return toAstronomicalYear(year < 0 ? { era: 'BC', year: -year } : { era: 'AD', year });
}

const isComposed = (name: string) => name.startsWith('(');
const withoutParentheses = (name: string) => name.replace(/^\((.*)\)$/, '$1');

export function toSlug(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f'’]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

const RELATIONS: [RegExp, string][] = [
  [/^Alliance between (.+) and (.+)$/, 'allied_with'],
  [/^Personal union of (.+) with (.+)$/, 'personal_union_with'],
  [/^(.+) nominally subject to (.+)$/, 'nominal_vassal_of'],
  [/^(.+) subject to (.+)$/, 'vassal_of'],
];

/** Turns the records of Cliopatria into entities, territories and relations. */
export class CliopatriaReader {
  readonly #rules: CliopatriaRules;
  readonly #years = new Map<string, Map<string, number>>();
  readonly #relations: (ImportedRelation & { bySourceName: boolean })[] = [];

  constructor(rules: CliopatriaRules) {
    this.#rules = rules;
  }

  /** Remembers the record, and returns its territory if the map has to store it. */
  add({ properties, geometry }: SourceRecord): ImportedTerritory | undefined {
    const { Name, Type, Wikidata, Components } = properties;
    const from = readYear(properties.FromYear);
    const to = readYear(properties.ToYear);
    const locator = `${Name}, ${properties.FromYear} to ${properties.ToYear}`;

    if (Type === 'RELATION') {
      // It repeats the area of its members, so only the relation counts.
      this.#relations.push({ ...parseRelation(Name), from, to, locator, bySourceName: true });
      return undefined;
    }

    const entity = this.#key(Name, from);
    const years = this.#years.get(entity) ?? new Map<string, number>();
    this.#years.set(entity, years.set(Wikidata, (years.get(Wikidata) ?? 0) + to - from + 1));

    const type = this.#rules.groups.includes(Name) ? 'belongs_to_group' : 'part_of';
    for (const member of Components.split(';').filter(Boolean)) {
      const subject = this.#key(member, from);
      this.#relations.push({
        subject,
        object: entity,
        type,
        from,
        to,
        locator,
        bySourceName: false,
      });
    }
    return { entity, from, to, composed: isComposed(Name), geometry, locator };
  }

  entities(): ImportedEntity[] {
    const slugs = new Set<string>();
    // An empire goes before its core, which the source calls the same, and keeps the simple address.
    const keys = [...this.#years.keys()].sort(
      (a, b) => Number(isComposed(b)) - Number(isComposed(a)) || (a < b ? -1 : 1),
    );
    return keys.map((key) => {
      const namesake = this.#rules.namesakes.find(({ rename }) => rename === key);
      const name = namesake?.name ?? withoutParentheses(key);
      const base = toSlug(withoutParentheses(key));
      const slug = slugs.has(base) ? `${base}-proper` : base;
      if (!slug || slugs.has(slug)) throw new Error(`Two entities share the address "${slug}"`);
      slugs.add(slug);
      return { key, name, slug, kind: this.#kind(key), wikidataId: this.#wikidataId(key) };
    });
  }

  relations(): ImportedRelation[] {
    const byLink = new Map<string, ImportedRelation[]>();
    for (const { bySourceName, ...relation } of this.#relations) {
      if (bySourceName) {
        relation.subject = this.#find(relation.subject, relation.from);
        relation.object = this.#find(relation.object, relation.from);
      }
      const link = [relation.subject, relation.object, relation.type].join('|');
      byLink.set(link, [...(byLink.get(link) ?? []), relation]);
    }
    return [...byLink.values()].flatMap(joinPeriods);
  }

  #key(name: string, year: number): string {
    const namesake = this.#rules.namesakes.find((n) => n.name === name && year >= readYear(n.from));
    return namesake?.rename ?? name;
  }

  /** Relations drop the parentheses of a composed state, unless there is another without them. */
  #find(name: string, year: number): string {
    const key = this.#key(name, year);
    const found = [key, `(${key})`].find((candidate) => this.#years.has(candidate));
    if (!found) throw new Error(`A relation names "${name}", which has no territory`);
    return found;
  }

  #kind(key: string): ImportedEntity['kind'] {
    return this.#rules.groups.includes(key) ? 'group' : 'polity';
  }

  /** The source changes it by period; the entity keeps the one that covers more years. */
  #wikidataId(key: string): string | null {
    const [longest] = [...(this.#years.get(key) ?? [])].sort((a, b) => b[1] - a[1]);
    return longest?.[0] || null;
  }
}

function parseRelation(name: string): Pick<ImportedRelation, 'subject' | 'object' | 'type'> {
  for (const [pattern, type] of RELATIONS) {
    const [, subject, object] = pattern.exec(withoutParentheses(name)) ?? [];
    if (subject && object) return { subject, object, type };
  }
  throw new Error(`Unknown kind of relation: ${name}`);
}

/** The source splits a period whenever a border moves. */
function joinPeriods(relations: ImportedRelation[]): ImportedRelation[] {
  const joined: ImportedRelation[] = [];
  for (const relation of relations.sort((a, b) => a.from - b.from)) {
    const last = joined.at(-1);
    if (last && relation.from <= last.to + 1) last.to = Math.max(last.to, relation.to);
    else joined.push({ ...relation });
  }
  return joined;
}
