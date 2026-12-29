// Builds the single Windows installer: release/Super-IP-Scanner-Setup-<version>-x64.exe
//
//   npm run dist:win            (from the repository root)
//
// 1. stages a lean x64 app folder from the local Electron runtime (only the 16 UI languages,
//    no WebGPU shader compiler), renames the exe and stamps our icon + version info into it;
// 2. compiles the uninstaller and the setup (C#/WPF, using the .NET Framework that ships with
//    Windows 10/11 — no download, no extra runtime) and embeds the app as a zip payload.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const ResEdit = require('resedit');

const desktop = path.join(__dirname, '..');
const repo = path.join(desktop, '..', '..');
const pkg = require(path.join(desktop, 'package.json'));
const VERSION = pkg.version;
const PRODUCT = 'Super IP Scanner';
const AUTHOR = 'Mehmet (B1tPhant0m) Pıhlıs';
const out = path.join(repo, 'release');
const work = path.join(out, 'win-build');
const stage = path.join(work, 'app');
const setupSrc = path.join(desktop, 'setup');
const electronDist = path.join(repo, 'node_modules', 'electron', 'dist');
const FW = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319';
const csc = path.join(FW, 'csc.exe');

// Chromium UI resources for exactly the app's languages (en-US is the required fallback).
const CHROMIUM_LOCALES = ['en-US', 'de', 'fr', 'es', 'it', 'pt-PT', 'pt-BR', 'nl', 'pl', 'ru', 'tr', 'ar', 'fa', 'zh-CN', 'ja', 'ko'];
// Not used by the app: WebGPU's shader compiler (25 MB) and Electron's default sample app.
const SKIP = new Set(['dxcompiler.dll', 'electron.exe', 'locales', 'resources', 'version']);

const step = (msg) => console.log(`\n\x1b[96m▸\x1b[0m ${msg}`);
const rm = (p) => fs.rmSync(p, { recursive: true, force: true });
const copy = (from, to) => fs.cpSync(from, to, { recursive: true });

function versionTuple(v) {
  const [a, b, c] = v.split('.').map((n) => parseInt(n, 10) || 0);
  return [a, b, c, 0];
}

// ------------------------------------------------------------------ 1. build UI + engine
if (!process.argv.includes('--skip-build')) {
  step('Building web UI and engine');
  execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build'], { cwd: repo, stdio: 'inherit', shell: true });
}
for (const f of [path.join(repo, 'packages/engine/dist/index.js'), path.join(repo, 'apps/web/dist/index.html'), path.join(electronDist, 'electron.exe'), csc]) {
  if (!fs.existsSync(f)) throw new Error(`missing: ${f}`);
}

// ------------------------------------------------------------------ 2. stage the app
step('Staging the x64 app');
rm(work);
fs.mkdirSync(stage, { recursive: true });
for (const name of fs.readdirSync(electronDist)) if (!SKIP.has(name)) copy(path.join(electronDist, name), path.join(stage, name));
fs.mkdirSync(path.join(stage, 'locales'));
for (const l of CHROMIUM_LOCALES) copy(path.join(electronDist, 'locales', `${l}.pak`), path.join(stage, 'locales', `${l}.pak`));
const exe = path.join(stage, `${PRODUCT}.exe`);
fs.copyFileSync(path.join(electronDist, 'electron.exe'), exe);

const res = path.join(stage, 'resources');
fs.mkdirSync(path.join(res, 'app'), { recursive: true });
for (const f of ['main.cjs', 'preload.cjs']) fs.copyFileSync(path.join(desktop, f), path.join(res, 'app', f));
copy(path.join(desktop, 'assets'), path.join(res, 'app', 'assets'));
fs.writeFileSync(
  path.join(res, 'app', 'package.json'),
  JSON.stringify({ name: 'super-ip-scanner', productName: PRODUCT, version: VERSION, main: 'main.cjs', private: true }, null, 2),
);
fs.mkdirSync(path.join(res, 'engine'));
fs.copyFileSync(path.join(repo, 'packages/engine/dist/index.js'), path.join(res, 'engine', 'index.js'));
fs.writeFileSync(path.join(res, 'engine', 'package.json'), '{ "type": "module" }\n');
copy(path.join(repo, 'apps/web/dist'), path.join(res, 'web'));

