#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Build pinned Appendix 1 food-group hazard matrix snapshot from the official FDA PCHF draft guidance PDF.

Source: FDA official Appendix 1 PDF https://www.fda.gov/media/99581/download (copy date 2026-12-30),
SHA-256 901dbd904b5f88dca2a703bc2c8bb6faf1d8df5718e8a6becaebd1845393ac35, 97 pages.
FDA website contents are generally public domain (FDA Website Policies); copy date and URL are recorded.

Requires: Python 3.10+ and pdfplumber 0.11.x (validated with pdfplumber 0.11.9 on Python 3.12).
Re-running against the unmodified PDF produces byte-identical JSON (no timestamps, deterministic output).

Usage:
    py -X utf8 scripts/build-app1-hazard-matrix.py        # Windows (py launcher)
    python3 -X utf8 scripts/build-app1-hazard-matrix.py   # environments where python3 has pdfplumber
"""
import hashlib
import json
import re
import sys
from pathlib import Path

import pdfplumber

ROOT = Path(__file__).resolve().parents[1]
SRC_PDF = ROOT / 'benchmark' / 'm0' / 'sources' / 'guide-FDA-PCHF-99581.pdf'
OUT_JSON = ROOT / 'src' / 'modules' / 'knowledge' / 'data' / 'app1HazardMatrix.json'

EXPECTED_PDF_SHA256 = '901dbd904b5f88dca2a703bc2c8bb6faf1d8df5718e8a6becaebd1845393ac35'
EXPECTED_PDF_BYTES = 960175
EXPECTED_PDF_PAGES = 97
SOURCE_URL = 'https://www.fda.gov/media/99581/download'
SNAPSHOT_DATE = '2026-12-30'

# Explicit per-group page spans in the official 97-page PDF (verified page by page).
# Matrix groups include footnote-only continuation pages; narrative groups are 2A/2F/2M/2N.
GROUP_SPANS = [
    ('1A', 31, 36), ('1B', 37, 41), ('1C', 42, 47), ('1D', 48, 50),
    ('1E', 51, 54), ('1F', 55, 56), ('1G', 57, 57), ('1H', 58, 61),
    ('1I', 62, 63), ('1J', 64, 65), ('1K', 66, 67), ('1L', 68, 68),
    ('1M', 69, 71), ('1N', 72, 73), ('1O', 74, 75), ('1P', 76, 77),
    ('2A', 80, 80), ('2B', 81, 81), ('2C', 82, 82), ('2D', 83, 83),
    ('2E', 84, 84), ('2F', 85, 85), ('2G', 86, 86), ('2H', 87, 87),
    ('2I', 88, 88), ('2J', 89, 90), ('2K', 91, 91), ('2L', 92, 92),
    ('2M', 93, 93), ('2N', 94, 94), ('2O', 95, 95), ('2P', 96, 96),
]
NARRATIVE_CODES = {'2A', '2F', '2M', '2N'}

FOOD_GROUP_ZH = {
    'A': '烘焙食品',
    'B': '饮料',
    'C': '食品添加剂、着色剂与 GRAS 物质',
    'D': '巧克力与糖果',
    'E': '乳与乳制品',
    'F': '调味酱、调味品与蘸酱',
    'G': '蛋与蛋制品',
    'H': '水果与蔬菜',
    'I': '野味肉制品',
    'J': '谷物、豆类、面粉与淀粉',
    'K': '坚果与籽类',
    'L': '油脂与油制品',
    'M': '零食与休闲食品',
    'N': '汤类与酱汁',
    'O': '香辛料与香草',
    'P': '食品甜味剂（营养性与非营养性）',
}

HAZARD_ZH = {
    'Bacillus cereus': '蜡样芽孢杆菌',
    'Clostridium botulinum': '肉毒梭菌',
    'C. perfringens': '产气荚膜梭菌',
    'Brucella spp.': '布鲁氏菌属',
    'Campylobacter spp.': '弯曲菌属',
    'Pathogenic E. coli': '致病性大肠杆菌',
    'Salmonella spp.': '沙门氏菌',
    'L. monocytogenes': '单核细胞增生李斯特菌',
    'S. aureus': '金黄色葡萄球菌',
    'Parasites': '寄生虫',
    'Viruses': '病毒',
    'Drug residues': '兽药残留',
    'Arsenic': '砷',
    'Cadmium': '镉',
    'Lead': '铅',
    'Mercury': '汞',
    'Mycotoxins/Natural toxins': '霉菌毒素/天然毒素',
    'Pesticides': '农药残留',
}

BIO_COLUMNS = ['Bacillus cereus', 'Clostridium botulinum', 'C. perfringens', 'Brucella spp.', 'Campylobacter spp.',
               'Pathogenic E. coli', 'Salmonella spp.', 'L. monocytogenes', 'S. aureus', 'Parasites', 'Viruses']

BOILERPLATE_RE = re.compile(r'^(Contains Non-binding Recommendations|Draft-Not for Implementation|Appendix 1 .* - Page \d+)$')
SKIP_CONTINUATION = {'Storage', 'Storage Conditions', 'Category # Subcategory Storage', 'Category # Subcategory Storage Conditions'}


def clean(s):
    return ' '.join((s or '').split())


def cell_text(page, box_coords):
    x0, y1, x1, y2 = box_coords
    return clean(page.filter(
        lambda z: z['object_type'] == 'char'
        and x0 <= (z['x0'] + z['x1']) / 2 < x1
        and y1 <= (z['top'] + z['bottom']) / 2 < y2,
    ).extract_text())


def extract_title(lines_text, label):
    for i, raw in enumerate(lines_text):
        t = clean(raw)
        if t.startswith(label + ':'):
            title = t
            nxt = clean(lines_text[i + 1]) if i + 1 < len(lines_text) else ''
            if nxt and nxt not in SKIP_CONTINUATION and not nxt.startswith('This Appendix') and not nxt.startswith('Storage') and not nxt.startswith('Category') and len(title) < 160:
                title = clean(title + ' ' + nxt)
            return title
    raise ValueError(f'title for {label} not found')


def body_paragraphs(lines_text, title_line):
    rest = []
    started = False
    for raw in lines_text:
        t = clean(raw)
        if not t or BOILERPLATE_RE.match(t):
            continue
        if not started:
            if t == title_line:
                started = True
            continue
        rest.append(t)
    paras = []
    for t in rest:
        if t.startswith('•') or not paras:
            paras.append(t)
        else:
            paras[-1] = paras[-1] + ' ' + t
    joined = re.sub(r'(?<=[a-z])- ([a-z])', r'-\1', '\n'.join(paras))
    return [p for p in joined.split('\n') if p.strip()]


def parse_footnotes(notes_text, code):
    if code == '1E':
        notes_text = notes_text.replace('. 2 The SMEs', '.\n2 The SMEs').replace('. 4 We recommend', '.\n4 We recommend')
    out = {}
    for m in re.finditer(r'(?ms)^([1-9]) *([A-Za-z(].*?)(?=^[1-9] *[A-Za-z(]|\Z)', notes_text):
        if m[1] in out:
            raise ValueError(f'duplicate footnote {code} {m[1]}')
        out[m[1]] = clean(m[2])
    return out


def hazard_labels_on_page(page, storage_right, comments_left, header_bottom, kind, code):
    label_clusters = {}
    for ch in page.chars:
        if ch.get('upright') is False and storage_right - 30 <= ch['x0'] <= comments_left and ch['bottom'] <= header_bottom + 1:
            label_clusters.setdefault(round(ch['x0'], 0), []).append(ch)
    labels = []
    for x0 in sorted(label_clusters):
        chars = label_clusters[x0]
        txt = clean(''.join(c['text'] for c in chars))
        xc = sum((c['x0'] + c['x1']) / 2 for c in chars) / len(chars)
        if labels and labels[-1][0].endswith('/'):
            prev_txt, prev_xc = labels[-1]
            labels[-1] = [prev_txt + txt, (prev_xc + xc) / 2]
        else:
            labels.append([txt, xc])
    names = [n.replace('cadmium', 'Cadmium') for n, _ in labels]
    expected = BIO_COLUMNS if kind == 'biological' else (
        ['Drug residues', 'Arsenic', 'Cadmium', 'Lead'] + (['Mercury'] if code == '2P' else []) + ['Mycotoxins/Natural toxins', 'Pesticides'])
    canon = {re.sub(r'\s+', '', e): e for e in expected}
    names = [canon.get(re.sub(r'\s+', '', n), n) for n in names]
    if names != expected:
        raise ValueError(f'{code}: unexpected hazard column labels {names} != {expected}')
    return names, [xc for _, xc in labels]


def build():
    raw_pdf = SRC_PDF.read_bytes()
    digest = hashlib.sha256(raw_pdf).hexdigest()
    if digest != EXPECTED_PDF_SHA256:
        raise ValueError(f'PDF SHA-256 mismatch! expected {EXPECTED_PDF_SHA256} got {digest}. Refusing to build from unpinned bytes.')
    if len(raw_pdf) != EXPECTED_PDF_BYTES:
        raise ValueError(f'PDF byte size mismatch: {len(raw_pdf)} != {EXPECTED_PDF_BYTES}')

    groups = []
    rows = []
    row_by_id = {}

    with pdfplumber.open(SRC_PDF) as pdf:
        if len(pdf.pages) != EXPECTED_PDF_PAGES:
            raise ValueError(f'PDF page count mismatch: {len(pdf.pages)} != {EXPECTED_PDF_PAGES}')
        for idx, (code, first, last) in enumerate(GROUP_SPANS):
            letter = code[1]
            kind = 'biological' if code[0] == '1' else 'chemical'
            mode = 'narrative' if code in NARRATIVE_CODES else 'matrix'
            label = ('Table ' if mode == 'matrix' else 'Food Group ') + code
            g_first_lines = [clean(l['text']) for l in pdf.pages[first - 1].extract_text_lines()[:12]]
            table_title = extract_title(g_first_lines, label)
            if kind == 'biological':
                assert 'food-related biological hazards' in table_title, table_title
            else:
                assert ('food-related chemical hazards' in table_title) or code == '2C' or mode == 'narrative', table_title

            if 'hazards for ' in table_title:
                food_en = table_title.split('hazards for ', 1)[1].strip()
            else:
                food_en = table_title.split(': ', 1)[1].strip()
            title_refs = []
            mref = re.match(r'^(.*[A-Za-z)])(\d+)$', food_en)
            if mref:
                food_en = mref.group(1)
                title_refs = [mref.group(2)]

            columns = []
            notes_texts = []
            narrative = []
            related_tables = []
            group_row_ids = []

            for n in range(first, last + 1):
                page = pdf.pages[n - 1]
                tables = [t for t in page.find_tables() if len(t.rows[0].cells) > 3]
                if not tables:
                    if mode == 'matrix':
                        # Footnote continuation page (no table): keep body text between header and footer.
                        note_txt = page.extract_text() or ''
                        note_txt = '\n'.join(l for l in note_txt.split('\n') if not BOILERPLATE_RE.match(clean(l)))
                        if clean(note_txt):
                            notes_texts.append(note_txt.strip())
                    continue
                if len(tables) != 1:
                    raise ValueError(f'{code} p{n}: expected 1 main table, got {len(tables)}')
                t = tables[0]
                trows = t.extract()
                storage_idx = trows[0].index('Storage\nConditions')
                comments_idx = trows[0].index('Comments')
                storage_right = t.rows[0].cells[storage_idx][2]
                comments_left = t.rows[0].cells[comments_idx][0]
                header_bottom = t.rows[0].cells[1][3]

                page_cols, centers = hazard_labels_on_page(page, storage_right, comments_left, header_bottom, kind, code)
                if columns and columns != page_cols:
                    raise ValueError(f'{code} p{n}: inconsistent hazard columns across pages')
                columns = page_cols

                notes_below = page.filter(lambda z: z['object_type'] == 'char' and (z['top'] + z['bottom']) / 2 > t.bbox[3]).extract_text() or ''
                notes_below = notes_below.split('Appendix 1 (Known')[0]
                notes_below = '\n'.join(l for l in notes_below.split('\n') if not BOILERPLATE_RE.match(clean(l)))
                if notes_below.strip():
                    notes_texts.append(notes_below.strip())

                x_words_page = [w for w in page.extract_words()
                                if re.fullmatch(r'X\d*', w['text'])
                                and storage_right < w['x0'] < comments_left and header_bottom < w['top'] < t.bbox[3]]
                used_x = 0
                nr = 0

                for r, layout in zip(trows[1:], t.rows[1:]):
                    if not r[1]:
                        continue
                    nr += 1
                    y1, y2 = layout.cells[1][1::2]
                    fields = []
                    for j in [0, 1, 2, storage_idx, comments_idx]:
                        hc = t.rows[0].cells[j]
                        fields.append(cell_text(page, (hc[0], y1, hc[2], y2)))
                    if not all(fields[:4]):
                        raise ValueError(f'{code} p{n} row {nr}: empty field {fields}')

                    row_x = sorted([w for w in x_words_page if y1 <= (w['top'] + w['bottom']) / 2 < y2], key=lambda w: w['x0'])
                    marks = {}
                    for w in row_x:
                        wx = (w['x0'] + w['x1']) / 2
                        hit = min(range(len(centers)), key=lambda i: abs(centers[i] - wx))
                        token = w['text']
                        if not re.fullmatch(r'X\d*', token):
                            raise ValueError(f'{code} p{n} row {nr}: bad mark token {token!r}')
                        if columns[hit] in marks:
                            raise ValueError(f'{code} p{n} row {nr}: duplicate mark for {columns[hit]}')
                        marks[columns[hit]] = token
                    used_x += len(row_x)

                    row_obj = {
                        'id': f'FDA-{code}-{n}-{nr}',
                        'group': code,
                        'pdfPage': n,
                        'categoryEn': fields[0],
                        'number': fields[1],
                        'subcategoryEn': fields[2],
                        'storageEn': fields[3],
                        'commentsEn': fields[4],
                        'marks': marks,
                    }
                    rows.append(row_obj)
                    row_by_id[row_obj['id']] = row_obj
                    group_row_ids.append(row_obj['id'])

                page_x_total = len(x_words_page)
                if used_x != page_x_total:
                    raise ValueError(f'{code} p{n}: assigned {used_x} X marks, page contains {page_x_total} mark tokens in table body')

            footnotes = parse_footnotes('\n'.join(notes_texts), code) if mode == 'matrix' else {}
            if mode == 'narrative':
                all_lines = [clean(l['text']) for l in pdf.pages[first - 1].extract_text_lines()]
                title_line = next(l for l in all_lines if l.startswith(label + ':'))
                narrative = body_paragraphs(all_lines, title_line)
                if not narrative or len(' '.join(narrative)) < 400:
                    raise ValueError(f'{code}: narrative extraction too short')
                related_tables = sorted({m.group(1) for m in re.finditer(r'Table ([12][A-P])\b', ' '.join(narrative))})

            links_used = {mk[1:] for rid in group_row_ids for mk in row_by_id[rid]['marks'].values() if len(mk) > 1}
            missing_links = links_used - set(footnotes.keys())
            if missing_links:
                raise ValueError(f'{code}: footnote links {missing_links} missing from footnotes {sorted(footnotes.keys())}')
            for k, v in footnotes.items():
                if 'Appendix 1 (Known' in v or 'This page intentionally left blank' in v or len(v) < 15:
                    raise ValueError(f'{code} footnote {k} looks wrong: {v[:120]}')

            groups.append({
                'code': code,
                'order': idx + 1,
                'groupNo': int(code[0]),
                'letter': letter,
                'hazardKind': kind,
                'hazardKindZh': '生物性危害' if kind == 'biological' else '化学性危害',
                'mode': mode,
                'tableLabel': label,
                'tableTitleEn': table_title,
                'foodGroupEn': food_en,
                'foodGroupZh': FOOD_GROUP_ZH[letter],
                'titleFootnoteRefs': title_refs,
                'pdfFirst': first,
                'pdfLast': last,
                'columns': columns,
                'columnZh': {c: HAZARD_ZH[c] for c in columns},
                'footnotes': footnotes,
                'narrativeEn': narrative,
                'relatedTableCodes': related_tables,
                'rowIds': group_row_ids,
                'rowCount': len(group_row_ids),
                'markCount': sum(len(row_by_id[rid]['marks']) for rid in group_row_ids),
            })

    total_row_marks = sum(len(r['marks']) for r in rows)
    if len(groups) != 32 or len([g for g in groups if g['mode'] == 'matrix']) != 28:
        raise ValueError('expected 32 groups (28 matrix + 4 narrative)')
    bio_rows = sum(g['rowCount'] for g in groups if g['hazardKind'] == 'biological')
    chem_rows = sum(g['rowCount'] for g in groups if g['hazardKind'] == 'chemical')
    if (len(rows), bio_rows, chem_rows) != (218, 183, 35):
        raise ValueError(f'row counts mismatch: total={len(rows)} bio={bio_rows} chem={chem_rows}')
    fn_total = sum(len(g['footnotes']) for g in groups)
    if fn_total != 65:
        raise ValueError(f'footnote count mismatch: {fn_total} != 65')

    payload = {
        'version': '2026-12-30.1',
        'sourceTitle': 'FDA Draft Guidance for Industry: Hazard Analysis and Risk-Based Preventive Controls for Human Food — Appendix 1 (Tables 1A–1P, Food Group 2A–2P)',
        'sourceUrl': SOURCE_URL,
        'sourcePdfFile': 'guide-FDA-PCHF-99581.pdf',
        'sourcePdfSha256': EXPECTED_PDF_SHA256,
        'sourcePdfBytes': EXPECTED_PDF_BYTES,
        'sourcePdfPages': EXPECTED_PDF_PAGES,
        'snapshotDate': SNAPSHOT_DATE,
        'frNoticeUrl': 'https://www.federalregister.gov/public-inspection/2024-01911',
        'note': 'From the official FDA Appendix 1 draft guidance PDF (SHA-256 pinned, copy date 2026-12-30). Marks X / X<n> are non-binding SME-identified known or reasonably foreseeable ("potential") hazards; numbered footnotes are reproduced per table. Tables do not identify hazards requiring preventive controls, do not pre-fill S/L and do not determine CCP/OPRP. Blank cells never exclude a hazard. Four chemical food groups (2A/2F/2M/2N) have no table and instead refer users to ingredient-specific tables (English narrative reproduced).',
        'hazardZhDictionary': HAZARD_ZH,
        'groupCount': len(groups),
        'rowCount': len(rows),
        'markCount': total_row_marks,
        'footnoteCount': fn_total,
        'groups': groups,
        'rows': rows,
    }
    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(payload, ensure_ascii=False, indent=2) + '\n'
    OUT_JSON.write_text(text, encoding='utf-8', newline='\n')
    out_sha = hashlib.sha256(text.encode('utf-8')).hexdigest()
    print(f'wrote {OUT_JSON} bytes={len(text.encode("utf-8"))} sha256={out_sha}')
    print(f'groups={len(groups)} rows={len(rows)} bioRows={bio_rows} chemRows={chem_rows} marks={total_row_marks} footnotes={fn_total}')


if __name__ == '__main__':
    sys.exit(build())
