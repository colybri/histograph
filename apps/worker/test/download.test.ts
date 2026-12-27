import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { deflateRawSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { fetchFile, unzipSingle } from '../src/import/download.ts';
import { stableId } from '../src/import/source.ts';

/** The least that a zip needs. The sizes only come in the index, as some programs write it. */
function zip(content: string): Buffer {
  const data = deflateRawSync(content);
  const name = Buffer.from('file.txt');
  const local = Buffer.alloc(30);
  local.write('PK\x03\x04', 'latin1');
  local.writeUInt16LE(name.length, 26);
  const entry = Buffer.alloc(46);
  entry.write('PK\x01\x02', 'latin1');
  entry.writeUInt16LE(8, 10);
  entry.writeUInt32LE(data.length, 20);
  entry.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(local.length + name.length + data.length, 16);
  return Buffer.concat([local, name, data, entry, name, end]);
}

it('unzips a file', () => {
  expect(unzipSingle(zip('Súmer')).toString()).toBe('Súmer');
  expect(() => unzipSingle(Buffer.from('not a zip'))).toThrow('exactly one file');
});

it('gives the same id to the same key', () => {
  expect(stableId('a', 'b')).toBe(stableId('a', 'b'));
  expect(stableId('a', 'b')).not.toBe(stableId('ab', ''));
  expect(stableId('a', 'b')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-/);
});

/** A server that gives these answers in turn, and repeats the last one. */
async function answering(statuses: number[]) {
  let requests = 0;
  const server = createServer((_, response) => {
    response.statusCode = statuses[Math.min(requests++, statuses.length - 1)] ?? 200;
    response.end('content');
  });
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
    requests: () => requests,
    [Symbol.dispose]: () => void server.close(),
  };
}

it('downloads again when the server is busy', async () => {
  using server = await answering([503, 429, 200]);
  expect((await fetchFile(server.url, [1, 1, 1])).toString()).toBe('content');
  expect(server.requests()).toBe(3);
});

it('gives up on a server that stays down, and at once on a missing file', async () => {
  using down = await answering([503]);
  await expect(fetchFile(down.url, [1, 1])).rejects.toThrow('answered 503');
  expect(down.requests()).toBe(3);
  using missing = await answering([404]);
  await expect(fetchFile(missing.url, [1, 1])).rejects.toThrow('answered 404');
  expect(missing.requests()).toBe(1);
});
