#!/usr/bin/env node
/** Development entry point: runs the engine alone so the UI can be served by Vite (npm run dev). */
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { startServer, VERSION } from './server.js';

const argv = process.argv.slice(2);
const opt = (n: string) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const here = path.dirname(fileURLToPath(import.meta.url));
const web = [opt('web'), path.resolve(here, '../../../apps/web/dist')].find((c) => c && existsSync(path.join(c, 'index.html')));
const s = await startServer({ port: Number(opt('port') ?? 7878), dev: argv.includes('--dev'), webRoot: web });
console.log(`\n  \x1b[96m◉ SUPER IP SCANNER\x1b[0m engine v${VERSION} → ${s.url}${argv.includes('--dev') ? '  (dev token: "dev")' : `  token: ${s.token}`}\n`);
