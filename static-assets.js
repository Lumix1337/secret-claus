import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';

const compress = promisify(gzip);

function acceptsGzip(header = '') {
  const encodings = new Map(header.toLowerCase().split(',').map((entry) => {
    const [encoding, quality = 'q=1'] = entry.split(';');
    return [encoding.trim(), Number(quality.split('=')[1])];
  }));
  return (encodings.get('gzip') ?? encodings.get('*') ?? 0) > 0;
}

function assetFor(path) {
  if (path === '/') return { filename: 'index.html', type: 'text/html' };
  if (path === '/favicon.svg') return { filename: 'favicon.svg', type: 'image/svg+xml' };
  if (/^\/fonts\/[\w-]+\.woff2$/.test(path)) return { filename: path.slice(1), type: 'font/woff2' };
  const extension = path.match(/^\/assets\/[\w.-]+\.(js|css)$/)?.[1];
  if (extension) return { filename: path.slice(1), type: extension === 'js' ? 'text/javascript' : 'text/css' };
}

export function staticAssets(directory) {
  const cache = new Map();

  async function serve(path, asset, request, response) {
    const url = new URL(asset.filename, directory);
    const file = await stat(url).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (!file?.isFile()) return false;
    const { size, mtimeMs, ctimeMs, ino } = file;
    const version = [mtimeMs, ctimeMs, ino, size].join(':');
    const text = asset.type.startsWith('text/');
    let entry = cache.get(path);
    if (entry?.version !== version) {
      const data = readFile(url).then(async (body) => ({
        body, gzip: text ? await compress(body) : null,
        hash: createHash('sha256').update(body).digest('base64url'),
      }));
      entry = { version, data };
      cache.set(path, entry);
    }

    let data;
    try {
      data = await entry.data;
    } catch (error) {
      if (cache.get(path) === entry) cache.delete(path);
      throw error;
    }

    const zipped = text && acceptsGzip(request.headers['accept-encoding']);
    const body = zipped ? data.gzip : data.body;
    const etag = '"' + data.hash + (zipped ? '-gzip' : '') + '"';
    response.setHeader('Content-Type', asset.type + (text ? '; charset=utf-8' : ''));
    response.setHeader('Cache-Control', 'public, no-cache');
    response.setHeader('ETag', etag);
    if (text) response.setHeader('Vary', 'Accept-Encoding');
    const validators = request.headers['if-none-match']?.split(',').map((tag) => tag.trim().replace(/^W\//, ''));
    if (validators?.includes('*') || validators?.includes(etag)) {
      response.statusCode = 304;
      response.end();
    } else {
      if (zipped) response.setHeader('Content-Encoding', 'gzip');
      response.setHeader('Content-Length', body.length);
      response.end(request.method === 'HEAD' ? undefined : body);
    }
    return true;
  }

  return (path, request, response) => {
    const asset = assetFor(path);
    if (asset && (request.method === 'GET' || request.method === 'HEAD')) return serve(path, asset, request, response);
  };
}
