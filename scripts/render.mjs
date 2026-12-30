import { chromium } from 'playwright-core';
import { mkdir } from 'node:fs/promises';
import { serve } from './preview.mjs';
const { server, url } = await serve();
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--enable-unsafe-swiftshader', '--enable-webgl', '--no-first-run'],
});
try {
  await mkdir('screenshots', { recursive: true });
  const page = await browser.newPage({ viewport: { width: 2560, height: 720 } });
  page.on('pageerror', (e) => console.error('Page error', e));
  page.on('console', (msg) => {
    if (['error', 'warning'].includes(msg.type())) console.log(msg.text().slice(0, 360));
  });
  await page.goto(url);
  await page.waitForFunction(
    () =>
      document.querySelector('#gl').dataset.loaded ||
      (document.getElementById('model-message').textContent &&
        !document.getElementById('model-message').textContent.includes('Loading')),
    null,
    { timeout: 15000 },
  );
  const render = async (name) => {
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(350);
    await page.screenshot({ path: 'screenshots/' + name + '.png' });
    console.log(
      name,
      await page.locator('#model-message').textContent(),
      await page.locator('#gl').getAttribute('data-loaded'),
    );
  };
  await render('origin');
  for (const item of process.argv.slice(2)) {
    const [id, left, right] = item.split(':');
    if (id) {
      await page.click('#ship');
      await page.locator('[data-model="' + id + '"]').click();
      await page.waitForFunction((id) => document.querySelector('#gl').dataset.loaded === id, id);
    }
    for (const [side, screen] of [
      ['left', left],
      ['right', right],
    ])
      if (screen) {
        await page.click('#' + side + ' [data-menu]');
        await page.click('#' + side + ' [data-page="' + screen + '"]');
      }
    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
    );
    await render(id || left);
  }
} finally {
  await browser.close();
  server.close();
}
