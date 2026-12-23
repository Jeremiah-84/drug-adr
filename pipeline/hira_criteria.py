"""심평원 「보험인정기준」(고시·심사지침·행정해석) 원문을 받아 검사 급여기준 검색 자료(docs/data/criteria.json)를 만듭니다.
AI 없이 원문을 그대로 담고, 항목마다 관련 고시 번호·게시일·심평원 원문 주소 열쇠를 함께 저장합니다.

사용법: python3 pipeline/hira_criteria.py --out docs/data --cache .cache
  --cache 아래 hira/ 에 목록과 항목별 원문을 저장해 두고, 다음 실행 때는 새로 올라온 항목과 최근 항목(나중에 고쳐지기도 함)만 받습니다.
  --offline 이면 인터넷 없이 캐시에 있는 것만으로 만듭니다.
요약 카드(사람이 정리한 것)는 pipeline/criteria_cards.json 에서 읽어 함께 넣습니다.
"""
import argparse, concurrent.futures as cf, datetime, html, json, os, re, time, urllib.parse, urllib.request

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36"
BASE = "https://www.hira.or.kr/rc/insu/insuadtcrtr/"
# 심평원 화면의 탭 번호 → 이 자료의 분류 글자 (g 고시, s 심사지침, h 행정해석)
TABS = {"01": "g", "09": "s", "02": "h"}
SKIP_CAT = ("치료재료", "요양병원")   # 검사·약 처방과 상관없는 분류 (약제는 2026-12-10부터 포함: 먹는 약·주사제·외용제 모두)


def _open(req, tries=5):
    for t in range(tries):
        try:
            return urllib.request.urlopen(req, timeout=60).read().decode("utf-8", "replace")
        except Exception as e:
            if t == tries - 1: raise
            time.sleep(2 + 3 * t)


def fetch_list(tab, page, unit=30):
    data = {"tabGbn": tab, "decIteTpCd": tab, "searchYn": "Y", "seqListYn": "N", "pageIndex": page, "pageUnit": unit,
            "recordCountPerPage": unit, "searchCondition5": "TXT13NOT", "searchKeyword5": "자보"}
    req = urllib.request.Request(BASE + "InsuAdtCrtrList.do?pgmid=HIRAA030069000410", data=urllib.parse.urlencode(data).encode(),
                                 headers={"User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded"})
    s = _open(req)
    rows = []
    for tr in re.findall(r"<tr>(.*?)</tr>", s, re.S):
        m = re.search(r"viewInsuAdtCrtr\(\d+, '(\d+)', '(\d+)', '(\d+)'", tr)
        if not m: continue
        tds = [html.unescape(re.sub(r"<[^>]+>|\s+", " ", x)).strip() for x in re.findall(r"<td[^>]*>(.*?)</td>", tr, re.S)]
        rows.append({"k": "_".join(m.groups()), "c": tds})
    m = re.search(r"\[(\d+)/(\d+)페이지\]", s)
    return rows, (int(m.group(2)) if m else page)


def crawl_list(tab, cache):
    rows, page, last = [], 1, 1
    while page <= last:
        r, last = fetch_list(tab, page)
        if not r: break
        rows += r; page += 1
    if len(rows) < 50: raise RuntimeError(f"탭 {tab}: 목록이 너무 적음 ({len(rows)}) — 사이트 구조가 바뀌었을 수 있음")
    json.dump(rows, open(os.path.join(cache, f"list{tab}.json"), "w"), ensure_ascii=False)
    return rows


# 심평원이 이미 올린 글을 나중에 고치기도 함 (예: 비타민 D 고시, 「현행과 같음」으로 올렸다가 전체 내용으로 바꿈)
# → 최근에 올라온 글과 내용이 생략된 글은 매번 다시 받음
REFRESH_DAYS, ELIDED_DAYS = 120, 730
ELIDED = re.compile(r"현행과\s?(?:같음|동일)|종전과\s?같음")


def needs_refresh(old, today=None):
    try: age = ((today or datetime.date.today()) - datetime.date.fromisoformat(old["d"])).days
    except Exception: return False
    return age <= REFRESH_DAYS or (age <= ELIDED_DAYS and bool(ELIDED.search(old["x"])))


def fetch_detail(key, ddir, force=False):
    fn = os.path.join(ddir, key + ".html")
    if os.path.exists(fn) and not force: return True
    a = key.split("_")
    s = _open(urllib.request.Request(BASE + f"InsuAdtCrtrPopup.do?mtgHmeDd={a[0]}&sno={a[1]}&mtgMtrRegSno={a[2]}", headers={"User-Agent": UA}))
    if "상세내용" not in s: return False
    open(fn, "w", encoding="utf-8").write(s)
    return True


