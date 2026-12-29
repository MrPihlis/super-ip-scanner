// Super IP Scanner — Electron shell. The scanning engine runs inside the main process
// (bound to 127.0.0.1 with a random token) and the window loads the bundled web UI from it.
const { app, BrowserWindow, shell, Menu, dialog, ipcMain, nativeImage } = require('electron');
const fs = require('node:fs/promises');
const net = require('node:net');
const tls = require('node:tls');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const APP_NAME = 'Super IP Scanner';
const APP_ID = 'com.superipscanner.desktop';
const packaged = app.isPackaged;
const enginePath = packaged
  ? path.join(process.resourcesPath, 'engine', 'index.js')
  : path.join(__dirname, '..', '..', 'packages', 'engine', 'dist', 'index.js');
const webRoot = packaged ? path.join(process.resourcesPath, 'web') : path.join(__dirname, '..', 'web', 'dist');
// Our sonar mark everywhere (window, taskbar/dock, Alt+Tab, About) — never Electron's default icon.
const ICON = path.join(__dirname, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png');

app.setName(APP_NAME);
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);
app.setAboutPanelOptions({
  applicationName: APP_NAME,
  applicationVersion: app.getVersion(),
  authors: ['Mehmet (B1tPhant0m) Pıhlıs'],
  copyright: `© ${new Date().getFullYear()} Mehmet (B1tPhant0m) Pıhlıs`,
  iconPath: path.join(__dirname, 'assets', 'icon.png'),
});

/**
 * Language/theme chosen in the Windows setup. The installer writes resources/setup-prefs.json; the
 * "run without installing" mode passes --sip-prefs=<base64 JSON>. Each choice carries an id so the UI
 * applies it exactly once and the user's later changes in the app are kept.
 */
function readSetupPrefs() {
  const LANGS = new Set(['en', 'de', 'fr', 'es', 'it', 'pt', 'pt-BR', 'nl', 'pl', 'ru', 'tr', 'ar', 'fa', 'zh', 'ja', 'ko']);
  let raw;
  const arg = process.argv.find((a) => a.startsWith('--sip-prefs='));
  try {
    if (arg) raw = JSON.parse(Buffer.from(arg.slice(12), 'base64').toString('utf8'));
    else if (packaged) raw = JSON.parse(require('node:fs').readFileSync(path.join(process.resourcesPath, 'setup-prefs.json'), 'utf8'));
  } catch {
    return null;
  }
  if (!raw || typeof raw.id !== 'string') return null;
  return {
    id: raw.id.slice(0, 64),
    lang: LANGS.has(raw.lang) ? raw.lang : undefined,
    theme: ['system', 'dark', 'light'].includes(raw.theme) ? raw.theme : undefined,
  };
}
const setupPrefs = readSetupPrefs();
ipcMain.on('sip:setupPrefs', (e) => {
  e.returnValue = fromOurUi(e) ? setupPrefs : null;
});

let server;
let win;
let lastDir;
/** Files this session saved: the only paths "Show in folder" may reveal. */
const savedFiles = new Set();

async function createWindow() {
  const engine = await import(pathToFileURL(enginePath).href);
  server = await engine.startServer({ port: 0, webRoot });

  win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 980,
    minHeight: 640,
    backgroundColor: '#04060b',
    title: APP_NAME,
    icon: nativeImage.createFromPath(ICON),
    show: false,
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, preload: path.join(__dirname, 'preload.cjs') },
  });
  win.once('ready-to-show', () => win.show());
  // Open http(s) links (e.g. a device's web UI from the port list) in the system browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(server.url)) e.preventDefault();
  });
  await win.loadURL(server.url);
  if (process.platform === 'darwin') app.dock?.setIcon(path.join(__dirname, 'assets', 'icon.png'));

  // The UI itself is localized and switches language live, so the native menu only uses
  // role items (labelled by the OS in its own language). Windows/Linux get no menu bar.
  Menu.setApplicationMenu(
    process.platform === 'darwin'
      ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }])
      : null,
  );
}

const fromOurUi = (e) => !!server && (e.senderFrame?.url ?? '').startsWith(server.url);
const KINDS = new Set(['csv', 'xlsx', 'json', 'html', 'pdf']);

/** Renders the report HTML with Chromium's print engine in an isolated, script-less window. */
async function renderPdf(html) {
  const tmp = path.join(os.tmpdir(), `sip-report-${process.pid}-${Date.now()}.html`);
  await fs.writeFile(tmp, html, 'utf8');
  const pdfWin = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false, contextIsolation: true } });
  pdfWin.webContents.on('will-navigate', (e) => e.preventDefault());
  try {
    await pdfWin.loadFile(tmp);
    return await pdfWin.webContents.printToPDF({ printBackground: true, landscape: true, pageSize: 'A4', preferCSSPageSize: true, margins: { marginType: 'none' } });
  } finally {
    pdfWin.destroy();
    fs.rm(tmp, { force: true }).catch(() => {});
  }
}

