"""Auto-post Instagram card-news carousels from docs/insta/schedule.json.

Runs in GitHub Actions (.github/workflows/insta-post.yml). Uses the official
Instagram API with Instagram Login (no password). Needs secret IG_TOKEN
(long-lived Instagram user access token with instagram_business_content_publish).
Images are served from GitHub Pages (docs/insta/<id>/NN.jpg).

Reels with music: an entry with "reel" (true or {"music": "search words",
"audio_id": "..."}) also gets a Reel from docs/insta/<id>/reel.mp4 (made by
insta/reel.py). Music is chosen with the Instagram Audio API (GET /ig_audio,
only audio Meta licenses for third-party use) and attached through
audio_configuration. Needs the Facebook Login token (EAA...). The Reel is logged
as "<id>#reel" in posted.json, so it retries on its own if it fails.
AUDIO_TEST=true only prints audio search results.

Posts every entry with auto=true whose time has passed within WINDOW_H hours
and that is not yet in docs/insta/posted.json. Writes posted.json and status.json.
"""
import json, os, sys, time, urllib.parse, urllib.request
from datetime import datetime, timedelta, timezone

VER = os.environ.get('IG_API_VERSION', 'v23.0')
PAGES = os.environ.get('PAGES_BASE', 'https://jeremiah-84.github.io/drug-adr/insta')
TOKEN = os.environ.get('IG_TOKEN', '').strip()
# IG... = Instagram Login token (60 days, refreshed here).
# EAA... = Facebook Login for Business / system user token (no expiry) -> graph.facebook.com.
FB = TOKEN.startswith('EAA')
API = ('https://graph.facebook.com/' if FB else 'https://graph.instagram.com/') + VER
IG_USER_ID = os.environ.get('IG_USER_ID', '').strip() or '17841423381256141'  # @neuro.md.kr
AUDIO_VER = os.environ.get('IG_AUDIO_API_VERSION', 'v25.0')
MUSIC_DEFAULT = os.environ.get('MUSIC_QUERY', 'calm piano')
AUDIO_TEST = os.environ.get('AUDIO_TEST', '') == 'true'
ONLY = os.environ.get('ONLY_ID', '').strip()
DELETE_DUPES = os.environ.get('DELETE_DUPES', '').strip()
DRY = os.environ.get('DRY_RUN', '') == 'true'
WINDOW_H = float(os.environ.get('WINDOW_H', '6'))
D = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'docs', 'insta')


def call(method, path, api=None, **params):
    params['access_token'] = TOKEN
    data = urllib.parse.urlencode(params).encode()
    url = f'{api or API}/{path}' if not path.startswith('http') else path
    if method == 'GET':
        req = urllib.request.Request(url + '?' + data.decode())
    elif method == 'DELETE':
        req = urllib.request.Request(url + '?' + data.decode(), method='DELETE')
    else:
        req = urllib.request.Request(url, data=data, method='POST')
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        body = e.read().decode(errors='replace')
        raise RuntimeError(f'{method} {path} -> {e.code}: {body[:400]}')


def wait_ready(cid, tries=10):
    for _ in range(tries):
        s = call('GET', cid, fields='status_code').get('status_code')
        if s == 'FINISHED':
            return
        if s in ('ERROR', 'EXPIRED'):
            raise RuntimeError(f'container {cid} {s}')
        time.sleep(20)
    raise RuntimeError(f'container {cid} not ready')


def publish(uid, e):
    kids = []
    for img in e['images']:
        url = f"{PAGES}/{urllib.parse.quote(e['id'])}/{urllib.parse.quote(img)}"
        kids.append(call('POST', f'{uid}/media', image_url=url, is_carousel_item='true')['id'])
    for k in kids:
        wait_ready(k)
    car = call('POST', f'{uid}/media', media_type='CAROUSEL', children=','.join(kids), caption=e['caption'])['id']
    wait_ready(car)
    return call('POST', f'{uid}/media_publish', creation_id=car)['id']


AUDIO_API = API.rsplit('/', 1)[0] + '/' + AUDIO_VER


def _norm(text):
    return ''.join((text or '').split())[:80]


def recent_media(uid):
    """The account's latest posts, to stop double posts.

    Instagram sometimes answers media_publish with an error (e.g. code 4 /
    subcode 2207051 "Application request limit reached") although the post went
    up. posted.json then misses it and the next run posts it again. So before
    and after each publish we look at what is really on the account."""
    try:
        r = call('GET', f'{uid}/media', fields='id,caption,timestamp,media_type,media_product_type', limit=30)
        return r.get('data') or []
    except Exception as ex:
        print('could not read recent media:', ex)
        return None