HTML_TAGS = ("html|head|body|title|meta|link|div|span|p|br|hr|a|i|b|u|s|em|strong|small|big|sub|sup|font|center|pre|img|ul|ol|li|dl|dt|dd|"
             "table|caption|colgroup|col|thead|tbody|tfoot|tr|td|th|h[1-6]|button|input|form|label|select|option|textarea|iframe|script|style")


def to_text(x):
    x = re.sub(r"<script.*?</script>|<style.*?</style>", "", x, flags=re.S)
    x = re.sub(r"<br\s*/?>|</p>|</div>|</tr>|</li>|</h\d>", "\n", x, flags=re.I)
    x = re.sub(r"</t[dh]>", " ", x, flags=re.I)
    # 본문 글자로 쓴 "<"는 태그가 아니므로 남김 (예: "BMI < 18.5", "-2.5<T-score≤-2.0", "<F-18 FP-CIT ...>")
    x = re.sub(r"<(?!/?(?:%s)(?=[\s/>])|!)" % HTML_TAGS, "&lt;", x, flags=re.I)
    x = html.unescape(re.sub(r"<[^>]+>", "", x))
    x = re.sub(r"[ \t\xa0　]+", " ", x)
    return re.sub(r"\n\s*\n+", "\n", x).strip()


DROP = re.compile(r"\.(hwpx?|pdf|docx?|xlsx?|zip)\s*$|^첨부파일|^자료가 다운되지|^첨부파일명이 한글|^닫기$", re.I)
PREV = re.compile(r"^\s*(?:■|※|☞|\*|-)?\s*\(?(변경\s*전|삭제\s*전|개정\s*전|이전\s*고시|종전)")
RULE = re.compile(r"^\s*[-=─━_~]{8,}\s*$")


def parse_detail(s):
    t = to_text(s)
    m = re.search(r"조회수\s*[\d,]+", t)
    body = t[m.end():] if m else t
    lines = [l.rstrip() for l in body.split("\n")]
    lines = [l for l in lines if not DROP.search(l.strip())]
    while lines and lines[-1].strip() in ("", "닫기"): lines.pop()
    deleted = any(re.match(r"\s*☞?\s*삭제\s*$", l) for l in lines[:3])
    cur = []
    if not deleted:
        for i, l in enumerate(lines):
            if PREV.match(l): break
            # 구분선 뒤가 '변경 전' 내용이거나, 구분선 앞에 이미 개정 사유·시행일 안내가 나온 경우 그 아래는 옛 내용
            if RULE.match(l) and (any(PREV.match(x) for x in lines[i + 1:i + 3]) or any(re.search(r"사유|시행\)|시행일|고시\s*제\s*\d", x) for x in cur[-4:])):
                break
            cur.append(l)
        while cur and (not cur[-1].strip() or RULE.match(cur[-1])): cur.pop()
    text = "\n".join(cur if cur else lines).strip()
    # 음수 기호가 물음표로 깨진 경우: "T-score가 ？2.5 초과 ？2.0 이하" → -2.5, -2.0 (아래 낫표 되돌리기보다 먼저)
    text = "\n".join(re.sub(r"？(?=\d\.\d)", "-", l) if re.search(r"[TZ]-score", l) else l for l in text.split("\n"))
    text = re.sub(r"？([^？\n]{1,80})？", r"「\1」", text)   # 원문의 낫표가 물음표로 깨져 올라온 경우
    return text, deleted


TEST_KW = re.compile(r"검사|촬영|초음파|MRI|자기공명|\bCT\b|전산화단층|PET|양전자|SPECT|단일광자|내시경|측정|스캔|영상|조영|유전자|Gene|DNA|RNA|PCR|핵산|생검|판독|뇌파|EEG|근전도|EMG|신경전도|유발전위|수면다원|항체|항원|배양|분석|선별|진단|모니터|감시|[Tt]est|[Aa]ssay|표지자|정량|정성|면역|병리|청력|시력|안압|시야|골밀도|심전도|홀터|도플러|혈관조영|X-?선|방사선|핵의학|신티|감수성|유세포|체성분|폐활량|폐기능|운동부하|척도|평가|발한|기립경사|자율신경|인지기능")
CODE = re.compile(r"(?:^|[\s「\[(‘'])[나누다너]\s?-?\d{3}")


def is_test(title, body):
    if TEST_KW.search(title) or CODE.search(" " + title): return True
    return bool(CODE.search(" " + body[:200]))


