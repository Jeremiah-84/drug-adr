"""Render style-A ("진료 노트") Instagram card-news carousels.

Usage:  python insta/cards/gen.py insta/cards/sets_1217.py [only_id]
Writes docs/insta/<id>/01..07.jpg and prints schedule entries (merged into
docs/insta/schedule.json by --merge).

Text markup inside strings:  **bold navy**  ==yellow highlight==  ~~strike~~
Needs: Pretendard installed in ~/.fonts, Node + Playwright (render.js). Nanum Pen
comes from fonts.googleapis.com.
"""
import html, importlib.util, json, os, re, sys
import subprocess, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'docs', 'insta')
FOOT = '신경과 전문의의 건강노트 · 신경노트'


def rich(s):
    s = html.escape(s)
    s = re.sub(r'\*\*(.+?)\*\*', r'<b>\1</b>', s, flags=re.S)
    s = re.sub(r'==(.+?)==', r'<mark>\1</mark>', s, flags=re.S)
    s = re.sub(r'~~(.+?)~~', r'<s>\1</s>', s)
    return s.replace('\n', '<br>')


CSS = """
*{margin:0;padding:0;box-sizing:border-box}
body{width:1080px;height:1350px;overflow:hidden;font-family:'Pretendard',sans-serif;color:#2b2f36;
 background:#faf7f0;
 background-image:repeating-linear-gradient(to bottom,transparent 0,transparent 63px,#d9e1ee 63px,#d9e1ee 65px);
 background-position:0 0;position:relative}
.margin{position:absolute;left:112px;top:0;bottom:0;width:3px;background:#e3a3a3}
.hole{position:absolute;left:36px;width:36px;height:36px;border-radius:50%;background:#e9e4d8;
 box-shadow:inset 2px 2px 4px rgba(0,0,0,.12)}
.wrap{position:absolute;left:150px;right:60px;top:70px;bottom:70px}
.tag{display:inline-block;border:2.5px solid #1f3557;border-radius:30px;padding:6px 20px;font-size:26px;
 font-weight:700;color:#1f3557;background:#faf7f0}
.pg{position:absolute;right:0;top:-6px;font-family:'Nanum Pen Script';font-size:34px;color:#6b7280}
.foot{position:absolute;left:150px;bottom:30px;font-size:22px;color:#8a8f98}
h1{font-size:64px;font-weight:800;color:#1f3557;letter-spacing:-2px;line-height:1.25;margin-top:34px}
h1.cover{font-size:96px;line-height:1.17;margin-top:150px;letter-spacing:-3px}
mark{background:linear-gradient(transparent 55%,#ffe58f 55%);color:inherit;padding:0 4px}
b{color:#1f3557;font-weight:800}
s{color:#a14848;text-decoration-color:#c0504d;text-decoration-thickness:3px}
.sub{font-size:44px;font-weight:600;color:#3d4450;margin-top:50px;line-height:1.4}
.sticky{position:absolute;padding:44px 40px 38px;font-family:'Nanum Pen Script';font-size:44px;line-height:1.45;
 color:#2b2f36;box-shadow:3px 6px 10px rgba(0,0,0,.12)}
.sticky:before{content:'';position:absolute;top:-14px;left:50%;margin-left:-60px;width:120px;height:36px;
 background:rgba(200,200,200,.6)}
.y{background:#fff3a6}.bl{background:#d9eafc}.pk{background:#fde0e0}.gr{background:#e0f3e3}
.hand{font-family:'Nanum Pen Script';color:#b33a3a;font-size:48px}
.boxes{margin-top:44px}
.box{border:3px solid #1f3557;border-radius:14px;background:#fffdf8;padding:20px 26px;margin-bottom:28px;
 font-size:37px;line-height:1.5;font-weight:500}
.num{margin-top:40px}
.ni{display:flex;margin-bottom:44px}
.circ{flex:none;width:56px;height:56px;border:3px solid #1f3557;border-radius:50%;font-size:28px;font-weight:800;
 color:#1f3557;display:flex;align-items:center;justify-content:center;margin-right:30px;margin-top:2px}
.nh{font-size:46px;font-weight:800;color:#1f3557;line-height:1.3}
.ns{font-size:34px;color:#4a505a;margin-top:8px;line-height:1.4}
.chk{margin-top:44px}
.ci{display:flex;align-items:flex-start;margin-bottom:40px;font-size:38px;line-height:1.45;font-weight:500}
.cb{flex:none;width:40px;height:40px;border:3px solid #c0504d;border-radius:6px;margin-right:26px;margin-top:6px;
 position:relative}
.cb:after{content:'';position:absolute;left:10px;top:-2px;width:12px;height:24px;border:solid #c0504d;
 border-width:0 5px 5px 0;transform:rotate(40deg)}
.note{margin-top:20px;font-size:33px;color:#4a505a;line-height:1.5}
.myth{margin-top:40px}
.mi{border-left:7px solid #c0504d;background:#fffdf8;padding:24px 28px;margin-bottom:34px;
 box-shadow:0 2px 4px rgba(0,0,0,.05)}
.mi .m{font-size:32px;color:#a14848}
.mi .f{font-size:36px;font-weight:500;margin-top:10px;line-height:1.45}
.cta{margin-top:30px;border:3px solid #1f3557;border-radius:18px;background:#fffdf8;padding:30px 30px 26px;
 box-shadow:4px 6px 0 rgba(31,53,87,.08)}
.cta .s{font-size:26px;color:#4a505a}
.cta .t{font-size:46px;font-weight:800;color:#1f3557;margin-top:8px}
.cta .hand{font-size:40px;margin-top:10px}
.disc{position:absolute;left:0;right:0;bottom:30px;font-size:22px;color:#7a808a;line-height:1.5}
"""