def find_live(recent, e, kind):
    """(media id, time) of a post on the account that is this entry, or None."""
    found = find_all(recent, e, kind)
    return found[0] if found else None


def find_all(recent, e, kind):
    """Every post on the account that is this entry, oldest first."""
    out = []
    if not recent:
        return out
    cap = _norm(e.get('reel_caption', e['caption']) if kind == 'reel' else e['caption'])
    at = datetime.fromisoformat(e.get('reel_at', e['at']) if kind == 'reel' else e['at'])
    for m in recent:
        reel = m.get('media_product_type') == 'REELS' or m.get('media_type') == 'VIDEO'
        if reel != (kind == 'reel') or _norm(m.get('caption')) != cap:
            continue
        ts = m.get('timestamp', '').replace('+0000', '+00:00')
        try:
            if datetime.fromisoformat(ts) < at - timedelta(hours=12):
                continue
        except ValueError:
            pass
        out.append((m['id'], ts))
    return sorted(out, key=lambda f: f[1])


def find_audio(uid, query, used=()):
    """Licensed music for third-party Reels. Returns (audio_id, label) or (None, why).

    Rotates: takes the first result not in `used` (audio ids of earlier reels,
    newest first); if every result was used, the one used longest ago."""
    params = dict(audio_type='music', user_id=uid)
    if query:
        params['search_query'] = query
    r = call('GET', 'ig_audio', api=AUDIO_API, **params)
    found = []
    for a in r.get('audio') or r.get('data') or []:  # Meta answers {"audio": [...]}
        aid = a.get('audio_id') or a.get('id')
        if aid:
            name = a.get('title') or a.get('name') or a.get('display_name') or ''
            artist = a.get('artist') or a.get('artist_name') or a.get('display_artist') or ''
            found.append((str(aid), f'{name} - {artist}'.strip(' -')))
    if not found:
        return None, 'no audio found for ' + repr(query)
    used = list(used)
    fresh = [f for f in found if f[0] not in used]
    if fresh:
        return fresh[0]
    return max(found, key=lambda f: used.index(f[0]))


def publish_reel(uid, e, used=()):
    cfg = e['reel'] if isinstance(e['reel'], dict) else {}
    aid, label = cfg.get('audio_id'), cfg.get('audio_id')
    if not aid:
        aid, label = find_audio(uid, cfg.get('music', MUSIC_DEFAULT), used)
        if not aid:
            aid, label = find_audio(uid, '', used)  # trending licensed music
        if not aid:
            raise RuntimeError(label)
    print('music:', label, aid)
    url = f"{PAGES}/{urllib.parse.quote(e['id'])}/reel.mp4"
    params = dict(media_type='REELS', video_url=url, caption=e.get('reel_caption', e['caption']),
                  share_to_feed='true',
                  audio_configuration=json.dumps({'audio_id': aid, 'audio_volume': int(cfg.get('volume', 60)),
                                                  'video_volume': 1}))
    if cfg.get('thumb_offset') is not None:
        params['thumb_offset'] = str(cfg['thumb_offset'])
    rid = call('POST', f'{uid}/media', api=AUDIO_API, **params)['id']
    wait_ready(rid, tries=30)
    return call('POST', f'{uid}/media_publish', api=AUDIO_API, creation_id=rid)['id'], label, aid


