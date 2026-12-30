// Build the same demo controls into a single local document for design reviews.
// No IPC, telemetry, user profile, GLB library or web server is required.
import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import app from '../package.json' with { type: 'json' };

const html = await readFile('web/index.html', 'utf8');
const sheets = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)];
const styles = await Promise.all(sheets.map(([, src]) => readFile('web/' + src, 'utf8')));
const notices = await readFile('licenses/JavaScript-and-fonts.txt', 'utf8');
const {
  outputFiles: [bundle],
} = await build({
  stdin: {
    contents: `
    import './web/fonts.js';
    import { applyTheme } from './web/themes.js';
    import { installGlass } from './web/glass.js';
    import { openShowcase } from './web/showcase.js';
    const deck = document.getElementById('deck');
    const modal = document.getElementById('modal');
    const resize=()=>deck.style.setProperty('--scale',Math.min(innerWidth/2560,innerHeight/720));
    resize();
    addEventListener('resize', resize);
    applyTheme(deck, 'drak');
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) deck.dataset.motion = 'reduced';
    if (matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more)').matches) deck.dataset.effects = 'reduced';
    installGlass();
    function reset() {
      openShowcase(modal, reset);
      const button=modal.querySelector('[data-return]');
      button.textContent='Reset';
      button.setAttribute('aria-label','Reset preview');
    }
    reset();`,
    resolveDir: process.cwd(),
  },
  write: false,
  bundle: true,
  minify: true,
  target: 'es2020',
  loader: { '.woff2': 'dataurl' },
});
const file = `dist/Odyssey-${app.version}-Showcase.html`;
await mkdir('dist', { recursive: true });
await writeFile(
  file,
  `<!doctype html>
<html lang="en-GB"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data:">
<title>Odyssey ${app.version} · Instrument showcase</title>
<style>${styles.join('\n')}</style>
</head><body><main id="deck"><div id="modal"></div></main>
<template id="notices">${notices.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</template>
<script>${bundle.text.replace(/<\/script/gi, '<\\/script')}</script></body></html>`,
);
console.log(file);
