import { createServer } from 'node:http';
import { readdirSync, createReadStream, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

export function serve(port = 0) {
  const root = resolve(process.env.ODYSSEY_MODELS || join(homedir(), 'Developer', 'SCmodels'));
  const models = new Map(
    (existsSync(root) ? readdirSync(root) : [])
      .filter((n) => /^[\w-]+\.glb$/i.test(n))
      .map((n) => [n.slice(0, -4).toLowerCase(), join(root, n)]),
  );
  const files = new Map([
    ['/', ['text/html', 'web/index.html']],
    ['/bundle.js', ['text/javascript', 'web/bundle.js']],
    ['/systems.css', ['text/css', 'web/systems.css']],
    ['/flight.css', ['text/css', 'web/flight.css']],
    ['/recorder.css', ['text/css', 'web/recorder.css']],
    ['/landing.css', ['text/css', 'web/landing.css']],
    ['/instruments.css', ['text/css', 'web/instruments.css']],
    ['/showcase.css', ['text/css', 'web/showcase.css']],
    ['/industry.css', ['text/css', 'web/industry.css']],
    ['/style.css', ['text/css', 'web/style.css']],
  ]);
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/models.json')
      return res
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify([...models.keys()].sort()));
    const id = /^\/models\/([\w-]+)\.glb$/.exec(url.pathname)?.[1];
    const [type, path] = files.get(url.pathname) || ['model/gltf-binary', models.get(id)];
    if (!path) return res.writeHead(404).end();
    res.setHeader('Content-Type', type);
    createReadStream(path)
      .on('error', () => res.destroy())
      .pipe(res);
  });
  return new Promise((done) =>
    server.listen(port, '127.0.0.1', () =>
      done({ server, url: 'http://127.0.0.1:' + server.address().port }),
    ),
  );
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { url } = await serve(Number(process.env.PORT || 4173));
  console.log('Odyssey demo · ' + url);
}
