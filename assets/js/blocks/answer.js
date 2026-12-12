// 模块：解答题（可设作答区高度；可选「横线」样式；每题可在作答区内叠加图片，九宫格定位）
//
// 人工阅卷（主观题）：每题可设「满分」，并可拆成若干「小问」分别给分。
// 作答区坐标会随模板导出（data-region → questions[].region），扫描端据此把该题的
// 作答区裁出来给老师打分 —— 老师不用在整页里找题。
import { esc, commonStyle, compressImage, dataUrlKB } from '../core/util.js';
import { ansTargetFor } from '../core/uistate.js';
import { normalizeGrade, gradeAttrs, gradeConfigHTML, bindGrade } from '../core/grading.js';

const MAX_INPUT = 20 * 1024 * 1024;

// 图片在作答区内的九宫格位置：value → 中文名
const POS = [
  ['tl', '左上'], ['tc', '上中'], ['tr', '右上'],
  ['ml', '左中'], ['mc', '居中'], ['mr', '右中'],
  ['bl', '左下'], ['bc', '下中'], ['br', '右下']
];
const POS_NAME = Object.fromEntries(POS);
const clampPos = v => (POS_NAME[v] ? v : 'mc');

const qDef = () => ({ h: 160, img: '', ratio: 0, imgW: 60, imgPos: 'mc', points: 0, subs: [] });