// ------------------------------------------------------------------ 3. icon + version info
step('Stamping icon and version info into the exe');
{
  const data = fs.readFileSync(exe);
  const ne = ResEdit.NtExecutable.from(data, { ignoreCert: true });
  const nr = ResEdit.NtExecutableResource.from(ne);
  const ico = ResEdit.Data.IconFile.from(fs.readFileSync(path.join(desktop, 'build', 'icon.ico')));
  const group = ResEdit.Resource.IconGroupEntry.fromEntries(nr.entries)[0];
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(nr.entries, group.id, group.lang, ico.icons.map((i) => i.data));
  const vi = ResEdit.Resource.VersionInfo.fromEntries(nr.entries)[0];
  const lang = vi.getAllLanguagesForStringValues()[0];
  for (const k of ['SquirrelAwareVersion']) vi.removeStringValue(lang, k);
  vi.setStringValues(lang, {
    CompanyName: AUTHOR,
    FileDescription: PRODUCT,
    ProductName: PRODUCT,
    InternalName: PRODUCT,
    OriginalFilename: `${PRODUCT}.exe`,
    LegalCopyright: `© ${new Date().getFullYear()} ${AUTHOR}`,
    FileVersion: VERSION,
    ProductVersion: VERSION,
  });
  vi.setFileVersion(...versionTuple(VERSION), lang.lang);
  vi.setProductVersion(...versionTuple(VERSION), lang.lang);
  vi.outputToResourceEntries(nr.entries);
  nr.outputResource(ne);
  fs.writeFileSync(exe, Buffer.from(ne.generate()));
}

// ------------------------------------------------------------------ 4. setup sources
step('Generating setup sources');
const { KEYS, T } = require(path.join(setupSrc, 'strings.cjs'));
const LANGS = [
  ['en', 'English', 'English', 'En', 200, 'en-US'],
  ['de', 'Deutsch', 'German', 'De', 45, 'de-DE'],
  ['fr', 'Français', 'French', 'Fr', 225, 'fr-FR'],
  ['es', 'Español', 'Spanish', 'Es', 15, 'es-ES'],
  ['it', 'Italiano', 'Italian', 'It', 140, 'it-IT'],
  ['pt', 'Português', 'Portuguese', 'Pt', 120, 'pt-PT'],
  ['pt-BR', 'Português (Brasil)', 'Brazilian Portuguese', 'Br', 85, 'pt-BR'],
  ['nl', 'Nederlands', 'Dutch', 'Nl', 28, 'nl-NL'],
  ['pl', 'Polski', 'Polish', 'Pl', 350, 'pl-PL'],
  ['ru', 'Русский', 'Russian', 'Ру', 255, 'ru-RU'],
  ['tr', 'Türkçe', 'Turkish', 'Tr', 0, 'tr-TR'],
  ['ar', 'العربية', 'Arabic', 'ع', 160, 'ar-SA'],
  ['fa', 'فارسی', 'Persian', 'ف', 175, 'fa-IR'],
  ['zh', '简体中文', 'Chinese (Simplified)', '中', 5, 'zh-CN'],
  ['ja', '日本語', 'Japanese', 'あ', 330, 'ja-JP'],
  ['ko', '한국어', 'Korean', '한', 285, 'ko-KR'],
];
for (const [code] of LANGS) {
  if (!T[code] || T[code].length !== KEYS.length) throw new Error(`setup strings: "${code}" has ${T[code]?.length} of ${KEYS.length}`);
  T[code].forEach((s, i) => {
    for (const ph of (T.en[i].match(/\{\w+\}/g) || [])) if (!s.includes(ph)) throw new Error(`setup strings: ${code} ${KEYS[i]} lacks ${ph}`);
  });
}
const cs = (s) => JSON.stringify(s); // JSON string escaping is valid C# for these texts
fs.writeFileSync(
  path.join(work, 'Strings.g.cs'),
  `// generated by scripts/build-win.cjs — do not edit
using System;
using System.Collections.Generic;
namespace SuperIPScanner.Setup {
  static class BuildInfo { public const string Version = ${cs(VERSION)}; public const string Author = ${cs(AUTHOR)}; }
  static class L {
    public sealed class Lang { public string Code, Native, English, Glyph, Culture; public double Hue; public bool Rtl; }
    public static readonly Lang[] Languages = {
${LANGS.map(([c, n, e, g, h, cu]) => `      new Lang { Code = ${cs(c)}, Native = ${cs(n)}, English = ${cs(e)}, Glyph = ${cs(g)}, Hue = ${h}, Culture = ${cs(cu)}, Rtl = ${c === 'ar' || c === 'fa'} },`).join('\n')}
    };
    static readonly string[] Keys = { ${KEYS.map(cs).join(', ')} };
    static readonly Dictionary<string, string[]> Data = new Dictionary<string, string[]> {
${LANGS.map(([c]) => `      { ${cs(c)}, new[] { ${T[c].map(cs).join(', ')} } },`).join('\n')}
    };
    public static bool Has(string code) { return code != null && Data.ContainsKey(code); }
    public static bool IsRtl(string code) { return code == "ar" || code == "fa"; }
    public static string Culture(string code) { foreach (var l in Languages) if (l.Code == code) return l.Culture; return "en-US"; }
    public static string T(string lang, string key) {
      int i = Array.IndexOf(Keys, key);
      if (i < 0) return key;
      string[] v;
      if (!Data.TryGetValue(lang, out v)) v = Data["en"];
      return v[i];
    }
  }
}
`,
);
const [ma, mi, pa] = versionTuple(VERSION);
fs.writeFileSync(
  path.join(work, 'AssemblyInfo.g.cs'),
  `using System.Reflection;
[assembly: AssemblyTitle("${PRODUCT} Setup")]
[assembly: AssemblyDescription("${PRODUCT} Setup")]
[assembly: AssemblyProduct("${PRODUCT}")]
[assembly: AssemblyCompany("${AUTHOR}")]
[assembly: AssemblyCopyright("© ${new Date().getFullYear()} ${AUTHOR}")]
[assembly: AssemblyVersion("${ma}.${mi}.${pa}.0")]
[assembly: AssemblyFileVersion("${ma}.${mi}.${pa}.0")]
[assembly: AssemblyInformationalVersion("${VERSION}")]
`,
);

