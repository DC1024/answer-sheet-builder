// 预览渲染：固定纸张分页（item 2）
// 纸张大小固定，不随内容变化；内容先填满 A3 第一面（双栏），再第二面，再第二页第一面……
// 实现：JS 分页引擎 —— 测量每个区块真实高度，按固定页高塞入固定尺寸 .page 卡片。
import { store } from './store.js';
import { registry } from './registry.js';
import { mmPx } from './util.js';
import { pageGeom, MARK_INSET, COL_GAP_MM } from './geometry.js';
import { ui } from './uistate.js';

export function renderPreview(el){
  // 几何（含定位点占用的页边距带）统一由 geometry.js 提供，不再本地硬编码
  const g = pageGeom();
  const { pw, ph, padX, padY, cols, colW, markStyle, markSize, contentH } = g;
  const mm = mmPx();
  const contentHpx = contentH * mm;
  const marginPx = 6 * mm;                 // .blk margin-bottom

  // 1) 渲染所有区块为真实 DOM，便于测量高度
  const meas = document.createElement('div');
  meas.style.cssText = 'position:absolute;left:-99999px;top:0;visibility:hidden;';
  meas.style.width = pw + 'mm';
  document.body.appendChild(meas);

  const blockEls = store.blocks.map(b => {
    const mod = registry.get(b.type);
    const wrap = document.createElement('div');
    if (mod){
      try { wrap.innerHTML = mod.render(b.config); }
      catch(e){ wrap.innerHTML = `<div class="blk" style="color:#c0392b">[渲染错误:${b.type}]</div>`; }
    }
    // 解答题：给每题的作答区标上「所属模块 + 题序」，供预览里的拖动把手定位
    if (mod && b.type === 'answer'){
      wrap.querySelectorAll('.ans-box .ab').forEach((ab, i) => {
        ab.dataset.blk = b.id;
        ab.dataset.qi = i;
        // 当前指向的那一题（悬停 / 点选）在预览里高亮，作为 Ctrl+V 贴图的目标提示
        if (ui.ansId === b.id && (ui.ansQ | 0) === i) ab.classList.add('on');
      });
    }
    meas.appendChild(wrap);
    const blk = wrap.firstElementChild;
    if (blk && mod?.updatePreviewInfo) blk.dataset.previewBlock = b.id;
    return blk;
  });

  // 2) 分页：每面一张固定尺寸卡片；A3 面内按 2 栏排布
  const pages = [];
  let colHeights = new Array(cols).fill(0);
  let firstColumn = 0;
  let cur = null;

  function newPage(){
    cur = document.createElement('div');
    cur.className = 'page';
    cur.style.cssText = `width:${pw}mm;height:${ph}mm;padding:${padY}mm ${padX}mm;`;
    cur._cols = [];
    for (let c = 0; c < cols; c++){
      const col = document.createElement('div');
      col.className = 'col';
      if (cols > 1) col.style.marginRight = (c < cols - 1 ? COL_GAP_MM + 'mm' : '0');
      cur.appendChild(col);
      cur._cols.push(col);
    }
    pages.push(cur);
    colHeights = new Array(cols).fill(0);
    firstColumn = 0;
    return cur;
  }
  if (store.blocks.length) newPage();

  const probe = document.createElement('div');
  probe.style.cssText = `position:absolute;left:-99999px;top:0;width:${colW}mm;visibility:hidden;`;
  meas.appendChild(probe);

  // 作文稿纸逐行放入区块，当前栏放不下时整行移入下一栏。源行携带连续的字数标注。
  function placeRows(block, grid){
    const rows = [...grid.children];
    let nextRow = 0;
    let target = Math.max(firstColumn, colHeights.findLastIndex(height => height > 0));
    while (nextRow < rows.length){
      const fragment = block.cloneNode(false);
      const title = block.firstElementChild.cloneNode(true);
      fragment.appendChild(title);
      if (nextRow === 0){
        const instructions = block.querySelector('.essay-instructions');
        if (instructions) fragment.appendChild(instructions.cloneNode(true));
      } else {
        title.textContent += '（续）';
      }
      const fragmentGrid = grid.cloneNode(false);
      fragment.appendChild(fragmentGrid);
      probe.appendChild(fragment);

      const startRow = nextRow;
      const available = contentHpx - colHeights[target] - marginPx;
      let height = 0;
      while (nextRow < rows.length){
        const row = rows[nextRow];
        fragmentGrid.appendChild(row);
        let measured = fragment.getBoundingClientRect().height;
        // 先整题换栏。空栏仍放不下时，仅缩短当前预览的作答区，保留模板原值。
        if (measured > available && grid.dataset.pageRows === 'answers' &&
            nextRow === startRow && colHeights[target] === 0){
          const ab = row.querySelector('.ab');
          const overhead = measured - ab.getBoundingClientRect().height;
          const heightMM = Math.floor((available - overhead) * 25.4 / 96);
          if (heightMM >= 40){
            ab.style.height = heightMM + 'mm';
            ab.dataset.fittedHeight = heightMM;
            measured = fragment.getBoundingClientRect().height;
          }
        }
        if (measured > available){
          row.remove();
          break;
        }
        height = measured;
        nextRow++;
      }
      if (nextRow > startRow){
        cur._cols[target].appendChild(fragment);
        colHeights[target] += height + marginPx;
        firstColumn = target;
      } else {
        fragment.remove();
        if (colHeights[target] === 0){
          const warning = document.createElement('div');
          warning.className = 'essay-warning';
          if (grid.dataset.pageRows === 'answers'){
            warning.textContent = '版心无法容纳最小作答区，请缩短解答题标题或减小字号。';
            fragment.replaceChildren(warning);
          } else {
            warning.textContent = '当前版心放不下一行作文格，请缩短题目说明或减小方格边长。';
            fragment.replaceChildren(title, warning);
          }
          probe.appendChild(fragment);
          colHeights[target] += fragment.getBoundingClientRect().height + marginPx;
          cur._cols[target].appendChild(fragment);
          firstColumn = target;
          return;
        }
      }
      if (nextRow < rows.length && ++target >= cols){
        newPage();
        target = 0;
      }
    }
  }

  for (const blk of blockEls){
    if (!blk) continue;
    const grid = blk.querySelector(':scope > [data-page-rows]');
    if (grid){
      placeRows(blk, grid);
      continue;
    }
    // 在栏宽下测量该区块高度（px）
    probe.appendChild(blk);
    const bh = blk.getBoundingClientRect().height;

    // 严格按「面 → 栏」顺序填充：先把第一面第一栏填满，再第二栏；第一面满了才用第二面。
    // （不再挑「最矮栏」做均衡 —— 均衡会让内容左右跳跃，读起来是乱序的）
    let target = firstColumn;
    while (target < cols && colHeights[target] > 0.5 &&
           colHeights[target] + bh + marginPx > contentHpx){
      target++;                                  // 本栏放不下 → 试下一栏
    }
    if (target >= cols){
      newPage();                                 // 本面所有栏都放不下 → 新的一面
      target = 0;
    }
    cur._cols[target].appendChild(blk);
    colHeights[target] += bh + marginPx;
  }

  meas.remove();

  // 2.5) 定位点：每一面（.page 卡片）只要有题目内容，就在四角补定位点；
  //      空白面不加。绝对定位在「页边距带」内，不参与排版流、不覆盖内容。
  if (markStyle !== 'none'){
    const CORNER = {
      tl: ['top', 'left'], tr: ['top', 'right'],
      bl: ['bottom', 'left'], br: ['bottom', 'right']
    };
    for (const p of pages){
      if (!p._cols.some(c => c.children.length > 0)) continue; // 空面跳过
      for (const pos of ['tl', 'tr', 'bl', 'br']){
        const m = document.createElement('div');
        m.className = 'cmark' + (markStyle === 'triangle' ? ' tri' : '') + ' ' + pos;
        m.style.width = markSize + 'mm';
        m.style.height = markSize + 'mm';
        m.style[CORNER[pos][0]] = MARK_INSET + 'mm';
        m.style[CORNER[pos][1]] = MARK_INSET + 'mm';
        p.appendChild(m);
      }
    }
  }

  // 3) 输出
  el.innerHTML = '';
  pages.forEach(p => el.appendChild(p));
  // 3.2) 同步 @page 纸张尺寸 —— 打印 / 导出 PDF 必须按当前纸张（A4/A3、横竖版）出页，
  //      否则 Chrome 按默认纸型排版：轻则缩放错位，重则末尾多吐一张空白页。
  let ps = document.getElementById('printPageSize');
  if (!ps){
    ps = document.createElement('style');
    ps.id = 'printPageSize';
    document.head.appendChild(ps);
  }
  ps.textContent = `@media print{ @page{ size:${pw}mm ${ph}mm; margin:0; } }`;
  // 3.5) 解答题作答区：加「拖动调高度」把手（绝对定位，不参与排版，故不影响分页测量）
  el.querySelectorAll('.ans-box .ab[data-blk]').forEach(ab => {
    const grip = document.createElement('div');
    grip.className = 'rz-grip';
    grip.title = '拖动调整本题作答区高度';
    grip.innerHTML = '<span class="rz-bar"></span><span class="rz-tag"></span>';
    ab.appendChild(grip);
  });
}
