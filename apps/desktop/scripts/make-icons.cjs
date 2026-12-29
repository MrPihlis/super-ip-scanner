// Renders build/icon.svg to PNG at every size with Chromium (run with: electron scripts/make-icons.cjs)
// and writes the Windows .ico, the macOS/Linux PNGs and the runtime copies used by the window.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const svg = fs.readFileSync(path.join(root, 'build', 'icon.svg'));
const SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256, 512, 1024];
const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];

function ico(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pngs.length, 4);
  let offset = head.length;
  pngs.forEach(({ size, data }, i) => {
    const e = 6 + 16 * i;
    head.writeUInt8(size >= 256 ? 0 : size, e);
    head.writeUInt8(size >= 256 ? 0 : size, e + 1);
    head.writeUInt16LE(1, e + 4);
    head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(data.length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...pngs.map((p) => p.data)]);
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1024, height: 1024, frame: false, transparent: true, webPreferences: { offscreen: true } });
  const out = {};
  for (const size of SIZES) {
    const html = `<html><body style="margin:0;background:transparent;overflow:hidden"><img src="data:image/svg+xml;base64,${svg.toString('base64')}" width="${size}" height="${size}" style="display:block"></body></html>`;
    await win.loadURL('data:text/html;base64,' + Buffer.from(html).toString('base64'));
    await new Promise((r) => setTimeout(r, 150));
    let img = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size });
    const s = img.getSize();
    if (s.width !== size || s.height !== size) img = img.resize({ width: size, height: size, quality: 'best' });
    out[size] = img.toPNG();
  }
  const w = (rel, data) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), data);
  };
  w('build/icon.png', out[1024]);
  w('build/icon.ico', ico(ICO_SIZES.map((size) => ({ size, data: out[size] }))));
  for (const size of [16, 32, 48, 64, 128, 256, 512]) w(`build/icons/${size}x${size}.png`, out[size]);
  w('assets/icon.png', out[512]);
  w('assets/icon.ico', ico(ICO_SIZES.map((size) => ({ size, data: out[size] }))));
  console.log('icons written:', SIZES.join(', '));
  app.quit();
});