ipcMain.handle('sip:save', async (e, req) => {
  if (!fromOurUi(e) || !req || !KINDS.has(req.kind) || typeof req.name !== 'string') throw new Error('rejected');
  const name = path.basename(req.name);
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    defaultPath: path.join(lastDir ?? app.getPath('documents'), name),
    filters: [{ name: String(req.filterName || req.kind.toUpperCase()), extensions: [req.kind] }],
  });
  if (canceled || !filePath) return { canceled: true };
  const body = req.kind === 'pdf' ? await renderPdf(String(req.data)) : typeof req.data === 'string' ? Buffer.from(req.data, 'utf8') : Buffer.from(req.data);
  await fs.writeFile(filePath, body);
  lastDir = path.dirname(filePath);
  savedFiles.add(filePath);
  return { path: filePath };
});

ipcMain.handle('sip:show', (e, filePath) => {
  if (fromOurUi(e) && savedFiles.has(filePath)) shell.showItemInFolder(filePath);
});

/** Local-network IPv4 only (RFC 1918 + link-local): shares are never opened on internet hosts. */
function isLocalIPv4(ip) {
  if (typeof ip !== 'string' || !/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.test(ip)) return false;
  const [a, b, c, d] = ip.split('.').map(Number);
  if ([a, b, c, d].some((n) => n > 255)) return false;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}

/** One plain TCP connect to the SMB port, so an unreachable host gets a clear message instead of a long OS wait. */
function smbReachable(ip, timeoutMs = 2000) {
  return new Promise((resolve) => {
    const sock = net.connect({ host: ip, port: 445 });
    const done = (ok) => {
      sock.destroy();
      resolve(ok);
    };
    sock.setTimeout(timeoutMs, () => done(false));
    sock.once('connect', () => done(true));
    sock.once('error', () => done(false));
  });
}

// Opens the target's share list in the system file manager (\\ip in File Explorer, smb://ip in Finder / Linux).
// Authentication, if the device asks for it, is handled by the operating system's own credential prompt.
ipcMain.handle('sip:openShares', async (e, ip) => {
  if (!fromOurUi(e) || !isLocalIPv4(ip)) throw new Error('rejected');
  if (!(await smbReachable(ip))) return { ok: false, code: 'no-smb' };
  try {
    if (process.platform === 'win32') {
      const err = await shell.openPath(`\\\\${ip}`);
      return err ? { ok: false, code: 'failed', msg: err } : { ok: true };
    }
    await shell.openExternal(`smb://${ip}/`);
    return { ok: true };
  } catch (err) {
    return { ok: false, code: 'failed', msg: String(err?.message ?? err) };
  }
});

/** Port 80: a plain HEAD request must get an HTTP status line back (an open port alone is not a web UI). */
function httpAnswers(ip, timeoutMs = 2500) {
  return new Promise((resolve) => {
    let buf = '';
    const sock = net.connect({ host: ip, port: 80 });
    const done = (ok) => {
      sock.destroy();
      resolve(ok);
    };
    sock.setTimeout(timeoutMs, () => done(/^HTTP\/\d/.test(buf)));
    sock.once('connect', () => sock.write(`HEAD / HTTP/1.0\r\nHost: ${ip}\r\nUser-Agent: SuperIPScanner\r\nConnection: close\r\n\r\n`));
    sock.on('data', (d) => {
      buf += d.toString('latin1');
      if (buf.length >= 5) done(/^HTTP\/\d/.test(buf));
    });
    sock.once('end', () => done(/^HTTP\/\d/.test(buf)));
    sock.once('error', () => done(false));
  });
}

/** Port 443: a completed TLS handshake. Devices use self-signed certificates, so the chain is not judged here. */
function httpsAnswers(ip, timeoutMs = 2500) {
  return new Promise((resolve) => {
    const sock = tls.connect({ host: ip, port: 443, rejectUnauthorized: false, ALPNProtocols: ['http/1.1'] });
    const done = (ok) => {
      sock.destroy();
      resolve(ok);
    };
    sock.setTimeout(timeoutMs, () => done(false));
    sock.once('secureConnect', () => done(true));
    sock.once('error', () => done(false));
  });
}

ipcMain.handle('sip:probeWeb', async (e, ip) => {
  if (!fromOurUi(e) || !isLocalIPv4(ip)) throw new Error('rejected');
  const [http, https] = await Promise.all([httpAnswers(ip), httpsAnswers(ip)]);
  return { http, https };
});

ipcMain.handle('sip:openWeb', async (e, ip, scheme) => {
  if (!fromOurUi(e) || !isLocalIPv4(ip) || (scheme !== 'http' && scheme !== 'https')) throw new Error('rejected');
  await shell.openExternal(`${scheme}://${ip}/`);
});

app.whenReady().then(createWindow).catch((e) => {
  dialog.showErrorBox(APP_NAME, String(e?.stack ?? e));
  app.quit();
});
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => {
  server?.close();
});
