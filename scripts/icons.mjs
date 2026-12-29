// Render our vector mark in the same browser as the UI and package PNG-backed Windows icons.
import { chromium } from 'playwright-core';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
const source = 'data:image/svg+xml;base64,' + (await readFile('assets/odyssey.svg')).toString('base64');
const browser = await chromium.launch({ channel: 'chrome' });
const rendered = new Map();
try {
  const page = await browser.newPage();
  for (const size of [16, 20, 24, 32, 40, 48, 64, 96, 128, 256, 512, 1024]) {
    const { png, raw } = await page.evaluate(
      async ({ size, source }) => {
        const img = new Image();
        img.src = source;
        await img.decode();
        const ctx = document.createElement('canvas').getContext('2d');
        ctx.canvas.width = ctx.canvas.height = size;
        ctx.drawImage(img, 0, 0, size, size);
        const raw = size === 64 ? [...ctx.getImageData(0, 0, size, size).data] : null;
        return { png: ctx.canvas.toDataURL().split(',')[1], raw };
      },
      { size, source },
    );
    rendered.set(size, Buffer.from(png, 'base64'));
    if (raw) await writeFile('assets/odyssey.rgba', Buffer.from(raw));
  }
} finally {
  await browser.close();
}
const icons = [...rendered].filter(([size]) => size <= 256);
const header = Buffer.alloc(6 + icons.length * 16);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(icons.length, 4);
let offset = header.length;
for (const [index, [size, png]] of icons.entries()) {
  const pos = 6 + 16 * index;
  header[pos] = header[pos + 1] = size % 256;
  header.writeUInt16LE(1, pos + 4);
  header.writeUInt16LE(32, pos + 6);
  header.writeUInt32LE(png.length, pos + 8);
  header.writeUInt32LE(offset, pos + 12);
  offset += png.length;
}
await writeFile('assets/odyssey.ico', Buffer.concat([header, ...icons.map(([, png]) => png)]));
await writeFile('assets/odyssey.png', rendered.get(256));
if (process.platform === 'darwin') {
  const path = 'target/Odyssey.iconset';
  await mkdir(path, { recursive: true });
  for (const size of [16, 32, 128, 256, 512]) {
    await writeFile(path + '/icon_' + size + 'x' + size + '.png', rendered.get(size));
    await writeFile(path + '/icon_' + size + 'x' + size + '@2x.png', rendered.get(size * 2));
  }
  execFileSync('iconutil', ['-c', 'icns', path, '-o', 'assets/odyssey.icns']);
}
