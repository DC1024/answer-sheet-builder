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
    await page.selectOption('#paper-size', 'A4');
    await page.selectOption('#paper-orient', 'portrait');
    await page.getByRole('button', { name: /解答题/ }).click();
    const field = page.locator('#ans-list [data-f="h"]').first();
    const boxes = page.locator('#sheet .ans-box .ab');
    const checkBounds = async () => {
      const overflow = await boxes.evaluateAll(nodes => nodes.map(ab =>
        ab.closest('.blk').getBoundingClientRect().bottom - ab.closest('.col').getBoundingClientRect().bottom));
      assert.ok(overflow.length && overflow.every(px => px <= 1), `answer overflow: ${overflow}`);
    };
    await page.locator('#props [data-k="startNo"]').fill('13');
    await field.fill('400');
    await checkBounds();
    const grip = boxes.first().locator('.rz-grip');
    await grip.click();
    assert.equal(await field.inputValue(), '400');
    const initial = await boxes.first().evaluate(el => parseFloat(el.style.height));
    await grip.hover();
    const rect = await grip.boundingBox();
    await page.mouse.down();
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2 - 38);
    await page.mouse.up();
    assert.equal(Number(await field.inputValue()), initial - 10);
    await field.fill('400');
    await checkBounds();
    assert.match(await page.locator('#ans-list').innerText(), /实际/);
    await field.fill('300');
    await checkBounds();
    await page.selectOption('#paper-size', 'A3');
    assert.equal(await boxes.first().evaluate(el => el.style.height), '300mm');
    await page.locator('#props [data-act="add"]').click();
    await page.locator('#props [data-act="add"]').click();
    await page.selectOption('#paper-size', 'A4');
    await checkBounds();
    assert.deepEqual(await boxes.evaluateAll(nodes => nodes.map(el => [el.dataset.region, el.dataset.qi])),
      [['13','0'], ['14','1'], ['15','2']]);
    assert.equal(await page.locator('#sheet .rz-grip').count(), 3);
    const faces = await page.locator('#sheet .page').count();
    assert.equal(await page.locator('#sheet .cmark').count(), faces * 4);
    const pdf = await page.pdf({ preferCSSPageSize: true });
    assert.equal((await require('pdf-lib').PDFDocument.load(pdf)).getPageCount(), faces);
    console.log('PASS answer bounds, paper switch, numbering, grips, marks and PDF');
    for (const width of [1280, 1024, 2400]){
      await page.setViewportSize({ width, height: 850 });
      for (const paper of ['A3', 'A4']) for (const orientation of ['portrait','landscape']){
        await page.selectOption('#paper-size', paper);
        await page.selectOption('#paper-orient', orientation);
        const edges = await page.evaluate(() => {
          const panel = document.querySelector('.center');
          const paper = document.querySelector('#sheet .page');
          const left = panel.getBoundingClientRect().left + panel.clientLeft;
          panel.scrollLeft = 0;
          const start = paper.getBoundingClientRect().left - left;
          panel.scrollLeft = panel.scrollWidth;
          const end = left + panel.clientWidth - paper.getBoundingClientRect().right;
          panel.scrollLeft = 0;
          return { start, end };
        });
        const scenario = `${width} ${paper} ${orientation} ${JSON.stringify(edges)}`;
        assert.ok(edges.start >= -1 && edges.end >= -1, scenario);
        if (width === 2400) assert.ok(Math.abs(edges.start - edges.end) < 1, scenario);
        await checkBounds();
      }
    }
    console.log('PASS preview edges and centering in 12 layouts');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
})().catch(error => { console.error(error.message.slice(0, 240)); process.exitCode = 1; });
