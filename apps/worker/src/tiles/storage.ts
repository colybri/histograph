import { AwsClient } from 'aws4fetch';
import { required } from '../environment.ts';

export interface Storage {
  put(path: string, data: Buffer | Blob | string, options: PutOptions): Promise<void>;
  /** Nothing if the file does not exist. */
  get(path: string): Promise<string | undefined>;
}

export interface PutOptions {
  type: string;
  /** Its name has the hash of its content, so it can be stored forever. */
  immutable: boolean;
}

/** The bucket of tiles, through S3. */
export class S3Storage implements Storage {
  readonly #client: AwsClient;
  readonly #bucket: string;

  constructor(options: { bucketUrl: string; accessKeyId: string; secretAccessKey: string }) {
    const { bucketUrl, ...credentials } = options;
    this.#client = new AwsClient({ ...credentials, service: 's3', region: 'auto' });
    this.#bucket = bucketUrl.replace(/\/$/, '');
  }

  async put(
    path: string,
    data: Buffer | Blob | string,
    { type, immutable }: PutOptions,
  ): Promise<void> {
    await this.#send(`${this.#bucket}/${path}`, data, {
      'content-type': type,
      'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'public, max-age=60',
    });
  }

  async get(path: string): Promise<string | undefined> {
    const url = `${this.#bucket}/${path}`;
    const response = await this.#client.fetch(url);
    if (response.status === 404) return undefined;
    if (!response.ok) throw new Error(`${url} answered ${response.status}`);
    return response.text();
  }

  /** In production Cloudflare publishes the bucket. The local one has to be opened here. */
  async allowPublicRead(): Promise<void> {
    const bucket = new URL(this.#bucket).pathname.slice(1);
    const policy = {
      Version: '2012-10-17',
      Statement: [
        {
          Effect: 'Allow',
          Principal: '*',
          Action: 's3:GetObject',
          Resource: `arn:aws:s3:::${bucket}/*`,
        },
      ],
    };
    await this.#send(`${this.#bucket}?policy`, JSON.stringify(policy));
    await this.#send(
      `${this.#bucket}?cors`,
      `<CORSConfiguration><CORSRule>
        <AllowedOrigin>*</AllowedOrigin><AllowedMethod>GET</AllowedMethod>
        <AllowedHeader>*</AllowedHeader><ExposeHeader>ETag</ExposeHeader>
      </CORSRule></CORSConfiguration>`,
    );
  }

  async #send(url: string, body: Buffer | Blob | string, headers: Record<string, string> = {}) {
    const content = Buffer.isBuffer(body) ? new Uint8Array(body) : body;
    const response = await this.#client.fetch(url, { method: 'PUT', body: content, headers });
    if (!response.ok) {
      throw new Error(`${url} answered ${response.status}: ${await response.text()}`);
    }
  }
}

export const storageFromEnvironment = () =>
  new S3Storage({
    bucketUrl: required('TILES_BUCKET_URL'),
    accessKeyId: required('S3_ACCESS_KEY'),
    secretAccessKey: required('S3_SECRET_KEY'),
  });
