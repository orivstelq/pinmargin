import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

async function accessibility(page) {
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(result.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target) }))).toEqual([]);
}
const verdict = page => page.locator('.comparison-title .chip');
const review = page => page.getByRole('region', { name: 'Compatibility evidence' });
const check = (page, label) => review(page).getByRole('row').filter({ has: page.getByText(label, { exact: true }) });

test('desktop shows proven stress conditions, physical lookalikes and unknown evidence', async ({ page }, info) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  await expect(review(page).getByRole('heading', { name: 'BSS138AK-Q', exact: true })).toBeVisible();
  await expect(verdict(page)).toHaveText('Matches stated checks');
  await expect(check(page, 'Guaranteed on-resistance')).toContainText('3 Ω maximum');
  await expect(check(page, 'Junction temperature')).toContainText('25 to 25 °C');
  await expect(review(page).getByRole('link', { name: 'Datasheet', exact: true })).toHaveAttribute('href', /BSS138AK-Q\.pdf$/);
  await accessibility(page);
  await page.screenshot({ path: info.outputPath('pinmargin-desktop.png'), fullPage: true });

  await page.getByRole('button', { name: /^BSS84AK/ }).click();
  await expect(verdict(page)).toHaveText('Incompatible');
  await expect(check(page, 'Pin roles').getByText('Pass', { exact: true })).toBeVisible();
  await expect(check(page, 'Channel polarity').getByText('Fail', { exact: true })).toBeVisible();
  await expect(check(page, 'Drain-source stress ceiling')).toContainText('50 V at 25 °C junction');
  await page.screenshot({ path: info.outputPath('pinmargin-incompatible.png'), fullPage: true });

  await page.getByRole('button', { name: /^Q7/ }).click();
  await expect(verdict(page)).toHaveText('Needs evidence');
  await expect(check(page, 'Guaranteed on-resistance').getByText('Unknown', { exact: true })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export review' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('pinmargin-review.json');
  const report = JSON.parse(await readFile(await file.path(), 'utf8'));
  expect(report.board.gate_drive_v).toBe(3.3);
  expect(report.board.junction_min_c).toBe(25);
  expect(report.candidate.mpn).toBe('BSS138AK-Q');
  expect(report.verdict).toBe('unknown');
  expect(report.checks.find(row => row.id === 'on-resistance').status).toBe('unknown');
  expect(errors).toEqual([]);
});

test('narrow layout imports a catalog and ordinary BOM, then edits missing board requirements', async ({ browser }, info) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    baseURL: 'http://127.0.0.1:8088' });
  const page = await context.newPage();
  const requests = [];
  page.on('request', event => requests.push(event.url()));
  try {
    await page.goto('/');
    await expect(verdict(page)).toHaveText('Matches stated checks');
    await accessibility(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath('pinmargin-narrow.png'), fullPage: true });

    const catalogChoice = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Import catalog', exact: true }).click();
    await (await catalogChoice).setFiles('examples/custom-catalog.json');
    await expect(page.getByRole('status')).toHaveText('2 catalog parts loaded.');
    await page.getByRole('searchbox', { name: 'Search all families' }).fill('SWAPPED');
    await page.getByRole('button', { name: /^DEMO-SWAPPED-PADS/ }).click();
    await expect(check(page, 'Pin roles').getByText('Fail', { exact: true })).toBeVisible();

    const bomChoice = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Import BOM', exact: true }).click();
    await (await bomChoice).setFiles({ name: 'bench.csv', mimeType: 'text/csv',
      buffer: Buffer.from('Reference,Value,Footprint,Quantity,MPN\nRA1,10k,Resistor_SMD:R_0603_1608Metric,1,ERJ3EKF1002V\n') });
    await expect(page.getByRole('status')).toHaveText('BOM loaded.');
    await expect(verdict(page)).toHaveText('Needs evidence');
    await page.getByRole('button', { name: 'Edit requirements', exact: true }).click();
    const editor = page.getByRole('dialog');
    await editor.getByLabel('Component family', { exact: true }).selectOption('resistor');
    for (const [name, value] of [['Package', '0603'], ['Pad roles', '1:passive;2:passive'], ['Resistance (Ω)', '10000'],
      ['Initial tolerance (±%)', '1'], ['Maximum TCR (ppm/°C)', '100'], ['Minimum ambient (°C)', '0'],
      ['Maximum ambient (°C)', '50'], ['Maximum case (°C)', '70'], ['Continuous voltage (V)', '12'],
      ['Continuous dissipation (mW)', '20']]) await editor.getByLabel(name, { exact: true }).fill(value);
    await editor.getByRole('button', { name: 'Save requirements' }).click();
    await page.getByRole('button', { name: /^ERJ3RBD1002V/ }).click();
    await expect(verdict(page)).toHaveText('Matches stated checks');
    await expect(check(page, 'Initial resistance window')).toContainText('9950–10050 Ω');
    expect(requests.filter(url => !url.startsWith('http://127.0.0.1:8088/'))).toEqual([]);
  } finally { await context.close(); }
});

