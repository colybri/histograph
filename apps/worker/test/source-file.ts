interface TestRecord {
  name: string;
  from: number;
  to: number;
  components?: string;
  wikidata?: string;
  relation?: boolean;
  /** West, south, east and north. */
  box?: [number, number, number, number];
}

/** A file written like the one of Cliopatria, with rectangular states. */
export function sourceFile(records: TestRecord[]): Buffer {
  const features = records.map((record) => {
    const { name, from, to, components = '', wikidata = 'Q1', relation = false } = record;
    const [w, s, e, n] = record.box ?? [0, 0, 10, 10];
    const properties = {
      Name: name,
      FromYear: from,
      ToYear: to,
      Type: relation ? 'RELATION' : 'POLITY',
      Wikidata: wikidata,
      Components: components,
    };
    const ring = `[[${w},${s}],[${e},${s}],[${e},${n}],[${w},${n}],[${w},${s}]]`;
    return `{ "type": "Feature", "properties": ${JSON.stringify(properties)}, "geometry": { "type": "Polygon", "coordinates": [${ring}] } }`;
  });
  return Buffer.from(
    `{\n"type": "FeatureCollection",\n"features": [\n${features.join(',\n')}\n]\n}\n`,
  );
}