export default {
  type: 'answer',
  name: '解答题',
  icon: '📐',
  defaults: () => ({
    title: '三、解答题',
    startNo: 13,
    lined: false,
    lineGap: 8,
    questions: [ qDef() ]
  }),

  configUI(container, config, onChange, block){
    config.questions.forEach(q => {
      if (q.img === undefined) q.img = '';
      if (q.ratio === undefined) q.ratio = 0;
      if (q.imgW === undefined) q.imgW = 60;
      if (q.imgPos === undefined) q.imgPos = 'mc';
      normalizeGrade(q);
    });
    const actQ = Math.min(ansTargetFor(block && block.id), config.questions.length - 1);

    container.innerHTML = `
      <label>标题
        <input type="text" data-k="title" value="${esc(config.title)}">
      </label>
      <label>起始题号
        <input type="number" min="1" max="200" data-k="startNo" value="${config.startNo}">
      </label>
      <label>作答区样式
        <select data-k="lined">
          <option value="false">空白</option>
          <option value="true">横线</option>
        </select>
      </label>
      <label>横线间距(mm)
        <input type="number" min="4" max="20" data-k="lineGap" value="${config.lineGap ?? 8}">
      </label>
      <p class="hint">横线间距仅在「横线」样式下生效。每题的「作答区高度」单位 mm（40–400）——<b>也可以直接在右侧预览区拖动作答区的下边缘实时调整</b>。<br>
      <b>图片贴在作答区内</b>：选中本模块后，把鼠标停在预览区某个作答区上，按 <b>Ctrl+V</b> 即贴进该题（也可用下面的文件选择）；图片<b>叠加在作答区内、不占高度也不挤压横线</b>，位置用九宫格调整，超出作答区的部分会被裁切 —— 图太大就调小「图片宽」或加高作答区。<br>
      <b>人工阅卷</b>：给某题填「满分」即把它纳入阅卷（满分填 0 则不纳入）。可只给整题一个分数，也可点「+ 小问」拆成几个小问分别给分 —— 导出的模板会带上这一整块作答区的位置，扫描端阅卷时自动把该题裁出来给老师打分。</p>
      <div class="qlist" id="ans-list"></div>
      <button class="addbtn" data-act="add">+ 增加一题</button>
    `;
    const list = container.querySelector('#ans-list');

    const renderList = () => {
      const cur = Math.min(ansTargetFor(block && block.id), config.questions.length - 1);
      const startNo = Math.max(1, +config.startNo || 1);
      list.innerHTML = config.questions.map((q, i) => `
        <div class="qcard${i === cur ? ' on' : ''}">
          <div class="qrow">
            <span>第 ${startNo + i} 题${i === cur ? ' <em class="qcur">当前</em>' : ''}</span>
            <label style="margin:0;">作答区高度(mm)
              <input type="number" min="40" max="400" data-i="${i}" data-f="h" value="${q.h}">
            </label>
            <button data-del="${i}" class="danger">✕</button>
          </div>
          <div class="qrow" style="align-items:center;">
            <label style="margin:0;flex:1;">图片
              <input type="file" accept="image/*" data-img="${i}">
            </label>
          </div>
          <div class="qrow">
            <label style="margin:0;">图片宽(%)
              <input type="number" min="5" max="100" data-imgw="${i}" value="${q.imgW ?? 60}">
            </label>
            <label style="margin:0;">位置
              <select data-imgpos="${i}">
                ${POS.map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}
              </select>
            </label>
          </div>
          <div class="qrow">
            <button data-imgclear="${i}" ${q.img ? '' : 'disabled'}>清除图片</button>
          </div>
          ${q.img ? `<div class="img-thumb"><img src="${q.img}" alt=""></div>
            <p class="hint" style="margin:2px 0 0;">已插入图片（约 ${dataUrlKB(q.img)} KB），位置：${POS_NAME[clampPos(q.imgPos)]}</p>` : ''}
          ${gradeConfigHTML(q, { label: '第 ' + (startNo + i) + ' 题' })}
        </div>`).join('');

      list.querySelectorAll('[data-imgpos]').forEach(sel => {
        sel.value = clampPos(config.questions[+sel.dataset.imgpos].imgPos);
      });

      list.querySelectorAll('[data-f="h"]').forEach(inp => inp.addEventListener('input', e => {
        config.questions[+e.target.dataset.i].h = parseInt(e.target.value) || 80; onChange();
      }));
      list.querySelectorAll('[data-imgw]').forEach(inp => inp.addEventListener('input', e => {
        config.questions[+e.target.dataset.imgw].imgW = Math.max(5, Math.min(100, parseInt(e.target.value) || 60)); onChange();
      }));
      list.querySelectorAll('[data-imgpos]').forEach(sel => sel.addEventListener('change', e => {
        config.questions[+e.target.dataset.imgpos].imgPos = clampPos(e.target.value); onChange();
      }));
      list.querySelectorAll('[data-img]').forEach(inp => inp.addEventListener('change', e => {
        const i = +e.target.dataset.img;
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        if (!/^image\//.test(f.type)) return;
        if (f.size > MAX_INPUT){ alert('图片过大（>20MB），请先压缩后再试。'); e.target.value = ''; return; }
        compressImage(f, res => {
          if (!res || !res.url) return;
          config.questions[i].img = res.url;
          config.questions[i].ratio = res.ratio || 0;
          if (!config.questions[i].imgPos) config.questions[i].imgPos = 'mc';
          renderList(); onChange();
        });
        e.target.value = '';
      }));
      list.querySelectorAll('[data-imgclear]').forEach(b => b.addEventListener('click', e => {
        const i = +e.target.dataset.imgclear;
        config.questions[i].img = ''; config.questions[i].ratio = 0;
        renderList(); onChange();
      }));
      list.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', e => {
        config.questions.splice(+e.target.dataset.del, 1);
        if (config.questions.length === 0) config.questions.push(qDef());
        renderList(); onChange();
      }));
      // 人工阅卷：每题一个「满分 + 小问」区块（小问增删要重绘这张卡片）
      list.querySelectorAll('.qcard').forEach((card, i) => {
        bindGrade(card, config.questions[i], { onChange, rerender: renderList });
      });
    };
    renderList();

    container.querySelector('[data-act="add"]').addEventListener('click', () => {
      config.questions.push(qDef()); renderList(); onChange();
    });
    container.querySelector('[data-k="title"]').addEventListener('input', e => { config.title = e.target.value; onChange(); });
    container.querySelector('[data-k="startNo"]').addEventListener('input', e => { config.startNo = parseInt(e.target.value) || 1; onChange(); });
    const linedSel = container.querySelector('[data-k="lined"]');
    linedSel.value = String(!!config.lined);
    linedSel.addEventListener('change', e => { config.lined = (e.target.value === 'true'); onChange(); });
    container.querySelector('[data-k="lineGap"]').addEventListener('input', e => { config.lineGap = parseInt(e.target.value) || 8; onChange(); });
  },

  updatePreviewInfo(container, fragments){
    container.querySelectorAll('[data-fit-note]').forEach(note => note.remove());
    for (const fragment of fragments){
      fragment.querySelectorAll('[data-fitted-height]').forEach(ab => {
        const field = container.querySelector(`[data-f="h"][data-i="${ab.dataset.qi}"]`);
        if (!field) return;
        const note = document.createElement('p');
        note.dataset.fitNote = '';
        note.textContent = `当前纸张实际作答高度为 ${ab.dataset.fittedHeight} mm，已保留原设置。`;
        field.closest('.qrow').after(note);
      });
    }
  },

  render(config){
    const start = Math.max(1, +config.startNo || 1);
    const lined = !!config.lined;
    const lg = Math.max(4, parseInt(config.lineGap) || 8);
    const qs = config.questions.map((q, i) => {
      const h = Math.max(40, +q.h || 120);
      const abCls = lined ? 'ab lined' : 'ab';
      const abStyle = `height:${h}mm;` + (lined ? `--lg:${lg}mm` : '');
      const imgW = Math.max(5, Math.min(100, +q.imgW || 60));
      const pos = clampPos(q.imgPos);
      // 图片叠加在作答区内：定位层铺满盒子、flex 九宫格对齐；宽度 % 放在 img 上，
      // max-height:100% 由 CSS 解析（= 作答区高度），超出部分由 .ab 的 overflow:hidden 裁切
      const imgHtml = q.img
        ? `<div class="ans-ov pos-${pos}"><img src="${q.img}" style="width:${imgW}%;${(+q.ratio > 0) ? `aspect-ratio:${q.ratio};` : ''}"></div>`
        : '';
      // data-region：这一整块作答区就是「整题一块」的阅卷区域，omr.js 量它导出模板
      return `<div class="ans-box">
        <div class="ah">${start + i}.</div><div class="${abCls}" data-region="${start + i}"${gradeAttrs(q)} style="${abStyle}">${imgHtml}</div></div>`;
    }).join('');
    return `<div class="blk" style="${commonStyle(config)}"><div class="blk-title">${esc(config.title)}</div><div data-page-rows="answers">${qs}</div></div>`;
  }
};
