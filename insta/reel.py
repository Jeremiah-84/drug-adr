"""Make a Reels video (1080x1920 MP4) from a card-news set.

    python3 insta/reel.py docs/insta/<id> [--title "..."] [--font path.otf]

Writes docs/insta/<id>/reel.mp4: the 7 cards (1080x1350) on a 「진료 노트」
lined-paper background, about 4 s each with a short crossfade. The video has a
silent audio track; music is attached at publish time by insta/post.py through
the Instagram Audio API (audio_configuration), so no music file is stored here.
"""
import argparse, glob, json, os, subprocess, tempfile
from PIL import Image, ImageDraw, ImageFont

W, H = 1080, 1920
CARD_Y = 330            # card 1080x1350 sits at 330..1680
CREAM = (251, 246, 233)
LINE = (205, 218, 232)
RED = (222, 120, 120)
NAVY = (31, 53, 87)
HOLE = (232, 224, 205)
YELLOW = (255, 233, 120)
FIRST_S, EACH_S, FADE_S = 3.0, 4.2, 0.4


def background(title, font_path):
    im = Image.new('RGB', (W, H), CREAM)
    d = ImageDraw.Draw(im)
    for y in range(60, H, 54):
        d.line([(0, y), (W, y)], fill=LINE, width=2)
    d.line([(113, 0), (113, H)], fill=RED, width=3)
    for y in (150, 960, 1770):
        d.ellipse([36, y - 18, 72, y + 18], fill=HOLE, outline=(210, 200, 180), width=2)
    try:
        big = ImageFont.truetype(font_path, 58)
        small = ImageFont.truetype(font_path, 38)
    except OSError:
        big = small = ImageFont.load_default()
    # title, wrapped to two lines, with a highlighter stroke under the last line
    words, lines, cur = title.split(), [], ''
    for w in words:
        t = (cur + ' ' + w).strip()
        if d.textlength(t, font=big) > 860 and cur:
            lines.append(cur); cur = w
        else:
            cur = t
    lines.append(cur)
    lines = lines[:2]
    y = 300 - 74 * len(lines) - 10
    for i, ln in enumerate(lines):
        tw = d.textlength(ln, font=big)
        x = 150 + (880 - tw) / 2
        if i == len(lines) - 1:
            d.rectangle([x - 8, y + 40, x + tw + 8, y + 66], fill=YELLOW)
        d.text((x, y), ln, font=big, fill=NAVY)
        y += 74
    foot = '신경노트 · 저장해 두고 천천히 보세요'
    tw = d.textlength(foot, font=small)
    d.text((150 + (880 - tw) / 2, 1740), foot, font=small, fill=NAVY)
    return im


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('set_dir')
    ap.add_argument('--title')
    ap.add_argument('--font', default=os.path.expanduser('~/.fonts/Pretendard-Bold.otf'))
    a = ap.parse_args()
    sid = os.path.basename(os.path.normpath(a.set_dir))
    title = a.title
    if not title:
        sched = os.path.join(os.path.dirname(os.path.normpath(a.set_dir)), 'schedule.json')
        for e in json.load(open(sched)):
            if e['id'] == sid:
                title = e.get('title', '')
    cards = sorted(glob.glob(os.path.join(a.set_dir, '[0-9][0-9].jpg')))
    if not cards:
        raise SystemExit('no NN.jpg cards in ' + a.set_dir)
    bg = background(title or '', a.font)
    tmp = tempfile.mkdtemp()
    frames = []
    for i, c in enumerate(cards):
        im = bg.copy()
        card = Image.open(c).convert('RGB').resize((1080, 1350))
        im.paste(card, (0, CARD_Y))
        p = os.path.join(tmp, f'{i:02d}.png')
        im.save(p)
        frames.append(p)
    durs = [FIRST_S] + [EACH_S] * (len(frames) - 1)
    cmd = ['ffmpeg', '-y', '-loglevel', 'error']
    for p, d in zip(frames, durs):
        cmd += ['-loop', '1', '-t', f'{d + FADE_S}', '-i', p]
    cmd += ['-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100']
    # chain xfades: each next clip starts FADE_S before the previous ends
    flt, prev, off = [], '0:v', 0.0
    for i in range(1, len(frames)):
        off += durs[i - 1]
        out = f'v{i}'
        flt.append(f'[{prev}][{i}:v]xfade=transition=fade:duration={FADE_S}:offset={off:.2f}[{out}]')
        prev = out
    total = sum(durs) + FADE_S
    flt.append(f'[{prev}]format=yuv420p,fps=30[vout]')
    out = os.path.join(a.set_dir, 'reel.mp4')
    cmd += ['-filter_complex', ';'.join(flt), '-map', '[vout]', '-map', f'{len(frames)}:a',
            '-t', f'{total:.2f}', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20',
            '-profile:v', 'high', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', out]
    subprocess.run(cmd, check=True)
    print(out, f'{total:.1f}s', f'{os.path.getsize(out) / 1e6:.1f} MB')


if __name__ == '__main__':
    main()