test('a BOM replacement closes the editor without applying pending changes to a different row', async ({ page }) => {
  await page.goto('/');
  await expect(verdict(page)).toHaveText('Matches stated checks');
  await page.evaluate(() => {
    const original = File.prototype.arrayBuffer;
    const pending = new Promise(resolve => { window.completeBoardRead = resolve; });
    File.prototype.arrayBuffer = async function () {
      if (this.name === 'replace.csv') await pending;
      return original.call(this);
    };
  });
  const choose = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Import BOM', exact: true }).click();
  await (await choose).setFiles({ name: 'replace.csv', mimeType: 'text/csv', buffer: Buffer.from('Reference,Value\nR99,4.7k\n') });
  const edit = page.getByRole('button', { name: 'Edit requirements', exact: true });
  const dialog = page.getByRole('dialog');
  await edit.click();
  await expect(dialog.getByText(/^Q3/)).toBeVisible();
  await dialog.getByLabel('Package', { exact: true }).fill('stale package');
  await page.evaluate(() => window.completeBoardRead());

  await expect(page.getByRole('status')).toHaveText('BOM loaded.');
  await expect(dialog).toBeHidden();
  await edit.click();
  await expect(dialog.getByText(/^R99/)).toBeVisible();
  await expect(dialog.getByLabel('Package', { exact: true })).toHaveValue('');
});

test('the local server exposes fixed files and rejects unrelated hosts and writes', async ({ request }) => {
  expect((await request.get('/')).headers()['content-security-policy']).toContain("default-src 'none'");
  expect((await request.head('/examples/catalog.json')).status()).toBe(200);
  expect((await request.get('/package-lock.json')).status()).toBe(404);
  expect((await request.post('/')).status()).toBe(405);
  expect((await request.get('/', { headers: { Host: 'example.invalid:8088' } })).status()).toBe(421);
});

test('exports visible candidates with their evidence in display order', async ({ page }) => {
  await page.goto('/');
  const button = page.getByRole('button', { name: 'Export candidates' });
  await expect(button).toBeEnabled();
  await page.locator('#filter').selectOption('incompatible');
  await page.locator('#search').fill('BSS');
  const names = await page.locator('#candidate-list strong').allTextContents();
  expect(names).toContain('BSS84AK');
  const download = page.waitForEvent('download');
  await button.click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('pinmargin-candidates.json');
  const report = JSON.parse(await readFile(await file.path(), 'utf8'));
  expect(report.filters).toEqual({ search: 'BSS', verdict: 'incompatible' });
  expect(report.candidates.map(row => row.candidate.mpn)).toEqual(names);
  expect(report.candidates.every(row => row.verdict === 'incompatible' &&
    row.checks.some(check => check.status === 'fail'))).toBe(true);
  await page.locator('#search').fill('no such candidate');
  await expect(button).toBeDisabled();
});
