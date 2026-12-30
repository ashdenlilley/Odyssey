// node scripts/build-installer.mjs <portable app directory> <output.exe> [private GLB directory]
// Feed NSIS a finite list. The uninstaller deletes only files installed by
// this version, never a whole directory or any user-owned model or profile.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const [stage, output, models] = process.argv.slice(2);
if (!stage || !output) throw Error('Provide the portable folder and setup EXE path');
const { version } = JSON.parse(readFileSync('package.json'));
const files = [
  'odyssey.exe',
  'odyssey.ico',
  'odyssey.svg',
  'Edge-Direct.ps1',
  'Watch-Odyssey.ps1',
  'README.md',
  'LICENSE-CIG',
  'NOTICE',
  'User/Open profile.cmd',
  'User/README.txt',
];
if (existsSync(join(stage, 'WebView2Loader.dll'))) files.push('WebView2Loader.dll');
for (const dir of ['docs', 'licenses']) {
  for (const item of readdirSync(join(stage, dir), { withFileTypes: true })) {
    if (item.isFile() && !item.name.startsWith('.') && /\.(md|txt|html)$/i.test(item.name))
      files.push(dir + '/' + item.name);
  }
}
for (const file of files) {
  if (/["$\r\n]/.test(file) || !statSync(join(stage, file)).isFile()) throw Error(file);
}
if (models && !readdirSync(models).some((f) => /\.glb$/i.test(f))) throw Error('No private models found');
const lines = ['!macro InstallFiles'];
for (const dir of ['.', 'docs', 'licenses', 'User']) {
  lines.push(`SetOutPath "$INSTDIR${dir === '.' ? '' : '\\' + dir}"`);
  for (const file of files.filter((f) => dirname(f) === dir))
    lines.push(`File "${resolve(stage, file).replaceAll('$', '$$$$')}"`);
}
lines.push('!macroend', '!macro RemoveFiles');
for (const file of files) lines.push(`Delete "$INSTDIR\\${file.replaceAll('/', '\\')}"`);
for (const dir of ['docs', 'licenses', 'User']) lines.push(`RMDir "$INSTDIR\\${dir}"`);
lines.push('!macroend', '');
const manifest = resolve('target', models ? 'private-files.nsh' : 'app-files.nsh');
mkdirSync(dirname(manifest), { recursive: true });
mkdirSync(dirname(output), { recursive: true });
writeFileSync(manifest, lines.join('\n'));
const flags = {
  FILES: manifest,
  VER: version,
  NUMVER: version.split('-')[0] + '.0',
  OUTPUT: resolve(output),
};
if (models) flags.MODELS = resolve(models);
const win = process.platform === 'win32',
  prefix = win ? '/' : '-';
const compiler = win ? join(process.env['ProgramFiles(x86)'], 'NSIS', 'makensis.exe') : 'makensis';
execFileSync(
  existsSync(compiler) ? compiler : 'makensis',
  [
    prefix + 'NOCD',
    prefix + 'WX',
    ...Object.entries(flags).map(([k, v]) => prefix + 'D' + k + '=' + v),
    'scripts/odyssey.nsi',
  ],
  { stdio: 'inherit' },
);
