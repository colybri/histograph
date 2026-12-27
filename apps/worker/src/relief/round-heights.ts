import sharp from 'sharp';

/**
 * How much the heights are rounded at each zoom, in metres. Nobody can tell on a map, and the
 * tiles weigh about half. From docs/trials/relief.md.
 */
export const stepAt = (zoom: number): number =>
  zoom <= 3 ? 32 : zoom <= 5 ? 16 : zoom === 6 ? 8 : 4;

/** Terrarium stores the height plus 32768 m, as red * 256 + green + blue / 256. */
const SEA_LEVEL = 32_768;

export function roundPixels(pixels: Uint8Array, channels: number, step: number): Uint8Array {
  const rounded = new Uint8Array((pixels.length / channels) * 3);
  for (let from = 0, to = 0; from < pixels.length; from += channels, to += 3) {
    const [red = 0, green = 0, blue = 0] = pixels.subarray(from, from + 3);
    const height = red * 256 + green + blue / 256 - SEA_LEVEL;
    const value = Math.round(height / step) * step + SEA_LEVEL;
    rounded[to] = value >> 8;
    rounded[to + 1] = value & 255;
  }
  return rounded;
}

export async function roundHeights(tile: Uint8Array, step: number): Promise<Buffer> {
  const { data, info } = await sharp(tile).raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  return (
    sharp(roundPixels(data, channels, step), { raw: { width, height, channels: 3 } })
      // More effort takes a third longer to save 2 %.
      .webp({ lossless: true, effort: 1 })
      .toBuffer()
  );
}
