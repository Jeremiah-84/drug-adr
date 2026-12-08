"""Auto-post Instagram card-news carousels from docs/insta/schedule.json.

Runs in GitHub Actions (.github/workflows/insta-post.yml). Uses the official
Instagram API with Instagram Login (no password). Needs secret IG_TOKEN
(long-lived Instagram user access token with instagram_business_content_publish).
Images are served from GitHub Pages (docs/insta/<id>/NN.jpg).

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
ONLY = os.environ.get('ONLY_ID', '').strip()
DRY = os.environ.get('DRY_RUN', '') == 'true'
WINDOW_H = float(os.environ.get('WINDOW_H', '6'))
D = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'docs', 'insta')


def call(method, path, **params):
    params['access_token'] = TOKEN
    data = urllib.parse.urlencode(params).encode()
    url = f'{API}/{path}' if not path.startswith('http') else path
    if method == 'GET':
        req = urllib.request.Request(url + '?' + data.decode())
    else:
        req = urllib.request.Request(url, data=data, method='POST')
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        body = e.read().decode(errors='replace')
        raise RuntimeError(f'{method} {path} -> {e.code}: {body[:400]}')


def wait_ready(cid):
    for _ in range(10):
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
    due = []
    for e in sched:
        if e['id'] in posted:
            continue
        if ONLY:
            if e['id'] == ONLY:
                due.append(e)
            continue
        at = datetime.fromisoformat(e['at'])
        if e.get('auto') and at <= now < at + timedelta(hours=WINDOW_H):
            due.append(e)
    print('due:', [e['id'] for e in due] or 'none')
    failed = False
    for e in due:
        if DRY:
            print('dry run, would post', e['id']); continue
        try:
            mid = publish(uid, e)
            posted[e['id']] = {'media_id': mid, 'at': datetime.now(timezone.utc).isoformat(timespec='seconds')}
            print('posted', e['id'], mid)
        except Exception as ex:
            failed = True
            print('FAILED', e['id'], ex)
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
