/* eslint-disable @typescript-eslint/no-require-imports -- Browser regression helper. */
const assert = require('node:assert/strict');

module.exports = async function checkCollectionMotion(page, base) {
  await page.route('**/api/manga?*', route => route.fulfill({ json: { data: [] } }));
  await page.addInitScript(() => {
    const entry = (id) => ({ manga: { id, title: id, genres: [], availableLanguages: [] }, addedAt: 1 });
    localStorage.setItem('hana:library', JSON.stringify({ Alpha: entry('Alpha'), Beta: entry('Beta') }));
    window.exits = 0;
    document.addEventListener('animationstart', event => {
      if (event.animationName === 'collection-exit') window.exits++;
    });
  });
  const idle = () => page.waitForFunction(() => !document.documentElement.hasAttribute('data-collection-motion'));
  const button = name => page.getByRole('button', { name, exact: true });
  await page.goto(`${base}/loading-regression-fixture`);
  await page.locator('[data-home-rows] .continue-remove').waitFor({ state: 'attached' });
  await page.locator('[data-home-rows]').evaluate(node => {
    node.hidden = false;
    node.style.paddingTop = '120px';
  });
  await button('Remove Saved title from Continue Reading').click();
  await page.locator('.continue-remove').waitFor({ state: 'detached' });
  await idle();
  assert.equal(await page.evaluate(() => window.exits), 1, 'last continue card animates out');
  await page.goto(`${base}/library`);
  await button('More actions for Alpha').click();
  await page.getByRole('menuitem', { name: 'Mark as read' }).click();
  await page.locator('[aria-label="Finished"]').first().waitFor();
  await idle();
  await button('More actions for Alpha').click();
  await page.getByRole('menuitem', { name: 'Mark as unread' }).click();
  await idle();
  const beta = button('More actions for Beta');
  const startX = (await beta.boundingBox()).x;
  await button('More actions for Alpha').click();
  await page.getByRole('menuitem', { name: 'Remove from library' }).click();
  await button('More actions for Alpha').waitFor({ state: 'detached' });
  await idle();
  assert.ok((await beta.boundingBox()).x < startX, 'remaining card closes the gap');
  assert.ok(await page.evaluate(() => window.exits > 0), 'library grid exit');
  await button('List view').click();
  await page.locator('[aria-label="List view"][aria-pressed="true"]').waitFor();
  await idle();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const exits = await page.evaluate(() => window.exits);
  await button('More actions for Beta').click();
  await page.getByRole('menuitem', { name: 'Remove from library' }).click();
  await button('More actions for Beta').waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => window.exits), exits, 'reduced motion skips snapshots');
  console.log('Collection motion checks passed');
};
