import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Worker, parentPort, workerData } from 'node:worker_threads';
import { createServer } from 'node:http';
import { apply, change, status } from './install.mjs';
import { layers, tops } from './layers.mjs';
import { machineFor, setup } from './machine.mjs';
import { restore } from './transaction.mjs';
import { update } from './update.mjs';
import { configure, files, readFile, saveFile } from './workspace.mjs';

const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ...['style', 'overview', 'skills', 'editor', 'settings', 'changes'].map(name => ['/' + name + '.css', [name + '.css', 'text/css']]),
  ...['page', 'app', 'ui', 'visual', 'overview', 'skills', 'imports', 'settings', 'changes', 'editor', 'tree', 'diff']
    .map(name => ['/' + name + '.js', [name + '.js', 'text/javascript']]),
]);

// The synchronous Git calls in a preview must not stall saves or local installs.
if (workerData?.checkUpdates) {
  parentPort.postMessage(update(workerData.root, workerData.home, { expected: null }));
}

function checkUpdates(root, home) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { checkUpdates: true, root, home } });
    worker.once('message', resolve);
    worker.once('error', reject);
  });
}

function dispatch(root, home, request) {
  const { op, variant, layer, skill, file, source, overrides, expected, replace = [], append = [] } = request;
  const machine = machineFor(root, home);
  if (!machine) {
    const options = tops(layers(root));
    if (!variant && options.length > 1 && op === 'status') return { options };
    if (variant && !options.includes(variant)) throw Error('Choose a top layer: ' + options.join(', '));
  }
  switch (op) {
    case 'status': return status(root, home, request);
    case 'files': return files(root, home, request);
    case 'read': return readFile(root, home, request);
    case 'save': return saveFile(root, home, request);
    case 'switch': case 'setting': return configure(root, home, request);
    case 'import': return change(root, home, op, request.skills, { variant, layer });
    case 'copy': case 'reviewed':
      if (op === 'reviewed' && !Array.isArray(overrides)) throw Error('Review the current changes first');
      return change(root, home, op, file ? skill + '/' + file : skill, { variant, layer, source, overrides });
  }
  if (!machine) throw Error('Only the registered checkout can install');
  switch (op) {
    case 'setup':
      if (!Array.isArray(request.homes)) throw Error('Invalid homes');
      return setup(root, home, { homes: request.homes, variant });
    case 'restore':
      if (!expected) throw Error('Missing backup ID');
      return restore(home, expected);
    case 'apply': case 'update':
      if (!Array.isArray(replace) || !Array.isArray(append)) throw Error('Invalid conflict choices');
      if (op === 'update' && !expected) return checkUpdates(root, home);
      return (op === 'update' ? update : apply)(root, home, { expected: expected ?? null, yes: !!expected, replace, append });
    default: throw Error('Unknown command');
  }
}

export async function serve(root, home, variant) {
  const token = randomBytes(32).toString('hex');
  let origin;
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    const deny = () => res.writeHead(403).end('{"error":"Access denied"}');
    if ('http://' + req.headers.host !== origin || req.headers.origin && req.headers.origin !== origin) return deny();
    try {
      if (req.method === 'GET' && assets.has(req.url)) {
        const [file, type] = assets.get(req.url);
        const bytes = readFileSync(new URL(file, import.meta.url));
        return res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' }).end(bytes);
      }
      if (req.method !== 'POST' || req.url !== '/api' || req.headers.origin !== origin ||
          req.headers['x-stack-token'] !== token || req.headers['content-type'] !== 'application/json') return deny();
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 8 * 1024 * 1024) return res.writeHead(413).end('{"error":"Request too large"}');
        chunks.push(chunk);
      }
      const result = await dispatch(root, home, { variant, ...JSON.parse(Buffer.concat(chunks)) });
      res.end(JSON.stringify(result ?? null));
    } catch (error) {
      res.writeHead(400).end(JSON.stringify({ error: error.message }));
    }
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + server.address().port;
  return { server, url: origin + '/#' + token };
}

export async function open(root, home, options) {
  const { url } = await serve(root, home, options.variant);
  console.log(url);
  console.log('Press Ctrl+C here to stop the server.');
  if (options['no-browser']) return;
  const [command, ...args] = process.platform === 'win32' ? ['rundll32.exe', 'url.dll,FileProtocolHandler']
    : [process.platform === 'darwin' ? 'open' : 'xdg-open'];
  const child = spawn(command, [...args, url], { windowsHide: true, stdio: 'ignore' });
  child.on('error', error => console.error(error.message));
  child.unref();
}