# 2013-09-01 에 약제 세부사항 전체를 한꺼번에 다시 올린 고시. 근거 칸에 다른 약제 고시와 달리 「(약제)」가 붙어 있지 않음
DRUG_NOTICES = re.compile(r"제\s*2013-127호")


def is_drug(basis):
    cat = re.sub(r".*\((.*)\)\s*$", r"\1", basis)
    return "약제" in cat or bool(re.search(r"\(약제\)", basis) or DRUG_NOTICES.search(basis))


def is_moved(text):
    """다른 고시로 옮겨졌거나 삭제됐다는 안내로 시작하는 글 (안내 아래에 옛 내용이 남아 있기도 함).
    글 중간·끝의 안내는 여러 질의 중 하나에만 해당할 수 있어 보지 않음"""
    return bool(re.match(r"\s*☞?\s*동\s*(고시|기준)[은는]?.{0,40}(변경|이관|통합|삭제)", text)
                or re.match(r"\s*☞[^\n]{0,120}(삭제|변경|종료)되었", text)
                or re.match(r"\s*[※■☞*]*\s*동\s*(고시|기준|지침)[은는]?[^\n]{0,90}(삭제|변경|통합|이관|종료)\s?되", text))


def ntitle(t):
    t = re.sub(r"^\s*[「『\"']|[」』\"']\s*$", "", t)
    t = re.sub(r"^\s*[가-힣]\s?-?\d{2,4}(-\d+)?[가-하]?(\(\d+\))?\s*\.?\s+", "", t)   # 앞의 분류번호(예: 나629 )는 빼고 비교
    t = re.sub(r"[\s·ㆍ,()\[\]「」『』\"'‘’“”\-_/.:]+", "", t)
    return re.sub(r"(의|에대한|에관한)?(급여|인정|산정)?(기준|방법|여부)$", "", t)


