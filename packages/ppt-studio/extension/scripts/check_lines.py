"""Verify the visible line breaks in the Office PDF, in slide coordinates."""
import json
import re
import subprocess
import sys
import unicodedata
from xml.etree import ElementTree as ET


def compact(s):
    return re.sub(r'[\s\u200b\u00ad]', '', unicodedata.normalize('NFKC', str(s)))


def boxes(plan):
    for el in plan['elements']:
        o = el['options']
        name = o.get('objectName', '')
        if el['type'] == 'text' and not o.get('rotate') and compact(el['data']):
            yield name, el['data'], o
        if el['type'] != 'table':
            continue
        widths = o.get('colW')
        if not isinstance(widths, list):
            continue
        heights = o.get('rowH') or o['h'] / len(el['data'])
        y = o['y']
        for i, row in enumerate(el['data']):
            x = o['x']
            h = heights[i] if isinstance(heights, list) else heights
            for j, cell in enumerate(row):
                v = cell.get('text') if isinstance(cell, dict) else cell
                if compact(v):
                    yield f'{name}[{i+1},{j+1}]', v, dict(x=x, y=y, w=widths[j], h=h)
                x += widths[j]
            y += h


def rows_in(words, box):
    x, y, w, h = (box[k]*72 for k in 'xywh')
    lines = []
    for cy, cx, height, value in words:
        if not (x <= cx <= x+w and y <= cy <= y+h):
            continue
        if not lines or cy - lines[-1][0] > height * .43:
            lines.append((cy, []))
        lines[-1][1].append((cx, value))
    return [compact(''.join(s for _, s in sorted(row))) for _, row in lines]


def problem(lines, name, value):
    if len(lines) < 2:
        return
    # Intentional breaks are authored content. Still catch an extra automatic break.
    if lines == [compact(s) for s in value.splitlines() if compact(s)]:
        return
    if re.search(r'-(action|when|condition|from|to)-\d+$', name) and len(compact(value)) <= 7:
        return 'label-wrap', '短标签换行，请缩短标签或给图更多横向空间'
    cursor = 0
    original = unicodedata.normalize('NFKC', value)
    positions = [i for i, ch in enumerate(original) if compact(ch)]
    for a, b in zip(lines, lines[1:]):
        cursor += len(a)
        if 0 < cursor < len(positions) and positions[cursor] > positions[cursor-1]+1:
            continue
        if (re.search(r'\d[:./]?$', a) and re.match(r'^[:./%]?\d|^%', b)
                or re.search('[A-Za-z]$', a) and re.match('^[A-Za-z]', b)):
            return 'token-wrap', '时间、数值或英文单词断开，请调整相邻文字或列宽'
    tail = re.sub(r'[^\w]', '', lines[-1])
    if len(tail) <= 1 and len(compact(value)) >= 3:
        return 'orphan', '末行孤字，请精简或调整分栏'
    if re.match(r'^(?:slide-title|cover-title|block-\d+-text)$', name) and len(tail) == 2 and len(lines[-2]) >= 8:
        return 'short-tail', '末行过短，请平衡两行长度或缩短引语'


def inspect(plans, pages):
    issues = []
    matched = total = 0
    if len(pages) != len(plans) or not pages:
        raise ValueError('PDF 页数与文稿不一致')
    for slide, (page, plan) in enumerate(zip(pages, plans), 1):
        words = []
        for word in page.findall('.//{*}word'):
            l, r, t, b = (float(word.get(k)) for k in ('xMin', 'xMax', 'yMin', 'yMax'))
            words.append(((t+b)/2, (l+r)/2, b-t, word.text or ''))
        words.sort()
        for name, value, box in boxes(plan):
            total += 1
            lines = rows_in(words, box)
            if ''.join(lines) != compact(value):
                # Charts, adjacent objects and font substitutions can disturb extraction.
                # Do not invent a line break or silently certify an unverified field.
                error = 'unverified', '未能在文本框内核对完整文字，请检查溢出或遮挡'
            else:
                matched += 1
                error = problem(lines, name, str(value))
            if error:
                kind, message = error
                issues.append(dict(slide=slide, shape=name, type=kind, severity='error',
                                   message=f'{message}「{str(value)[:55]}」', lines=lines,
                                   bbox={k: box[k] for k in 'xywh'}))
    return dict(checked=True, passed=not issues, matched=matched, total=total, issues=issues)


if __name__ == '__main__':
    with open(sys.argv[1], encoding='utf8') as f:
        plans = json.load(f)
    data = subprocess.check_output(['pdftotext', '-bbox-layout', sys.argv[2], '-'], timeout=25)
    report = inspect(plans, ET.fromstring(data).findall('.//{*}page'))
    with open(sys.argv[3], 'w', encoding='utf8') as f:
        json.dump(report, f, ensure_ascii=False)
