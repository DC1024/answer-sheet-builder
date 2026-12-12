// 在仓库根目录启动静态服务（默认 8123），通过 NODE_PATH 提供 playwright-core、CHROME 指定浏览器。
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');

const BASE = process.env.BASE || 'http://127.0.0.1:8123';
const mm = 96 / 25.4;
const closeTo = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 0.1, `${label}: ${actual} ≈ ${expected}`);

function layout(page){
  return page.evaluate(() => {
    const pages = [...document.querySelectorAll('#sheet .page')];
    const fragments = [...document.querySelectorAll('#sheet .essay')];
    const cells = [...document.querySelectorAll('#sheet .essay-cell')];
    const rows = [...document.querySelectorAll('#sheet .essay-row')];
    const firstCell = cells[0].getBoundingClientRect();
    const gap = rows[1].getBoundingClientRect().top - rows[0].getBoundingClientRect().bottom;
    return {
      pages: pages.length,
      fragments: fragments.map(fragment => ({
        page: pages.indexOf(fragment.closest('.page')),
        column: [...fragment.parentElement.parentElement.querySelectorAll(':scope > .col')].indexOf(fragment.parentElement),
        cells: fragment.querySelectorAll('.essay-cell').length,
        title: fragment.querySelector('.blk-title').textContent,
        hasInstructions: !!fragment.querySelector('.essay-instructions')
      })),
      cells: cells.length,
      columns: rows[0].childElementCount,
      lastRow: rows.at(-1).childElementCount,
      rows: rows.length,
      gap,
      cellSize: [firstCell.width, firstCell.height],
      counts: cells.flatMap((cell, i) => {
        const count = cell.querySelector('.essay-count');
        if (!count) return [];
        const a = cell.getBoundingClientRect();
        const b = count.getBoundingClientRect();
        return [{ number: +count.textContent, position: i + 1,
          inCorner: b.right <= a.right && b.bottom <= a.bottom && b.left >= a.left && b.top > a.top + a.height / 2 && a.right - b.right < 4 && a.bottom - b.bottom < 4 }];
      }),
      fits: fragments.every(fragment => {
        const col = fragment.parentElement.getBoundingClientRect();
        const box = fragment.getBoundingClientRect();
        return box.bottom <= col.bottom + 0.1 && [...fragment.querySelectorAll('.essay-row')].every(row =>
          row.firstElementChild.getBoundingClientRect().left >= box.left && row.lastElementChild.getBoundingClientRect().right <= box.right);
      })
    };
  });
}

