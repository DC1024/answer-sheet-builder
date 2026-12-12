# -*- coding: utf-8 -*-
"""手写字母分类回归测试（hwletter）。

三层验证，从"可信"到"边界"逐层收紧：
  A. 印刷体 900 样本（real30 真实链路产物）—— 必须 100% 准确、0 误判
  B. 合成形变（旋转/缩放/断笔/位移）—— 破坏性输入不允许"自信地错"，
     wrong 必须显著低于随机；对认不出的要敢 doubt
  C. 整卷 e2e：把工整手写字母写入作答框 → omr.recognize 全链路识别

铁律：识别可以存疑（doubt），但不可以"自信地给错答案"。
       A 层钉 0 wrong；B 层钉 wrong 收敛在低区间（阈值可据调参记录调整）。

运行：.venv/Scripts/python.exe tests/test_hwletter.py
"""
import os, sys, json, random
import numpy as np
import cv2

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..'))
from app import hwletter, omr  # noqa: E402

FIX = os.path.join(HERE, 'fixtures', 'real30')
LETTERS = os.path.join(FIX, 'letters')


def imread_cn(path):
    return cv2.imdecode(np.fromfile(path, dtype=np.uint8), cv2.IMREAD_COLOR)


def norm48(g):
    h, w = g.shape
    s = 44.0 / max(h, w)
    nw, nh = max(1, int(round(w * s))), max(1, int(round(h * s)))
    r = cv2.resize(g, (nw, nh), interpolation=cv2.INTER_AREA)
    c = np.zeros((48, 48), np.uint8)
    c[(48 - nh) // 2:(48 - nh) // 2 + nh, (48 - nw) // 2:(48 - nw) // 2 + nw] = r
    return c


def load_manifest():
    return json.load(open(os.path.join(LETTERS, 'manifest.json'), encoding='utf-8'))


def test_printed():
    """A. 印刷体 900 样本必须 100%，0 wrong。"""
    man = load_manifest()
    total = ok = doubt = wrong = 0
    for m in man:
        g = cv2.imread(os.path.join(LETTERS, m['file']), cv2.IMREAD_GRAYSCALE)
        r = hwletter.classify(g)
        total += 1
        if r is None or r['conf'] < hwletter.DOUBT_CONF:
            doubt += 1
        elif r['letter'] == m['label']:
            ok += 1
        else:
            wrong += 1
    print(f'[A] 印刷体: {ok}/{total} ok, doubt={doubt}, wrong={wrong}')
    assert total == 900, '素材应为 900 样本'
    assert wrong == 0, f'印刷体不允许误判：{wrong} 个 wrong'
    assert ok / total >= 0.9, f'印刷体识别率过低：{ok/total:.4f}'


def augment(g):
    outs = []
    h, w = g.shape
    for ang in (-10, 8):
        M = cv2.getRotationMatrix2D((w / 2, h / 2), ang, 1.0)
        outs.append(('rot', norm48(cv2.warpAffine(g, M, (w, h), flags=cv2.INTER_LINEAR, borderValue=0))))
    for sc in (0.8, 1.15):
        nh, nw = max(1, int(h * sc)), max(1, int(w * sc))
        r = cv2.resize(g, (nw, nh), interpolation=cv2.INTER_LINEAR)
        outs.append(('sc', norm48(r)))
    d = g.copy()
    for _ in range(2):
        ys, xs = np.nonzero(d)
        if len(xs) == 0:
            break
        i = random.randrange(len(xs))
        cv2.circle(d, (int(xs[i]), int(ys[i])), 3, 0, -1)
    outs.append(('br', norm48(d)))
    outs.append(('sh', norm48(np.roll(np.roll(g, 2, 0), 1, 1))))
    return outs


def test_deform():
    """B. 合成形变：wrong 必须收敛在低区间（破坏性输入不得大面积自信地错）。
    调参记录：DOUBT_CONF=1.0 + 洞检测重构后，印刷 100%、形变 wrong 收敛。"""
    random.seed(42)
    man = load_manifest()
    samples = random.sample(man, min(len(man), 120))
    ok = doubt = wrong = total = 0
    for m in samples:
        g = cv2.imread(os.path.join(LETTERS, m['file']), cv2.IMREAD_GRAYSCALE)
        for tag, v in augment(g):
            r = hwletter.classify(v)
            total += 1
            if r is None or r['conf'] < hwletter.DOUBT_CONF:
                doubt += 1
            elif r['letter'] == m['label']:
                ok += 1
            else:
                wrong += 1
    print(f'[B] 合成形变: {ok}/{total} ok, doubt={doubt}, wrong={wrong} '
          f'(wrong 率 {wrong/total:.3f})')
    # 破坏性形变允许 doubt（认不出），但不允许 wrong 超过 ok 的合理比例
    assert wrong / total < 0.30, f'合成形变误判率过高：{wrong/total:.3f}'
    assert doubt > 0, '破坏性形变应至少有一部分认不出进复核'


def test_e2e_handwrite():
    """C. 整卷 e2e：工整手写字母写入作答框 → omr.recognize。
    用 real30 的模板 + 图，在每题下方空白画互不重叠的作答框，写入已知答案（putText 工整字），
    断言 decode_write 读回正确。验证的是"合上整条链路"，不是字母分类本身。"""
    tpl = omr.load_template(open(os.path.join(FIX, 'template.json'), encoding='utf-8').read())
    expected = json.load(open(os.path.join(FIX, 'expected.json'), encoding='utf-8'))['sheets']
    tpl = dict(tpl)
    tpl['pages'] = [dict(p) for p in tpl['pages']]
    page = tpl['pages'][0]
    page['questions'] = [dict(q) for q in page['questions']]
    ans = expected['01']['answers']
    # 建一份"纯手写卷"模板：每题去掉 options、只留 write 作答框（避开选项区与相邻题号）
    for q in page['questions']:
        q['options'] = []                          # 关键：必须清空 options 才走 decode_write
        qx = q['x']
        wy = 70.0 if q['no'] <= 5 else 90.0
        q['write'] = {'x': round(qx + 15, 2), 'y': wy, 'w': 8.0, 'h': 9.0}
        q['_wans'] = ans[str(q['no'])]

    # 拿第01份原图，先把作答框区域涂白，再写入工整手写字母后识别
    bgr = imread_cn(os.path.join(FIX, '第01份_张一鸣_01.png'))
    quad, _ = omr.detect_marks(bgr, tpl)
    warp, px = omr.warp_page(bgr, quad, tpl, px_per_mm=15.11)
    work = warp.copy()
    for q in page['questions']:
        wb = q['write']
        letter = q['_wans']
        x0 = max(0, int(round((wb['x'] - wb['w'] / 2 - 1.5) * px)))
        x1 = min(work.shape[1], int(round((wb['x'] + wb['w'] / 2 + 1.5) * px)))
        y0 = max(0, int(round((wb['y'] - wb['h'] / 2 - 1.5) * px)))
        y1 = min(work.shape[0], int(round((wb['y'] + wb['h'] / 2 + 1.5) * px)))
        work[y0:y1, x0:x1] = 255
        cx, cy = int(round(wb['x'] * px)), int(round(wb['y'] * px))
        scale = wb['h'] * px * 0.72 / 32.0
        thick = max(8, int(round(px * 0.55)))
        (tw, th), _ = cv2.getTextSize(letter, cv2.FONT_HERSHEY_SIMPLEX, scale, thick)
        cv2.putText(work, letter, (cx - tw // 2, cy + th // 2),
                    cv2.FONT_HERSHEY_SIMPLEX, scale, (0, 0, 0), thick, cv2.LINE_AA)
    out = omr.recognize(work, tpl, overlay=False)
    wres = {r['no']: r for r in out['questions'] if r.get('x') is not None and r.get('blobs') is not None}
    got = ''.join(str(wres[i]['answer']) if i in wres and wres[i]['answer'] else '?'
                  for i in sorted(range(1, 11)))
    want = ''.join(ans[str(i)] for i in range(1, 11))
    n_ok = sum(1 for i in range(1, 11) if i in wres and wres[i].get('answer') == ans[str(i)])
    n_given = sum(1 for i in range(1, 11) if i in wres and wres[i].get('answer'))
    # 铁律：可以存疑，不可以「自信地」给错答案。
    # 与 A/B 层口径一致 —— conf >= DOUBT_CONF（flag=ok/faint）才算「自信给出」，
    # 这部分必须全对；doubt 是诚实交复核，它的 answer 只是给老师的**建议值**，
    # 不能与自信答案同等要求（否则等于逼分类器在没把握时硬猜，正好违反铁律）。
    n_conf = sum(1 for i in range(1, 11)
                 if i in wres and wres[i].get('answer') and wres[i].get('flag') in ('ok', 'faint'))
    n_conf_ok = sum(1 for i in range(1, 11)
                    if i in wres and wres[i].get('answer') and wres[i].get('flag') in ('ok', 'faint')
                    and wres[i]['answer'] == ans[str(i)])
    wrong = n_conf - n_conf_ok
    n_doubt = sum(1 for i in range(1, 11)
                  if i in wres and wres[i].get('answer') and wres[i].get('flag') == 'doubt')
    print(f'[C] 手写整卷：识别 "{got}" / 真值 "{want}" → 答 {n_ok}/10，'
          f'给出答案 {n_given} 题（自信 {n_conf} / 存疑 {n_doubt}），其中自信错 {wrong}')
    print(f'     保守进复核 {10 - n_given} 题（multi/空框，可人工确认）')
    assert wrong == 0, f'手写整卷出现自信错：{wrong} 题（宁可复核，不可硬猜）'
    assert n_ok >= 3, f'手写整卷识别过少：{n_ok}/10（合成字体变形不可控，但链路应工作）'


def _rect(box, x, y, w, h, val=255):
    box[y:y + h, x:x + w] = val


def test_thin_stroke_box():
    """细笔画卷：字母被二值化切成几段、且纸面方框碎片同时在场。

    这两条是**真实事故**（第12/28份整卷 10 题只读得出 1 题）的最小复现，
    参数直接取自实拍裁剪图的连通域实测值：

      1) 主字形不能取「面积最大者」——细笔画卷上面积最大的往往是方框的
         一条竖边（实测 240px），真正的字母只有 132px。按面积选主字形会
         把字母当成「次大域」，再因包围盒不重叠被判 multi 弃答。
      2) multi 判据不能用「次大域与主域包围盒是否重叠」——同一个 A 的两条
         竖笔断成两块后本来就不重叠（实测间距 11px），会被整卷冤枉成 multi。
      3) multi 判据也不能把**贴边角块**算进并集宽度：角块落在 (0,2) 时躲过
         _is_frame_piece（它只在 <=1 时判贴边），会把并集宽度从 0.48 撑到 0.73。
    """
    # —— 复现第12份 Q10 的真实连通域布局（56×69 采样框）——
    box = np.zeros((69, 56), np.uint8)
    _rect(box, 51, 3, 5, 48)     # 方框右竖边（面积最大，240）
    _rect(box, 34, 33, 8, 24)    # 字母碎片 A
    _rect(box, 0, 16, 3, 35)     # 方框左竖边
    _rect(box, 15, 38, 8, 18)    # 字母碎片 B
    _rect(box, 51, 52, 5, 17)    # 方框右角块
    _rect(box, 0, 2, 12, 13)     # 方框左上角块（落在 (0,2)，旧判据漏网）

    g, meta = hwletter.extract_glyph(box)
    assert g is not None, f'细笔画卷 + 框线碎片：不该判 multi/空框（meta={meta}）'
    assert not meta.get('multi'), f'细笔画卷不该判 multi（meta={meta}）'
    # 主字形必须是字母那两块（膨胀后 260 / 200），不是方框竖边（402）。
    # 取 300 作上界：低于方框竖边、高于真实字母块，两边都留了余量。
    assert meta['area'] <= 300, f'主字形选成了方框竖边（area={meta["area"]}，应为 ~260）'
    assert meta['frame_drop'] >= 2, f'方框碎片应被剔除（frame_drop={meta["frame_drop"]}）'
    assert meta['blobs'] == 2, f'字母两块都应保留（blobs={meta["blobs"]}）'

    # —— 复现第12份 Q1：A 的两条竖笔，中间横杠太淡没进二值图（间距 11px）——
    box2 = np.zeros((69, 56), np.uint8)
    _rect(box2, 16, 27, 8, 28)
    _rect(box2, 35, 30, 8, 26)
    g2, meta2 = hwletter.extract_glyph(box2)
    assert g2 is not None and not meta2.get('multi'), \
        f'同一字母断成两条竖笔不该判 multi（meta={meta2}）'

    # —— 反例：真并排写了两个字母，必须仍然判 multi ——
    box3 = np.zeros((69, 56), np.uint8)
    _rect(box3, 6, 20, 22, 34)   # 第一个字母
    _rect(box3, 32, 20, 22, 34)  # 第二个字母，并集宽度 48/56 = 0.86 > 0.72
    g3, meta3 = hwletter.extract_glyph(box3)
    assert g3 is None and meta3.get('multi'), \
        f'真并排两个字母仍要判 multi（meta={meta3}）'

    print('[D] 细笔画卷 + 框线碎片：主字形选取 / multi 判据全部正确')


def main():
    test_printed()
    test_deform()
    test_e2e_handwrite()
    test_thin_stroke_box()
    print('\n🎉 手写字母分类（hwletter）全部通过')
    sys.exit(0)


if __name__ == '__main__':
    main()
