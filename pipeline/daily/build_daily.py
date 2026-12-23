#!/usr/bin/env python3
"""Build docs/data/daily.json (오늘의 페이지 stories + quizzes) from daily_src.py.

Every adverse-reaction answer is checked against the label data in docs/data/d/<id>.json, and the
label line is quoted in the explanation. Run after editing daily_src.py:
    python3 pipeline/daily/build_daily.py
"""
import datetime, hashlib, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
DATA = os.path.join(ROOT, 'docs', 'data')
COMIC_DIR = os.path.join(ROOT, 'mobile', 'public', 'comics')
sys.path.insert(0, HERE)
from daily_src import COMICS, STORIES, QUIZZES  # noqa: E402

index = json.load(open(os.path.join(DATA, 'index.json'), encoding='utf-8'))
DRUGS = {d['id']: d for d in index['drugs']}
PROB = {p['id']: p['name'] for p in index['problems']}
BRIEF = json.load(open(os.path.join(DATA, 'brief.json'), encoding='utf-8'))
errors = []


def label(i):
    return json.load(open(os.path.join(DATA, 'd', DRUGS[i]['f'] + '.json'), encoding='utf-8'))


def place(i, answer, others):
    """Answer at a fixed but varied position, so it is not always A."""
    pos = int(hashlib.md5(i.encode()).hexdigest(), 16) % 4
    o = list(others)
    o.insert(pos, answer)
    return o, pos


def src_of(L):
    d = L.get('date', '')
    d = f'{d[:4]}.{d[4:6]}.{d[6:]}' if len(d) == 8 else d
    return f"식약처 의약품 허가정보 · {L['product']} 첨부문서 ({d})"


BRAND_FIX = {'levodopa': '마도파'}  # shorter everyday brand names for the questions


def name_of(i):
    d = dict(DRUGS[i])
    d['brand'] = BRAND_FIX.get(i, d.get('brand'))
    return f"{d['brand']}({d['ko']})" if d.get('brand') and d['brand'] != d['ko'] else d['ko']


stories, quizzes = [], []
seen = set()
for i, ing, en, title, lead, body in STORIES:
    if i not in DRUGS:
        errors.append(f'{i}: not in index.json')
        continue
    if i in seen:
        errors.append(f'{i}: story listed twice')
    seen.add(i)
    if ing not in DRUGS[i]['ko']:
        errors.append(f"{i}: ing '{ing}' is not part of the Korean name '{DRUGS[i]['ko']}'")
    story = {'id': i, 'ing': ing, 'en': en, 'title': title, 'lead': lead, 'body': body}
    if i in COMICS:
        story['comic'] = COMICS[i]
    stories.append(story)

for i, caps in COMICS.items():
    if i not in seen:
        errors.append(f'{i}: comic without a story')
    if len(caps) != 4:
        errors.append(f'{i}: a comic needs 4 captions, got {len(caps)}')
    for n in range(1, 5):
        if not os.path.exists(os.path.join(COMIC_DIR, f'{i}-{n}.jpg')):
            errors.append(f'{i}: missing picture mobile/public/comics/{i}-{n}.jpg')

for i, spec in QUIZZES.items():
    if i not in DRUGS:
        errors.append(f'{i}: not in index.json')
        continue
    L = label(i)
    adr = L['adr']
    kind = spec[0]
    ing = DRUGS[i]['ko']
    if kind in ('adr', 'notadr'):
        _, key, others, why = spec
        for k in [key] + others:
            if k not in PROB:
                errors.append(f'{i}: unknown problem id {k}')
        if kind == 'adr':
            if key not in adr: errors.append(f'{i}: answer {key} is not on the label')
            for k in others:
                if k in adr: errors.append(f'{i}: wrong option {k} IS on the label')
            q = f'{name_of(i)} 첨부문서의 이상반응 항목에 적혀 있는 것은 무엇일까요?'
            quote = adr.get(key, [0, '', ''])[2]
        else:
            if key in adr: errors.append(f'{i}: answer {key} IS on the label')
            for k in others:
                if k not in adr: errors.append(f'{i}: option {k} is not on the label')
            q = f'다음 중 {name_of(i)} 첨부문서의 이상반응 항목에 적혀 있지 않은 것은 무엇일까요?'
            quote = ''
        o, a = place(i, PROB.get(key, key), [PROB.get(k, k) for k in others])
        quote = quote.strip()
        if quote and '%' not in quote:
            quote = quote if len(quote) <= 90 else quote[:88].rstrip(' ,') + '…'
            why = f'{why} (첨부문서: "{quote}")'
        quizzes.append({'id': i, 'ing': ing, 'q': q, 'o': o, 'a': a, 'why': why, 'src': src_of(L)})
    elif kind == 'use':
        _, ans, others, kw, why = spec
        ind = (BRIEF.get(i) or ['', ''])[1]
        if ind and kw not in ind.replace(' ', '') and kw not in ind:
            errors.append(f"{i}: keyword '{kw}' not in indication: {ind[:80]}")
        o, a = place(i, ans, others)
        nm = name_of(i)
        last = nm.split('(')[0]
        ch = ord(last[-1]) - 0xAC00 if last else -1
        josa = '은' if 0 <= ch < 11172 and ch % 28 else '는'
        q = f'{nm}{josa} 주로 어떤 병에 쓰는 약일까요?'
        quizzes.append({'id': i, 'ing': ing, 'q': q, 'o': o, 'a': a, 'why': why, 'src': '식약처 의약품 허가정보 · 효능효과'})
    elif kind == 'tip':
        _, q, opts, a, why, _words = spec
        quizzes.append({'id': i, 'ing': ing, 'q': q, 'o': opts, 'a': a, 'why': why, 'src': src_of(L).replace('첨부문서', '첨부문서 사용상의 주의사항')})
    else:
        errors.append(f'{i}: unknown quiz kind {kind}')

if errors:
    print('\n'.join(errors))
    sys.exit(1)

# The app only takes a file whose version differs from its saved copy: the content hash lets a second
# change on the same day through.
digest = hashlib.md5(json.dumps([stories, quizzes], ensure_ascii=False).encode()).hexdigest()[:6]
out = {'version': f'{datetime.date.today().isoformat()}-{digest}', 'stories': stories, 'quizzes': quizzes}
path = os.path.join(DATA, 'daily.json')
with open(path, 'w', encoding='utf-8') as f:
    json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
print(f'{path}: {len(stories)} stories, {len(quizzes)} quizzes')