async function run(){
  const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${BASE}/app.html`);
    await page.evaluate(async () => {
      const { store } = await import('/assets/js/core/store.js');
      store.import({ paper: { size: 'A4', orientation: 'portrait' }, blocks: [] });
    });
    await page.getByRole('button', { name: /作文题/ }).click();
    const field = key => page.locator(`#props [data-essay="${key}"]`);
    await field('title').fill('23．作文（60 分）');
    await field('instructions').fill('请写一篇不少于 600 字的文章。');
    let check = await layout(page);
    assert.equal(check.cells, 800);
    closeTo(check.cellSize[0], 8 * mm, '默认格宽');
    closeTo(check.cellSize[1], 8 * mm, '默认格高');
    closeTo(check.gap, 2 * mm, '默认行间距');
    await page.locator('[data-essay-preset]').selectOption('1000');
    assert.equal(await page.locator('#sheet .essay-cell').count(), 1000);
    assert.ok((await layout(page)).counts.at(-1).inCorner, '四位数角标位于格内右下角');
    await field('cells').fill('650');
    await field('size').fill('8.5');
    await field('gap').fill('2.5');
    check = await layout(page);
    assert.equal(check.cells, 650);
    assert.equal(check.lastRow, 650 % check.columns || check.columns);
    assert.ok(check.pages > 1 && check.fits);
    assert.deepEqual(check.counts.map(item => item.number), [100, 200, 300, 400, 500, 600]);
    assert.ok(check.counts.every(item => item.number === item.position && item.inCorner));
    assert.equal(check.fragments[0].title, '23．作文（60 分）');
    assert.ok(check.fragments[0].hasInstructions && check.fragments.slice(1).every(item => !item.hasInstructions && item.title.endsWith('（续）')));
    closeTo(check.cellSize[0], 8.5 * mm, '设置后格宽');
    closeTo(check.cellSize[1], 8.5 * mm, '设置后格高');
    closeTo(check.gap, 2.5 * mm, '设置后行间距');
    assert.match(await page.locator('[data-essay-summary]').innerText(), new RegExp(`每行 ${check.columns} 格，共 ${check.rows} 行，占 ${check.pages} 面`));

    const endOfPage = check.fragments[0].cells;
    await field('interval').fill(String(endOfPage));
    assert.deepEqual((await layout(page)).counts[0], { number: endOfPage, position: endOfPage, inCorner: true });
    await field('showCount').selectOption('off');
    const hidden = await layout(page);
    assert.equal(hidden.counts.length, 0);
    assert.deepEqual(hidden.fragments, check.fragments);
    assert.deepEqual(hidden.cellSize, check.cellSize);
    assert.equal(hidden.gap, check.gap);
    assert.ok(await field('interval').isDisabled());
    await field('showCount').selectOption('on');
    await field('interval').fill('50');
    console.log('A4 配置、末行格数、页尾标注及标注开关通过');

    await page.locator('#paper-size').selectOption('A3');
    await page.locator('#paper-orient').selectOption('landscape');
    await field('size').fill('10');
    await field('cells').fill('1200');
    check = await layout(page);
    assert.equal(check.cells, 1200);
    assert.ok(check.fits && check.pages > 1);
    assert.deepEqual(check.fragments.slice(0, 3).map(({ page, column }) => [page, column]), [[0, 0], [0, 1], [1, 0]]);
    assert.ok(check.counts.every(item => item.number === item.position && item.inCorner));
    closeTo(check.cellSize[0], 10 * mm, 'A3 格宽');
    closeTo(check.cellSize[1], 10 * mm, 'A3 格高');
    const roundTrip = await page.evaluate(async () => {
      const { store } = await import('/assets/js/core/store.js');
      const saved = JSON.parse(store.export());
      const essay = saved.blocks[0];
      store.import(saved);
      store.select(essay.id);
      return store.getBlock(essay.id).config;
    });
    assert.deepEqual(roundTrip, { title: '23．作文（60 分）', instructions: '请写一篇不少于 600 字的文章。', cells: 1200, size: 10, gap: 2.5, showCount: true, interval: 50, style: {} });
    assert.deepEqual(await layout(page), check);

    for (const size of ['A3', 'A4']){
      await page.locator('#paper-size').selectOption(size);
      const screen = await layout(page);
      await page.emulateMedia({ media: 'print' });
      const print = await layout(page);
      assert.deepEqual(print.fragments, screen.fragments);
      assert.ok(print.fits && print.counts.every(item => item.inCorner));
      const pdf = await page.pdf({ preferCSSPageSize: true });
      assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length, screen.pages);
      await page.emulateMedia({ media: 'screen' });
    }
    await page.evaluate(async () => {
      const { store } = await import('/assets/js/core/store.js');
      const { registry } = await import('/assets/js/core/registry.js');
      store.paper.size = 'A3';
      const essay = store.blocks.find(block => block.type === 'essay');
      essay.config.cells = 460;
      store.blocks = [
        { id: 'before', type: 'singleChoice', config: { ...registry.get('singleChoice').defaults(), title: '作文前', count: 2 } },
        essay,
        { id: 'after', type: 'singleChoice', config: { ...registry.get('singleChoice').defaults(), title: '作文后', count: 2 } }
      ];
      store.emit();
    });
    const titles = await page.locator('#sheet .blk-title').allTextContents();
    assert.deepEqual(titles, ['作文前', '23．作文（60 分）', '23．作文（60 分）（续）', '作文后']);
    assert.ok((await layout(page)).fits);
    assert.deepEqual(errors, []);
    console.log('A3 双栏续排、混合题型顺序、JSON 模板、A3/A4 PDF 页数和打印布局通过');
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
