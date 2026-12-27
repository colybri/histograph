import { PMTiles, type RangeResponse, type Source } from 'pmtiles';

class BufferSource implements Source {
  readonly #data: Buffer;

  constructor(data: Buffer) {
    this.#data = data;
  }

  getKey(): string {
    return 'buffer';
  }

  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    return { data: new Uint8Array(this.#data.subarray(offset, offset + length)).buffer };
  }
}

/** The heaviest tile of a PMTiles file, in compressed bytes. */
export async function heaviestTile(file: Buffer): Promise<number> {
  const source = new BufferSource(file);
  const archive = new PMTiles(source);
  const header = await archive.getHeader();
  let heaviest = 0;
  const visit = async (offset: number, length: number): Promise<void> => {
    for (const entry of await archive.cache.getDirectory(source, offset, length, header)) {
      // An entry without a run of tiles points to another directory.
      if (entry.runLength > 0) heaviest = Math.max(heaviest, entry.length);
      else await visit((header.leafDirectoryOffset ?? 0) + entry.offset, entry.length);
    }
  };
  await visit(header.rootDirectoryOffset, header.rootDirectoryLength);
  return heaviest;
}
