import type { Plugin, PreviewServer, ViteDevServer } from 'vite';

// Run the hosted file handlers unchanged in both Vite servers.
export function localAssetRoute(
  path: string,
  handler: (request: Request) => Promise<Response>,
): Plugin {
  function install(server: ViteDevServer | PreviewServer) {
    server.middlewares.use(path, (req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      const request = new Request('http://localhost' + path + req.url, {
        method: req.method,
        headers: req.headers.range ? { range: req.headers.range } : {},
      });
      void handler(request).then(async response => {
        res.statusCode = response.status;
        response.headers.forEach((value, key) => res.setHeader(key, value));
        res.end(req.method === 'HEAD' ? undefined : new Uint8Array(await response.arrayBuffer()));
      }).catch(next);
    });
  }

  return { name: 'local-assets' + path, configureServer: install, configurePreviewServer: install };
}