function compile(outFile) {
  const refs = [
    `${FW}\\WPF\\PresentationFramework.dll`, `${FW}\\WPF\\PresentationCore.dll`, `${FW}\\WPF\\WindowsBase.dll`,
    `${FW}\\System.Xaml.dll`, `${FW}\\System.IO.Compression.dll`, `${FW}\\System.dll`, `${FW}\\System.Core.dll`, `${FW}\\System.Xml.dll`,
  ];
  const args = [
    '/nologo', '/noconfig', '/target:winexe', '/platform:anycpu', '/optimize+', '/utf8output', '/codepage:65001',
    `/out:${outFile}`,
    `/win32icon:${path.join(desktop, 'build', 'icon.ico')}`,
    `/win32manifest:${path.join(setupSrc, 'app.manifest')}`,
    `/resource:${path.join(setupSrc, 'Ui.xaml')},Ui.xaml`,
    ...refs.map((r) => `/reference:${r}`),
    path.join(setupSrc, 'Setup.cs'), path.join(work, 'Strings.g.cs'), path.join(work, 'AssemblyInfo.g.cs'),
  ];
  try {
    execFileSync(csc, args, { stdio: 'pipe' });
  } catch (e) {
    console.error(String(e.stdout || ''), String(e.stderr || ''));
    throw new Error('C# compile failed');
  }
}

// ------------------------------------------------------------------ 5. uninstaller (no payload) into the app
step('Compiling the uninstaller');
compile(path.join(stage, `Uninstall ${PRODUCT}.exe`));

// ------------------------------------------------------------------ 6. payload zip
step('Packing the payload');
const payload = path.join(work, 'payload.zip');
execFileSync(
  'powershell.exe',
  ['-NoProfile', '-NonInteractive', '-Command',
    `Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory('${stage}', '${payload}', [IO.Compression.CompressionLevel]::Optimal, $false)`],
  { stdio: 'inherit' },
);

// ------------------------------------------------------------------ 7. setup.exe
step('Compiling the setup');
const setupExe = path.join(out, `Super-IP-Scanner-Setup-${VERSION}-x64.exe`);
compile(setupExe);
{
  // exe + zip + trailer("SIPPAYLD", offset, length): the setup finds and streams it from disk.
  const exeSize = fs.statSync(setupExe).size;
  const zipSize = fs.statSync(payload).size;
  const trailer = Buffer.alloc(24);
  trailer.write('SIPPAYLD', 0, 'ascii');
  trailer.writeBigInt64LE(BigInt(exeSize), 8);
  trailer.writeBigInt64LE(BigInt(zipSize), 16);
  const fd = fs.openSync(setupExe, 'a');
  const rs = fs.readFileSync(payload);
  fs.writeSync(fd, rs);
  fs.writeSync(fd, trailer);
  fs.closeSync(fd);
}

const mb = (f) => (fs.statSync(f).size / 1048576).toFixed(1) + ' MB';
const dirSize = (d) => fs.readdirSync(d, { withFileTypes: true }).reduce((a, e) => a + (e.isDirectory() ? dirSize(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).size), 0);
console.log(`\n\x1b[92m✔\x1b[0m ${path.relative(repo, setupExe)}  (${mb(setupExe)}; installed size ${(dirSize(stage) / 1048576).toFixed(0)} MB)`);
if (!process.argv.includes('--keep')) rm(work);