FONTS = ('<link rel="preconnect" href="https://fonts.googleapis.com">'
         '<link href="https://fonts.googleapis.com/css2?family=Nanum+Pen+Script&display=block" rel="stylesheet">')


def sticky(s, x, y, w, color='y', rot=-2):
    x = min(x, 850 - w)
    return f'<div class="sticky {color}" style="left:{x}px;top:{y}px;width:{w}px;transform:rotate({rot}deg)">{rich(s)}</div>'


def body(slide, tag, n):
    t = slide['type']
    h = f'<span class="tag">{html.escape(slide.get("tag", tag))}</span><span class="pg">{n}/7</span>'
    if t == 'cover':
        h += f'<h1 class="cover">{rich(slide["title"])}</h1><div class="sub">{rich(slide["sub"])}</div>'
        if slide.get('sticky'):
            h += sticky(slide['sticky'], 250, 760, 600, 'y', -2)
        h += '<div class="hand" style="position:absolute;right:30px;bottom:70px">옆으로 넘겨 보세요 &nbsp;→</div>'
        return h
    if t != 'cta':
        h += f'<h1>{rich(slide["title"])}</h1>'
    if t == 'boxes':
        h += '<div class="boxes">' + ''.join(f'<div class="box">{rich(b)}</div>' for b in slide['items']) + '</div>'
    elif t == 'num':
        h += '<div class="num">' + ''.join(
            f'<div class="ni"><div class="circ">{i + 1}</div><div><div class="nh">{rich(a)}</div>'
            f'<div class="ns">{rich(b)}</div></div></div>' for i, (a, b) in enumerate(slide['items'])) + '</div>'
    elif t == 'check':
        h += '<div class="chk">' + ''.join(
            f'<div class="ci"><div class="cb"></div><div>{rich(c)}</div></div>' for c in slide['items']) + '</div>'
    elif t == 'myth':
        h += '<div class="myth">' + ''.join(
            f'<div class="mi"><div class="m"><s>{html.escape(m)}</s></div><div class="f">{rich(f)}</div></div>'
            for m, f in slide['items']) + '</div>'
    elif t == 'cta':
        h = (f'<span class="tag">더 알아보기</span><span class="pg">{n}/7</span>'
             f'<h1 style="margin-top:110px;font-size:72px">자세한 내용은<br>==블로그에서==</h1>').replace(
            '==블로그에서==', '<mark>블로그에서</mark>')
        h += f'<div class="sub" style="font-size:38px;font-weight:500">{rich(slide["sub"])}</div>'
        h += ('<div class="cta"><div class="s">네이버에서 검색</div><div class="t">신경과 전문의의 건강노트</div>'
              '<div class="hand">프로필 링크에서 바로 가기 ↗</div></div>')
        h += sticky(slide.get('sticky', '도움이 됐다면 저장하고\n가족에게 공유해 주세요'), 300, 830, 560, 'y', -2)
        h += ('<div class="disc">일반적인 건강 정보이며 개인의 진단·치료를 대신하지 않습니다. '
              + html.escape(slide.get('disc', '증상이 있으면 진료를 받으세요.')) + '</div>')
        return h
    if slide.get('note'):
        h += f'<div class="note">{rich(slide["note"])}</div>'
    if slide.get('sticky'):
        st = slide['sticky']
        h += sticky(st['text'], st.get('x', 430), st.get('y', 900), st.get('w', 520), st.get('color', 'y'), st.get('rot', 2))
    return h


