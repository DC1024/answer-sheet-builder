import { blockInnerMM } from '../core/geometry.js';
import { commonStyle, esc } from '../core/util.js';

const numberFields = {
  cells: { label: '作文格总数', min: 1, max: 5000, step: 1, value: 800 },
  size: { label: '方格边长（mm）', min: 6, max: 30, step: 0.1, value: 8 },
  gap: { label: '行间距（mm）', min: 0, max: 20, step: 0.1, value: 2 },
  interval: { label: '标注间隔（格）', min: 1, max: 5000, step: 1, value: 100 }
};

function readNumber(key, raw){
  const { min, max, step, value } = numberFields[key];
  const n = Number(raw);
  if (raw == null || raw === '' || !Number.isFinite(n)) return value;
  return Math.max(min, Math.min(max, Math.round(n / step) / (1 / step)));
}

function numberInput(config, key){
  const { label, min, max, step } = numberFields[key];
  return `<label>${label}
    <input type="number" data-essay="${key}" min="${min}" max="${max}" step="${step}" value="${readNumber(key, config[key])}">
  </label>`;
}

export default {
  type: 'essay',
  name: '作文题',
  icon: '▦',
  defaults(){
    return { title: '作文题', instructions: '', cells: 800, size: 8, gap: 2, showCount: true, interval: 100 };
  },

  configUI(container, config, onChange){
    container.innerHTML = `
      <label>题号与标题<input type="text" data-essay="title" maxlength="80" value="${esc(config.title ?? '作文题')}"></label>
      <label>作答说明<input type="text" data-essay="instructions" maxlength="200" value="${esc(config.instructions)}"></label>
      ${numberInput(config, 'cells')}
      <label>常用格数
        <select data-essay-preset>
          <option value="">选择预设</option>
          <option value="600">600 格</option>
          <option value="800">800 格</option>
          <option value="1000">1000 格</option>
        </select>
      </label>
      <div class="row">${numberInput(config, 'size')}${numberInput(config, 'gap')}</div>
      <label>字数标注
        <select data-essay="showCount">
          <option value="on">显示</option><option value="off">关闭</option>
        </select>
      </label>
      ${numberInput(config, 'interval')}
      <p class="hint" data-essay-summary></p>`;

    const cells = container.querySelector('[data-essay="cells"]');
    const interval = container.querySelector('[data-essay="interval"]');
    const preset = container.querySelector('[data-essay-preset]');
    const showCount = container.querySelector('[data-essay="showCount"]');
    showCount.value = config.showCount === false ? 'off' : 'on';
    interval.disabled = showCount.value === 'off';
    showCount.addEventListener('change', () => {
      config.showCount = showCount.value === 'on';
      interval.disabled = !config.showCount;
      onChange();
    });
    preset.addEventListener('change', () => {
      if (!preset.value) return;
      cells.value = preset.value;
      cells.dispatchEvent(new Event('input'));
      preset.value = '';
    });
    container.querySelectorAll('input[data-essay]').forEach(input => {
      const key = input.dataset.essay;
      if (input.type === 'number'){
        input.addEventListener('input', () => {
          if (!input.value) return;
          config[key] = readNumber(key, input.value);
          onChange();
        });
        input.addEventListener('blur', () => { input.value = readNumber(key, config[key]); });
      } else {
        input.addEventListener('input', () => { config[key] = input.value; onChange(); });
      }
    });
  },

  updatePreviewInfo(container, fragments){
    const summary = container.querySelector('[data-essay-summary]');
    if (!summary || !fragments.length) return;
    const warning = fragments.find(fragment => fragment.querySelector('.essay-warning'));
    if (warning){
      summary.textContent = warning.querySelector('.essay-warning').textContent;
      return;
    }
    const rows = fragments.reduce((sum, fragment) => sum + fragment.querySelector('.essay-grid').childElementCount, 0);
    const pages = new Set(fragments.map(fragment => fragment.closest('.page')));
    summary.textContent = `每行 ${fragments[0].dataset.essayColumns} 格，共 ${rows} 行，占 ${pages.size} 面、${fragments.length} 栏。`;
  },

  render(config){
    const cells = readNumber('cells', config.cells);
    const size = readNumber('size', config.size);
    const gap = readNumber('gap', config.gap);
    const interval = readNumber('interval', config.interval);
    const maxWidth = blockInnerMM();
    const columns = Math.floor(maxWidth / size);
    const title = esc(String(config.title || '作文题').slice(0, 80));
    const instructions = esc(String(config.instructions ?? '').slice(0, 200));
    const rows = [];
    for (let start = 1; columns > 0 && start <= cells; start += columns){
      const row = [];
      for (let n = start; n <= Math.min(start + columns - 1, cells); n++){
        const count = config.showCount !== false && n % interval === 0;
        row.push(`<span class="essay-cell">${count ? `<span class="essay-count">${n}</span>` : ''}</span>`);
      }
      rows.push(`<div class="essay-row">${row.join('')}</div>`);
    }
    return `<div class="blk essay" data-essay-columns="${columns}" style="${esc(commonStyle(config))};--essay-size:${size}mm;--essay-gap:${gap}mm">
      <div class="blk-title">${title}</div>
      ${instructions ? `<div class="essay-instructions">${instructions}</div>` : ''}
      ${columns > 0
        ? `<div class="essay-grid${gap === 0 ? ' essay-grid-flush' : ''}" data-page-rows>${rows.join('')}</div>`
        : `<div class="essay-warning">本栏最多可用 ${Math.max(0, Math.floor(maxWidth * 10) / 10)} mm，请减小方格边长。</div>`}
    </div>`;
  }
};