def write_shards(items, out):
    """AI 판정 서버(worker/)가 기준 원문을 꺼내 쓰는 작은 조각 파일: data/crit/<게시 연월>.json (key 앞 6자리).
    서버가 큰 criteria.json 전체를 읽지 않아도 되게 함 (Cloudflare 무료 요금제 CPU 시간 제한)"""
    import shutil
    d = os.path.join(out, "crit"); shutil.rmtree(d, ignore_errors=True); os.makedirs(d)
    by = {}
    for it in items: by.setdefault(it["k"][:6], {})[it["k"]] = {f: it[f] for f in ("g", "t", "b", "d", "x") if f in it}
    for ym, m in by.items():
        json.dump(m, open(os.path.join(d, ym + ".json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))


def drug_names(items, out):
    """약 이름(한글 성분명·제품명) → 영문 성분명. 약제 기준 제목은 영문 성분명이라, 메디스캔 프로 약 자료(index.json)로 한글 이름 검색을 이어 줌"""
    try: idx = json.load(open(os.path.join(out, "index.json"), encoding="utf-8"))
    except Exception: return {}
    titles = " | ".join(it["t"].lower() for it in items if it.get("dr"))
    en_of, used = {}, set()
    for d in idx.get("drugs", []):
        en = (d.get("en") or "").lower().strip()
        if len(en) < 4 or not re.search(r"(?<![a-z])" + re.escape(en) + r"(?![a-z])", titles): continue
        en_of[d["id"]] = en; used.add(en)
        for nm in (d.get("ko"), d.get("brand")):
            if nm: en_of.setdefault("ko:" + nm, en)
    names = {}
    for k, v in en_of.items():
        if k.startswith("ko:"): names[k[3:]] = v
    for d in idx.get("drugs", []):
        if d["id"] in en_of and d.get("ko"): names[d["ko"]] = en_of[d["id"]]
    for prod, ids in idx.get("products", {}).items():
        ens = sorted({en_of[i] for i in ids if i in en_of})
        if ens and len(prod) >= 2: names[prod] = " ".join(ens)
    print(f"약 이름 연결: 성분 {len(used)}개, 이름 {len(names)}개")
    return names


def build(cache, out, offline=False, lists_cached=False):
    hdir = os.path.join(cache, "hira"); ddir = os.path.join(hdir, "d"); os.makedirs(ddir, exist_ok=True)
    items = []
    for tab, g in TABS.items():
        lp = os.path.join(hdir, f"list{tab}.json")
        if offline or (lists_cached and os.path.exists(lp)):
            if not os.path.exists(lp): print("목록 없음(건너뜀):", tab); continue
            rows = json.load(open(lp))
        else:
            try: rows = crawl_list(tab, hdir)
            except Exception as e:
                print("목록 받기 실패:", tab, e)
                if not os.path.exists(lp): continue
                rows = json.load(open(lp))
        for r in rows:
            c = r["c"]; basis = c[1] if len(c) > 1 else ""
            cat = re.sub(r".*\((.*)\)\s*$", r"\1", basis)
            if any(x in cat for x in SKIP_CAT): continue
            title = c[2] if len(c) > 2 else ""
            if re.search(r"처방별적응증", title): continue   # 한약 처방
            if g == "h" and re.search(r"\(치료재료\)", basis): continue
            it = {"k": r["k"], "g": g, "t": title, "b": basis, "d": c[4] if len(c) > 4 else ""}
            if is_drug(basis): it["dr"] = 1
            items.append(it)
    # 지난번 결과에 이미 있는 항목은 다시 받지 않음 (개정되면 보통 새 항목으로 올라옴). 단 needs_refresh 는 다시 받음
    prev = {}
    try: prev = {x["k"]: x for x in json.load(open(os.path.join(out, "criteria.json"), encoding="utf-8"))["items"]}
    except Exception: pass
    todo = [it for it in items if it["k"] not in prev and not os.path.exists(os.path.join(ddir, it["k"] + ".html"))]
    again = {it["k"] for it in items if it["k"] in prev and needs_refresh(prev[it["k"]])}
    print(f"기준 {len(items)}건, 새로 받을 원문 {len(todo)}건, 다시 확인할 원문 {len(again)}건", flush=True)
    todo += [it for it in items if it["k"] in again]
    if todo and not offline:
        with cf.ThreadPoolExecutor(4) as ex:
            futs = {ex.submit(fetch_detail, it["k"], ddir, it["k"] in again): it for it in todo}
            for i, f in enumerate(cf.as_completed(futs)):
                try: f.result()
                except Exception as e: print("원문 실패:", futs[f]["k"], e)
                if i % 200 == 0: print(" ", i, "/", len(todo), flush=True)
    outitems = []
    for it in items:
        fn = os.path.join(ddir, it["k"] + ".html")
        if os.path.exists(fn): text, deleted = parse_detail(open(fn, encoding="utf-8").read())
        elif it["k"] in prev: text, deleted = prev[it["k"]]["x"], bool(prev[it["k"]].get("del"))
        else: continue
        if not text and it["k"] in prev: text, deleted = prev[it["k"]]["x"], bool(prev[it["k"]].get("del"))   # 다시 받은 글이 비었으면 지난번 것을 씀
        if not text: continue
        if it["k"] in prev and prev[it["k"]]["x"] != text: print("원문이 바뀜:", it["k"], it["t"])
        it["x"] = text
        if deleted: it["del"] = 1
        if is_moved(text): it["old"] = 1
        if is_test(it["t"], text): it["test"] = 1
        outitems.append(it)
    # 같은 제목이 여러 번 올라온 경우(개정될 때마다 새로 게시됨) 가장 최근 것만 현재 기준으로 봄
    latest = {}
    for it in outitems:
        n = (it["g"], ntitle(it["t"]))
        if n not in latest or it["d"] > latest[n]["d"]: latest[n] = it
    for it in outitems:
        if it.get("old"): continue
        if latest[(it["g"], ntitle(it["t"]))] is not it: it["old"] = 1
    outitems.sort(key=lambda x: x["d"], reverse=True)
    cards = []
    cp = os.path.join(os.path.dirname(os.path.abspath(__file__)), "criteria_cards.json")
    if os.path.exists(cp): cards = json.load(open(cp, encoding="utf-8"))
    v = datetime.date.today().isoformat()
    os.makedirs(out, exist_ok=True)
    data = {"v": v, "src": "건강보험심사평가원 보험인정기준", "items": outitems, "cards": cards, "dn": drug_names(outitems, out)}
    json.dump(data, open(os.path.join(out, "criteria.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    json.dump({"v": v, "n": len(outitems)}, open(os.path.join(out, "criteria-version.json"), "w"))
    write_shards(outitems, out)
    n_test = sum(1 for x in outitems if x.get("test")); n_cur = sum(1 for x in outitems if not x.get("old") and not x.get("del"))
    print(f"만듦: 기준 {len(outitems)}건 (검사 관련 {n_test}, 현재 판 {n_cur}), 요약 카드 {len(cards)}개")
    if len(outitems) < 500: raise SystemExit("기준이 너무 적음 — 확인 필요")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="docs/data"); ap.add_argument("--cache", default=".cache"); ap.add_argument("--offline", action="store_true")
    ap.add_argument("--lists-cached", action="store_true", help="목록은 캐시에 있는 것을 쓰고 원문만 새로 받음")
    a = ap.parse_args()
    build(a.cache, a.out, a.offline, a.lists_cached)