def page(slide, tag, n):
    holes = ''.join(f'<div class="hole" style="top:{70 + i * 196}px"></div>' for i in range(7))
    return (f'<!DOCTYPE html><html><head><meta charset="utf-8">{FONTS}<style>{CSS}</style></head><body>'
            f'<div class="margin"></div>{holes}<div class="wrap">{body(slide, tag, n)}</div>'
            f'<div class="foot">{FOOT}</div></body></html>')


from datetime import datetime, timedelta


def load(path):
    spec = importlib.util.spec_from_file_location('sets', path)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m.SETS


def main():
    sets = load(sys.argv[1])
    only = sys.argv[2] if len(sys.argv) > 2 and sys.argv[2] != '--merge' else None
    jobs = []
    tmp = tempfile.mkdtemp(prefix='cards')
    for s in sets:
        if only and s['id'] != only:
            continue
        assert len(s['slides']) == 7, s['id']
        d = os.path.join(OUT, s['id'])
        os.makedirs(d, exist_ok=True)
        for i, sl in enumerate(s['slides'], 1):
            hp = os.path.join(tmp, f"{s['id']}-{i:02d}.html")
            open(hp, 'w').write(page(sl, s['tag'], i))
            jobs.append({'html': hp, 'out': os.path.join(d, f'{i:02d}.jpg'), 'name': f"{s['id']} {i}"})
    jp = os.path.join(tmp, 'jobs.json')
    json.dump(jobs, open(jp, 'w'))
    subprocess.run(['node', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'render.js'), jp], check=True)
    if '--merge' in sys.argv:
        sp = os.path.join(OUT, 'schedule.json')
        sched = json.load(open(sp))
        ids = {e['id'] for e in sched}
        for s in sets:
            if s['id'] in ids:
                continue
            # Every set also gets a music Reel an hour after the cards (insta/reel.py
            # makes reel.mp4; insta/post.py adds licensed music when it publishes).
            subprocess.run([sys.executable, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                                                         'reel.py'), os.path.join(OUT, s['id'])], check=True)
            reel_at = (datetime.fromisoformat(s['at']) + timedelta(hours=1)).isoformat()
            sched.append({'id': s['id'], 'at': s['at'], 'title': s['title'],
                          'images': [f'{i:02d}.jpg' for i in range(1, 8)], 'caption': s['caption'], 'auto': True,
                          'reel': s.get('reel', {'music': 'calm piano'}), 'reel_at': s.get('reel_at', reel_at)})
        json.dump(sched, open(sp, 'w'), ensure_ascii=False, indent=1)
        print('schedule merged:', len(sched))


if __name__ == '__main__':
    main()
