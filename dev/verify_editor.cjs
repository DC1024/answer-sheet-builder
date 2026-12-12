// Start a static server at the repository root. Set BASE and CHROME as needed.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');

async function checkImport(page){
  const messages = [];
  page.on('dialog', async dialog => { messages.push(dialog.message()); await dialog.accept(); });
  await page.getByRole('button', { name: /作文题/ }).click();
  const state = () => page.evaluate(async () => {
    const { store } = await import('/assets/js/core/store.js');
    return [store.export(), store.selectedId, store.canUndo(), store.canRedo(),
      document.querySelectorAll('.struct-item').length, document.querySelectorAll('.essay-cell').length];
  });
  const prior = await state();
  const upload = text => page.locator('#file-import').setInputFiles({
    name: 'exam.json', mimeType: 'application/json', buffer: Buffer.from(text)
  });
  const unknown = JSON.stringify({blocks:[{id:'b2',type:'unknown',config:{}}]});
  const block = {id:'b1',type:'essay',config:{cells:100}};
  for (const text of [unknown, unknown, '{', '{}', '{"blocks":[null]}',
    JSON.stringify({blocks:[block,block]}), JSON.stringify({blocks:[{...block,config:null}]})]){
    const previous = messages.length;
    await upload(text);
    await page.waitForFunction(n => window.qaDialogCount > n, previous, { timeout: 3000 });
    assert.deepEqual(await state(), prior, 'failed import must preserve document, selection and history');
    if (text === unknown) assert.match(messages.at(-1), /题型/);
  }
  await page.click('#btn-undo');
  assert.equal((await state())[5], 0);
  await page.click('#btn-redo');
  assert.equal((await state())[5], 800);
  await upload(JSON.stringify({blocks:[{id:'b1',type:'essay',config:{cells:100}}]}));
  await page.waitForFunction(() => document.querySelectorAll('.essay-cell').length === 100);
  assert.equal((await state())[4], 1);
  console.log('PASS import, retry, undo/redo');
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 850 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto((process.env.BASE || 'http://127.0.0.1:18126') + '/app.html');
    await page.evaluate(() => {
      const alert = window.alert.bind(window);
      window.qaDialogCount = 0;
      window.alert = message => { alert(message); window.qaDialogCount++; };
    });
    await checkImport(page);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
})().catch(error => { console.error(error.message.slice(0, 240)); process.exitCode = 1; });