def main():
    if not TOKEN:
        sys.exit('IG_TOKEN secret is missing')
    sched = json.load(open(os.path.join(D, 'schedule.json')))
    pp = os.path.join(D, 'posted.json')
    posted = json.load(open(pp)) if os.path.exists(pp) else {}
    now = datetime.now(timezone.utc)
    if FB:
        me = call('GET', IG_USER_ID, fields='id,username')
        uid = me['id']
    else:
        me = call('GET', 'me', fields='user_id,username')
        uid = me.get('user_id') or me['id']
    print('account', me.get('username'))
    if AUDIO_TEST:
        for typ, q in (('music', MUSIC_DEFAULT), ('music', '')):
            r = call('GET', 'ig_audio', api=AUDIO_API, audio_type=typ, user_id=uid,
                     **({'search_query': q} if q else {}))
            items = r.get('audio') or r.get('data') or []
            print(f'ig_audio {typ} {q or "(trending)"!r}: {len(items)} found')
            for a in items[:8]:
                print('  ', a.get('audio_id'), '|', a.get('title'), '|', a.get('display_artist'),
                      '|', round(a.get('duration_in_ms', 0) / 1000), 's')
        return
    if DELETE_DUPES:
        # Keep the first copy of this set on the account, delete the later ones.
        e = next(x for x in sched if x['id'] == DELETE_DUPES)
        for kind, key in (('carousel', e['id']), ('reel', e['id'] + '#reel')):
            found = find_all(recent_media(uid), e, kind)
            print(kind, 'copies on the account:', found)
            if not found:
                continue
            for mid, ts in found[1:]:
                if DRY:
                    print('dry run, would delete', mid, ts); continue
                try:
                    print('deleted', mid, ts, call('DELETE', mid))
                except Exception as ex:
                    print('DELETE FAILED', mid, ex)
            posted[key] = {**posted.get(key, {}), 'media_id': found[0][0], 'at': found[0][1]}
        json.dump(posted, open(pp, 'w'), ensure_ascii=False, indent=1)
        return
    due = []  # (key, entry, kind)
    for e in sched:
        # Music on every post: a set with reel.mp4 but no "reel" entry still gets
        # its music Reel an hour after the cards.
        if (e.get('auto') and not e.get('reel') and e['at'] >= '2026-12-17'
                and os.path.exists(os.path.join(D, e['id'], 'reel.mp4'))):
            e['reel'] = {'music': MUSIC_DEFAULT}
            e.setdefault('reel_at', (datetime.fromisoformat(e['at']) + timedelta(hours=1)).isoformat())
        if e.get('auto') and e['at'] >= '2026-12-17' and not e.get('reel'):
            print('WARNING: no reel (no music) for', e['id'], '- run insta/reel.py docs/insta/' + e['id'])
        jobs = [(e['id'], 'carousel')] + ([(e['id'] + '#reel', 'reel')] if e.get('reel') else [])
        for key, kind in jobs:
            if key in posted:
                continue
            if ONLY:
                if ONLY in (e['id'], key):
                    due.append((key, e, kind))
                continue
            at = datetime.fromisoformat(e.get('reel_at', e['at']) if kind == 'reel' else e['at'])
            if e.get('auto') and at <= now < at + timedelta(hours=WINDOW_H):
                due.append((key, e, kind))
    print('due:', [k for k, _, _ in due] or 'none')
    failed = False
    recent = recent_media(uid) if due else []
    if due and recent is None and not ONLY:
        # Without the account's post list we cannot tell whether an earlier run's
        # "failed" publish went up anyway, so do not risk a double post.
        print('skipping this run: recent media unavailable')
        due, failed = [], True
    for key, e, kind in due:
        live = find_live(recent, e, kind)
        if live:
            posted[key] = {'media_id': live[0], 'at': live[1], 'found_on_account': True}
            print('already on the account, not posting again:', key, live[0])
            continue
        if DRY:
            print('dry run, would post', key); continue
        try:
            rec = {}
            if kind == 'reel':
                used = [v['audio_id'] for v in sorted(posted.values(), key=lambda v: v.get('at', ''),
                                                      reverse=True) if v.get('audio_id')]
                mid, rec['music'], rec['audio_id'] = publish_reel(uid, e, used)
            else:
                mid = publish(uid, e)
            posted[key] = {'media_id': mid, 'at': datetime.now(timezone.utc).isoformat(timespec='seconds'), **rec}
            print('posted', key, mid)
        except Exception as ex:
            print('FAILED', key, ex)
            time.sleep(30)  # the post can show up a little after the error
            live = find_live(recent_media(uid), e, kind)
            if live:
                posted[key] = {'media_id': live[0], 'at': live[1], 'found_on_account': True,
                               'publish_error': str(ex)[:200]}
                print('...but it is on the account, logged as posted:', key, live[0])
            else:
                failed = True
            if 'request limit' in str(ex) or '"code":4,' in str(ex):
                print('Instagram limit hit: no more posts this run')
                break
    json.dump(posted, open(pp, 'w'), ensure_ascii=False, indent=1)
    # Keep the token alive: refresh (allowed once it is 24h old) and record expiry.
    st = {'checked': now.isoformat(timespec='seconds'), 'account': me.get('username')}
    if FB:
        st['token_expires'] = 'never (system user token)'
    else:
      try:
        r = call('GET', 'https://graph.instagram.com/refresh_access_token', grant_type='ig_refresh_token')
        st['token_expires'] = (now + timedelta(seconds=int(r.get('expires_in', 0)))).date().isoformat()
        st['token_same'] = r.get('access_token') == TOKEN
      except Exception as ex:
        st['refresh_error'] = str(ex)[:200]
    json.dump(st, open(os.path.join(D, 'status.json'), 'w'), ensure_ascii=False, indent=1)
    if failed:
        sys.exit(1)


if __name__ == '__main__':
    main()
