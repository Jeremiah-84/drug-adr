"""식약처 의약품 회수·판매중지 목록을 받아 docs/data/news.json 으로 저장합니다 (램플릿 '안전 소식'이 읽음).
공공데이터포털 「식품의약품안전처_의약품 회수·판매중지 정보」(15059114) 활용신청이 MFDS_KEY에 되어 있어야 합니다.
사용법: MFDS_KEY=인증키 python3 pipeline/news.py [--out docs/data] [--months 12]
"""
import argparse, datetime as dt, json, os, re, sys, time, urllib.parse, urllib.request

# 서비스 번호·기능 이름이 판마다 조금씩 달라서, 되는 것을 차례로 찾음
CANDIDATES = [
    f"https://apis.data.go.kr/1471000/MdcinRtrvlSleStpgeInfoService{s}/{op}"
    for s in ("05", "04")
    for op in ("getMdcinRtrvlSleStpgelList05", "getMdcinRtrvlSleStpgelList04", "getMdcinRtrvlSleStpgelList03",
               "getMdcinRtrvlSleStpgeList05", "getMdcinRtrvlSleStpgeList04", "getMdcinRtrvlSleStpgeList03",
               "getMdcinRtrvlSleStpgelList", "getMdcinRtrvlSleStpgeList")
]

def call(url, key, page, rows=100, tries=4):
    q = urllib.parse.urlencode({"serviceKey": key, "type": "json", "numOfRows": rows, "pageNo": page})
    last = None
    for a in range(tries):
        try:
            with urllib.request.urlopen(url + "?" + q, timeout=90) as r:
                raw = r.read().decode("utf-8", "replace")
            if raw.lstrip().startswith("<"):
                raise RuntimeError(raw[:200])
            return json.loads(raw)
        except urllib.error.HTTPError as e:
            raise RuntimeError(f"HTTP {e.code} {e.read()[:200]!r}")
        except Exception as e:
            last = e; time.sleep(2 * (a + 1))
    raise RuntimeError(str(last))

PRMSN = "https://apis.data.go.kr/1471000/DrugPrdtPrmsnInfoService08/getDrugPrdtPrmsnInq08"
KIND_PATH = os.path.join(os.path.dirname(__file__), "news_kind.json")

def kind_of(seq, key, cache):
    """품목기준코드로 의약품 허가 목록을 찾아 전문/일반의약품인지 봄. 목록에 없으면 의약외품 등("")으로 봄. 실패하면 None(거르지 않음)."""
    if seq in cache: return cache[seq]
    q = urllib.parse.urlencode({"serviceKey": key, "type": "json", "numOfRows": 1, "pageNo": 1, "item_seq": seq})
    for a in range(3):
        try:
            with urllib.request.urlopen(PRMSN + "?" + q, timeout=60) as r:
                d = json.loads(r.read().decode("utf-8", "replace"))
            b = d.get("body") or {}
            its = b.get("items") or []
            if isinstance(its, dict): its = its.get("item") or []
            if isinstance(its, dict): its = [its]
            k = (its[0].get("SPCLTY_PBLC") or "의약품") if its else ""
            cache[seq] = k; return k
        except Exception:
            time.sleep(2 * (a + 1))
    return None

def items_of(d):
    b = d.get("body") or d.get("response", {}).get("body") or {}
    it = b.get("items") or []
    if isinstance(it, dict):
        it = it.get("item") or []
    if isinstance(it, dict):
        it = [it]
    # 이 API는 행마다 {"item": {...}} 로 한 번 더 감싸서 줌 → 벗김
    it = [r["item"] if isinstance(r, dict) and set(r) == {"item"} and isinstance(r["item"], dict) else r for r in it]
    return b.get("totalCount") or 0, it

def pick(it, *names, has=None):
    up = {k.upper(): v for k, v in it.items()}
    for n in names:
        if up.get(n) not in (None, ""):
            return str(up[n]).strip()
    if has:
        for k, v in up.items():
            if any(h in k for h in has) and v not in (None, ""):
                return str(v).strip()
    return ""

def ymd(s):
    d = re.sub(r"\D", "", s or "")[:8]
    return f"{d[:4]}-{d[4:6]}-{d[6:8]}" if len(d) == 8 else ""

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--out", default="docs/data"); ap.add_argument("--months", type=int, default=12)
    a = ap.parse_args(); key = os.environ["MFDS_KEY"]
    url, first, errs = None, None, []
    for u in CANDIDATES:
        try:
            d = call(u, key, 1)
            n, it = items_of(d)
            if n or it:
                url, first = u, d; break
            errs.append(f"{u}: 0건 {str(d)[:150]}")
        except Exception as e:
            errs.append(f"{u}: {e}")
    if not url:
        print("회수·판매중지 API를 쓸 수 없음 (활용신청 확인):\n" + "\n".join(errs[:6]), file=sys.stderr); sys.exit(1)
    print("사용:", url)
    total, its = items_of(first)
    pages = (int(total) + 99) // 100
    rows = list(its)
    for p in range(2, pages + 1):
        rows += items_of(call(url, key, p))[1]
    keys = sorted({k for r in rows for k in r})
    print("필드", keys); print("예시", json.dumps(rows[0], ensure_ascii=False)[:600] if rows else "")
    since = (dt.date.today() - dt.timedelta(days=31 * a.months)).isoformat()
    out = []
    for r in rows:
        date = ymd(pick(r, "RECALL_COMMAND_DATE", "RTRVL_CMMND_DT", "RTRVL_CMMND_DATE", "RTRVL_DT", has=("CMMND", "DATE", "_DT")))
        item = {
            "date": date,
            "product": pick(r, "PRDUCT", "PRDUCT_NM", "ITEM_NAME", has=("PRDUCT", "ITEM_NAME")),
            "company": pick(r, "ENTRPS", "ENTRPS_NM", "ENTP_NAME", has=("ENTRPS", "ENTP")),
            "reason": pick(r, "RTRVL_RESN", "RTRVL_RESN_CN", has=("RESN",)),
            "grade": pick(r, "RTRVL_GRAD", "RTRVL_GRADE", "RECALL_GRADE", has=("GRAD",)),
            "seq": pick(r, "ITEM_SEQ", has=("ITEM_SEQ",)),
        }
        if item["product"] and (not date or date >= since):
            out.append(item)
    # 의약외품(마스크·소독제 등)은 빼고 의약품만 남김 (사용자 요청 2026-12-21)
    kinds = json.load(open(KIND_PATH)) if os.path.exists(KIND_PATH) else {}
    kept, dropped = [], 0
    for it in out:
        k = kind_of(it["seq"], key, kinds) if it["seq"] else None
        if k is not None and (k == "" or "외품" in k): dropped += 1; continue
        kept.append(it)
    json.dump(kinds, open(KIND_PATH, "w"), ensure_ascii=False, separators=(",", ":"))
    print("의약외품 등 제외", dropped, "건 / 남은", len(kept), "건")
    out = kept
    out.sort(key=lambda x: x["date"], reverse=True)
    res = {"updated": dt.date.today().isoformat(), "source": "식품의약품안전처 의약품 회수·판매중지 정보 (공공데이터포털)",
           "total": len(out), "fields": keys, "items": out[:300]}
    os.makedirs(a.out, exist_ok=True)
    json.dump(res, open(os.path.join(a.out, "news.json"), "w"), ensure_ascii=False, indent=0)
    print("완료", len(out), "건 / 받은 행", len(rows), "/ 필드", keys)

if __name__ == "__main__":
    main()
