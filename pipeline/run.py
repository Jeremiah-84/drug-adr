"""식약처 허가정보로 약 이상반응 데이터를 만드는 전체 작업.

사용법:
  MFDS_KEY=인증키 python3 pipeline/run.py --out docs/data [--cache .cache]

1) 전체 제품 목록(약 4만 3천 건)을 받아 제품명 → 성분 색인을 만들고
2) 경구 단일 성분을 묶어 성분마다 대표 첨부문서 1개를 고른 뒤 (핵심 목록은 core_list.csv의 제품 고정)
3) 첨부문서를 받아 이상반응·신/간기능 정보를 규칙으로 추출하고
4) docs/data 에 index.json, d/<약>.json, version.json 을 씁니다.
"""
import argparse, collections, csv, datetime, json, os, re, sys, time, urllib.parse, urllib.request
sys.path.insert(0, os.path.dirname(__file__))
from extract import extract_adr, extract_organ, adr_paragraphs, doc_sections
from problems import PROBLEMS

API = "https://apis.data.go.kr/1471000/DrugPrdtPrmsnInfoService08/"
HERE = os.path.dirname(__file__)

def call(op, params, key, tries=6):
    url = API + op + "?" + urllib.parse.urlencode({"serviceKey": key, "type": "json", **params})
    for a in range(tries):
        try:
            with urllib.request.urlopen(url, timeout=40) as r:
                d = json.load(r)
            return d["body"]
        except Exception as e:
            print("  retry", op, params.get("pageNo") or params.get("item_seq"), e, flush=True)
            time.sleep(3 * (a + 1))
    raise RuntimeError(f"API 호출 실패: {op} {params}")

def fetch_list(key, cache):
    os.makedirs(cache, exist_ok=True)
    path = os.path.join(cache, "list.json")
    if os.path.exists(path):
        return json.load(open(path))
    first = call("getDrugPrdtPrmsnInq08", {"numOfRows": 500, "pageNo": 1}, key)
    items = first["items"]; pages = (first["totalCount"] + 499) // 500
    for p in range(2, pages + 1):
        items += call("getDrugPrdtPrmsnInq08", {"numOfRows": 500, "pageNo": p}, key)["items"]
        print("list page", p, "/", pages, flush=True)
    json.dump(items, open(path, "w"), ensure_ascii=False)
    return items

def fetch_detail(seq, key, cache):
    path = os.path.join(cache, "detail", f"{seq}.json")
    if os.path.exists(path):
        return json.load(open(path))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    it = call("getDrugPrdtPrmsnDtlInq08", {"item_seq": seq, "numOfRows": 1}, key)["items"][0]
    json.dump(it, open(path, "w"), ensure_ascii=False)
    return it

SALT = r'\b(hydrochloride|hcl|besylate|besilate|camsylate|maleate|mesylate|mesilate|sodium|potassium|calcium|magnesium|hydrate|monohydrate|dihydrate|trihydrate|sesquihydrate|hemihydrate|anhydrous|tartrate|bitartrate|citrate|fumarate|hemifumarate|succinate|sulfate|bisulfate|hydrobromide|bromide|acetate|phosphate|dipotassium|disodium|nitrate|oxalate|malate|lactate|tosylate|tosilate|medoxomil|cilexetil|axetil|proxetil|pivoxil|propanediol|l-pyroglutamic acid|micronized|dispersion|zinc|ethyl|esters?|salt|lysine|arginine|meglumine|trometamol|hemitartrate|valerate|benzoate|palmitate|stearate|hemicalcium|olamine|decanoate|enanthate|hyclate|pamoate|aspartate|gluconate|carbonate|oxide|chloride|hemimalate|hemiedisylate|edisylate|orotate|nicotinate|adipate|camsilate|napadisilate|salicylate)\b'
# 염 이름을 떼고 나면 음이온·금속 조각만 남는 성분(예: magnesium hydroxide → hydroxide)은
# 조각 이름이 다른 약(수산화알루미늄·수산화제이철 등)까지 잡으므로 염을 떼지 않고 그대로 둠
FRAG = {"hydroxide", "bicarbonate", "precipitated", "aluminium", "aluminum", "monobasic", "dibasic", "tribasic", "iodide",
        "ferric", "ferrous", "dried", "colloidal", "light", "heavy", "hydrogen", "dihydrogen", "gel", "trisilicate", "silicate", "hexahydrate"}
def base_name(n):
    n = n.lower(); n = re.sub(r"\(.*?\)", "", n)
    full = re.sub(r"\s+", " ", re.sub(r"[^a-z0-9\- ]", " ", n)).strip()
    n = re.sub(SALT, " ", n)
    n = re.sub(r"[^a-z0-9\- ]", " ", n); n = re.sub(r"\s+", " ", n).strip()
    return full if n and set(n.split()) <= FRAG else n
ORAL = re.compile(r"(정|캡슐|캅셀|엘릭서|세립|산|과립|시럽|현탁|액|환|츄)")
NONORAL = re.compile(r"(주사|주\d|주$|주\(|주사액|패취|패치|겔|크림|연고|좌제|좌약|점안|점이|점비|외용|흡입|분무|스프레이|플라스타|카타플라스마|로션|질정|가글|구강|에어로솔|필름(?!코팅)|첩부|트로키|관장|외용액|이식|투여용|투석|수액|세정)")
INJ = re.compile(r"(주사|주\d|주$|주\(|수액|주사액)")
TOP = re.compile(r"(패취|패치|겔|크림|연고|좌제|좌약|점안|점이|점비|외용|흡입|분무|스프레이|플라스타|카타플라스마|로션|질정|가글|에어로솔|첩부|트로키|관장|구강|필름(?!코팅))")
FLUID = re.compile(r"(알러젠|알레르겐|스킨테스트|테스트용|방사성|테크네튬|주사용수|생리식염|염화나트륨주|포도당주|링거|하트만|멸균정제수|투석액|관류액|조영|진단용)", re.I)
def form_of(n):
    return "주사" if INJ.search(n) else "외용" if TOP.search(n) else "경구" if ORAL.search(n) else "기타"
EXCL = ("[06340]", "[02230]", "[02610]", "[07320]", "[07390]", "[07190]", "[07990]", "[03410]", "[01110]", "[02650]", "[02310]", "[01320]", "[01310]", "[02640]", "[02690]", "[01210]", "[02670]")
SPEC = {"omega-3": r"omega-3", "valproate": r"valpro|divalproex", "ginkgo biloba": r"ginkgo", "spherical carbon": r"spherical",
        "mycophenolate": r"mycophen", "omeprazole": r"(?<![a-z])omeprazole", "amlodipine": r"(?<![a-z-])amlodipine", "lithium": r"lithium",
        "amoxicillin/clavulanate": r"(?=.*amoxicillin)(?=.*clavulan)", "choline alfoscerate": r"alfoscerate",
        "tenofovir": r"(?<![a-z])tenofovir(?! alafenamide)", "valsartan": r"(?<!sacubitril )(?<![a-z])valsartan", "ursodeoxycholic acid": r"^(?!.*chenodeoxy).*ursodeoxycholic"}
KSALT = r"(헤미말산염|베실산염|캄실산염|말레산염|메실산염|염산염|브롬화수소산염|황산염|타르타르산염|푸마르산염|숙신산염|시트르산염|아세트산염|인산염|나트륨|칼륨|칼슘|마그네슘|수화물|일수화물|이수화물|삼수화물|무수물|메독소밀|실렉세틸|악세틸|프록세틸|프로판디올|미분화|토실산염|옥살산염|질산염|염)+$"

FORMSUF = r"(서방|장용|필름코팅|연질|경질|구강붕해|츄어블)?(정|캡슐|캅셀|주사액|주사|주|액|시럽|산|과립|연고|크림|겔|패취|패치|점안액|좌제|로션)$"
def _parens(name):
    """맨 바깥 괄호 안의 글들 (괄호 안 괄호도 처리)"""
    out, depth, start = [], 0, 0
    for i, ch in enumerate(name):
        if ch == "(":
            if depth == 0: start = i + 1
            depth += 1
        elif ch == ")" and depth:
            depth -= 1
            if depth == 0: out.append(name[start:i])
    return [re.sub(r"\(.*", "", x).strip() for x in out if re.search(r"[가-힣]", x)]

def ko_name(name):
    name = re.sub(r"^군납명\s*:\s*", "", name)
    m = _parens(name)
    k = (m[-1] if m else name).split(",")[0].strip()
    k = re.sub(r"\d.*$", "", k)
    if not m: k = re.sub(FORMSUF, "", k)
    k0 = k
    k = re.sub(KSALT, "", k).strip()
    # 수산화마그네슘 → 수산화, 탄산수소나트륨 → 탄산수소 처럼 조각만 남으면 염을 떼지 않음
    if k != k0 and re.search(r"(화|탄산|수소|침강탄산)$", k): k = k0.strip()
    return k or name

def group_ko(ps):
    """묶음 안 제품들의 괄호 속 성분명 중 가장 흔한 것 (회사명·제형이 붙은 제품명 대신)"""
    c = collections.Counter(ko_name(p["ITEM_NAME"]) for p in ps if "(" in p["ITEM_NAME"])
    if c: return c.most_common(1)[0][0]
    # 괄호가 없으면 제품명 앞의 회사 이름(예: 하나제약 → 하나)을 떼어 냄
    cands = []
    for p in ps:
        k = ko_name(p["ITEM_NAME"])
        stem = re.sub(r"\(.*?\)|주식회사|㈜", "", p.get("ENTP_NAME") or "").strip()
        stem = re.sub(r"(제약|약품|신약|바이오|팜|파마|생명과학|헬스케어|메디칼|코리아)+.*$", "", stem).strip()
        if len(stem) >= 2 and k.startswith(stem) and len(k) - len(stem) >= 2: k = k[len(stem):]
        cands.append(k)
    return collections.Counter(cands).most_common(1)[0][0]

def brand_core(name):
    core = re.split(r"[\d(（]", name)[0].strip()
    return re.sub(r"(서방|장용|필름코팅|구강붕해|츄어블|연질|경질|발포|분산)?(정|캡슐|산|과립|시럽|현탁액|액|주사액|주사|주|패취|겔|크림|연고|좌제)$", "", core).strip()

def slug(s):
    # 윈도우 경로 길이 제한(260자) 때문에 파일 이름은 짧게: 길면 앞 32자 + 고유 해시
    f = re.sub(r"[^a-z0-9]+", "_", s.lower()).strip("_")
    if len(f) > 40:
        import hashlib
        f = f[:32].rstrip("_") + "_" + hashlib.md5(s.encode()).hexdigest()[:6]
    return f

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="docs/data"); ap.add_argument("--cache", default=".cache"); ap.add_argument("--offline", action="store_true", help="캐시에 없는 첨부문서는 건너뜀")
    a = ap.parse_args()
    key = os.environ.get("MFDS_KEY", "")
    os.makedirs(a.cache, exist_ok=True)
    prods = [p for p in fetch_list(key, a.cache) if p.get("CANCEL_NAME") == "정상" and "수출" not in p["ITEM_NAME"]]
    print("정상 제품", len(prods))
    core = list(csv.DictReader(open(os.path.join(HERE, "core_list.csv"))))
    core_rx = {c["id"]: re.compile(SPEC.get(c["id"], r"(?<![a-z])" + re.escape(c["id"]) + r"(?![a-z])")) for c in core}

    def ids_of(ingr):
        s = (ingr or "").lower(); hit = [cid for cid, rx in core_rx.items() if rx.search(s)]
        if "amoxicillin/clavulanate" in hit and "amoxicillin" in hit: hit.remove("amoxicillin")
        return hit

    # 경구 단일 성분 묶기
    groups = collections.defaultdict(list)
    for p in prods:
        if int(p.get("ITEM_INGR_CNT") or 0) != 1: continue
        if (p.get("PRDUCT_TYPE") or "").startswith(EXCL): continue
        n = p["ITEM_NAME"]
        if FLUID.search(n) or FLUID.search(p.get("ITEM_INGR_NAME") or ""): continue
        b = base_name(p.get("ITEM_INGR_NAME") or "")
        if len(b) < 3: continue
        cid = (ids_of(b) or [None])[0]
        groups[cid or b].append(p)
    forms = {gid: sorted({form_of(p["ITEM_NAME"]) for p in ps}, key="경구주사외용기타".index) for gid, ps in groups.items()}
    drugs = {}
    for c in core:
        drugs[c["id"]] = {"id": c["id"], "ko": c["ko"], "brand": c["brand"], "seq": c["item_seq"], "tier": 1}
    for gid, ps in groups.items():
        if gid in drugs: continue
        order = {"경구": 0, "주사": 1, "외용": 2, "기타": 3}
        ps.sort(key=lambda p: (order[form_of(p["ITEM_NAME"])], p["SPCLTY_PBLC"] != "전문의약품", not re.search(r"(정|캡슐)", p["ITEM_NAME"]), p.get("ITEM_PERMIT_DATE") or "9"))
        drugs[gid] = {"id": gid, "ko": group_ko(ps), "brand": brand_core(ps[0]["ITEM_NAME"]), "seq": ps[0]["ITEM_SEQ"], "tier": 2}
    print("성분", len(drugs))

    # 제품명 → 성분 색인 (복합제 포함)
    allrx = dict(core_rx)
    for gid, d in drugs.items():
        if d["tier"] == 2: allrx[gid] = re.compile(r"(?<![a-z])" + re.escape(gid) + r"(?![a-z])")
    # 회사 이름만 남은 이름(예: "대한", "하나")이나 흔한 낱말은 화면 읽기에서 엉뚱하게 잡히므로 뺌
    def stem_of(e):
        e = re.sub(r"\(.*?\)|주식회사|㈜", "", e or "").strip()
        return re.sub(r"(제약|약품|신약|바이오|팜|파마|생명과학|헬스케어|메디칼|코리아)+.*$", "", e).strip()
    stems = {stem_of(p.get("ENTP_NAME")) for p in prods} - {""}
    STOP = {"관납용", "군납용", "군납명", "주사용", "외용", "내복", "라이스", "디메틸", "고려삼분", "멸균", "정제수", "대한", "한국", "동아", "일반", "앰플", "바이알"}
    def noisy(k):
        k2 = k.replace(" ", "")
        return len(k2) < 2 or k2 in stems or k2 in STOP or not re.search(r"[가-힣]{2}", k2)
    for gid, d in drugs.items():
        if d["tier"] == 2 and noisy(d["brand"]): d["brand"] = ""
        if d["tier"] == 2 and noisy(d["ko"]): d["ko"] = gid  # 한글 이름이 회사명·흔한 낱말이면 영문 성분명으로
    # 같은 한글 성분명으로 두 번 이상 잡힌 묶음(염 이름 차이 등)은 하나로 합침
    alias = {}
    byko = collections.defaultdict(list)
    for gid, d in drugs.items(): byko[d["ko"]].append(gid)
    for ko, gids in byko.items():
        if len(gids) < 2: continue
        gids.sort(key=lambda g: (drugs[g]["tier"], "경구" not in forms.get(g, ["경구"]), -len(groups.get(g, []))))
        keep = gids[0]
        for g in gids[1:]:
            alias[g] = keep
            forms[keep] = sorted(set(forms.get(keep, ["경구"])) | set(forms.get(g, [])), key="경구주사외용기타".index)
            del drugs[g]
    print("합친 성분", len(alias))
    products, pforms, seqhit = {}, {}, {}
    for p in prods:
        s = base_name(p.get("ITEM_INGR_NAME") or "") + " " + (p.get("ITEM_INGR_NAME") or "").lower()
        hit = [gid for gid, rx in allrx.items() if rx.search(s)]
        if "amoxicillin/clavulanate" in hit and "amoxicillin" in hit: hit.remove("amoxicillin")
        hit = list(dict.fromkeys(alias.get(h, h) for h in hit))
        if not hit: continue
        bc = brand_core(p["ITEM_NAME"])
        seqhit[p["ITEM_SEQ"]] = (None if noisy(bc) else bc, hit, str(p.get("EDI_CODE") or ""))
        if noisy(bc): continue
        products.setdefault(bc, set()).update(hit); pforms.setdefault(bc, set()).add(form_of(p["ITEM_NAME"]))

    # 첨부문서 받기와 추출
    os.makedirs(os.path.join(a.out, "d"), exist_ok=True)
    index = []
    for i, (gid, d) in enumerate(drugs.items()):
        if a.offline and not os.path.exists(os.path.join(a.cache, "detail", f"{d['seq']}.json")):
            continue
        try:
            raw = fetch_detail(d["seq"], key, a.cache)
        except Exception as e:
            print("건너뜀", gid, e); continue
        nb, ud = raw.get("NB_DOC_DATA") or "", raw.get("UD_DOC_DATA") or ""
        rec = {"product": raw["ITEM_NAME"], "date": raw.get("CHANGE_DATE"), "seq": raw["ITEM_SEQ"],
               "adr": extract_adr(nb), "organ": extract_organ(nb, ud), "txt": adr_paragraphs(nb),
               "ee": doc_sections(raw.get("EE_DOC_DATA")), "ud": doc_sections(ud)}
        f = slug(gid)
        json.dump(rec, open(os.path.join(a.out, "d", f + ".json"), "w"), ensure_ascii=False, separators=(",", ":"))
        index.append({"id": gid, "f": f, "ko": d["ko"], "en": gid, "brand": d["brand"], "seq": raw["ITEM_SEQ"], "tier": d["tier"],
                      "form": forms.get(gid, ["경구"]), "p": sorted(rec["adr"].keys())})
        if i % 100 == 0: print("추출", i, "/", len(drugs), flush=True)
    known = {x["id"] for x in index}
    prod_idx = {k: sorted(v & known) for k, v in products.items() if v & known}
    # 먹는 약만 있는 제품명이 아니면 제형을 적어 둠 (화면 읽기에서 주사·외용을 따로 켜고 끌 수 있게)
    pform = {k: "·".join(sorted(pforms[k], key="경구주사외용기타".index)) for k in prod_idx if pforms[k] != {"경구"}}
    # 약 상자 바코드 → 제품명(또는 성분 목록). 표준코드 880+업체4+품목4 의 가운데 8자리를 열쇠로 씀.
    # 바코드를 모아 둔 pipeline/barcodes.json 이 우선이고, 없으면 보험코드(EDI) 앞 8자리로 대신함 (대부분 같음)
    bpath = os.path.join(HERE, "barcodes.json"); bars = json.load(open(bpath)) if os.path.exists(bpath) else {}
    bmap = {}
    for seq, (bc, hit, edi) in seqhit.items():
        val = bc if bc in prod_idx else sorted(set(hit) & known)
        if not val: continue
        for c in bars.get(seq, "").split(","):
            if len(c) == 13 and c.startswith("880"): bmap[c[3:11]] = val
        for e in edi.split(","):
            e = e.strip()
            if len(e) == 9 and e.isdigit(): bmap.setdefault(e[:8], val)
    json.dump({"m": bmap}, open(os.path.join(a.out, "barcode.json"), "w"), ensure_ascii=False, separators=(",", ":"))
    print("바코드", len(bmap))
    # 품목기준코드(약 상자·약봉투 QR의 itemSeq) → 위 바코드 열쇠. 휴대폰 앱이 QR을 읽을 때만 받음.
    smap = {}
    for seq, codes in bars.items():
        for c in codes.split(","):
            if len(c) == 13 and c.startswith("880") and c[3:11] in bmap: smap[seq] = c[3:11]; break
    json.dump({"s": smap}, open(os.path.join(a.out, "seq.json"), "w"), separators=(",", ":"))
    print("품목기준코드", len(smap))
    # 낱알식별(새긴 글자·모양·색): pipeline/pills.py 가 받아 둔 .cache/pills.json 이 있으면 화면용으로 줄여 씀
    ppath = os.path.join(a.cache, "pills.json")
    if os.path.exists(ppath):
        IMG = "https://nedrug.mfds.go.kr/pbp/cmn/itemImageDownload/"
        rows = []
        for it in json.load(open(ppath)):
            bc, hit, _ = seqhit.get(it["ITEM_SEQ"], (None, [], ""))
            val = bc if bc in prod_idx else sorted(set(hit) & known)
            img = it.get("ITEM_IMAGE") or ""
            g = lambda k: (it.get(k) or "").strip()
            mark = lambda k: "마크" if g(k) else ""
            rows.append([re.sub(r"\(.*$", "", re.sub(r"^군납명\s*:\s*", "", it["ITEM_NAME"])).strip() or it["ITEM_NAME"], g("PRINT_FRONT") or mark("MARK_CODE_FRONT_ANAL"), g("PRINT_BACK") or mark("MARK_CODE_BACK_ANAL"),
                         g("DRUG_SHAPE"), g("COLOR_CLASS1"), g("COLOR_CLASS2"), g("FORM_CODE_NAME"),
                         val or 0, img[len(IMG):] if img.startswith(IMG) else "", g("ENTP_NAME")])
        json.dump({"img": IMG, "r": rows}, open(os.path.join(a.out, "pills.json"), "w"), ensure_ascii=False, separators=(",", ":"))
        print("낱알", len(rows), "약 연결", sum(1 for r in rows if r[7]))
    version = datetime.datetime.utcnow().strftime("%Y-%m-%dT%H%M")  # 같은 날 여러 번 올려도 캐시가 새로 받도록 시각 포함
    json.dump({"version": version, "drugs": index, "problems": [{"id": p, "category": c, "name": n} for p, c, n, _ in PROBLEMS],
               "products": prod_idx, "pform": pform}, open(os.path.join(a.out, "index.json"), "w"), ensure_ascii=False, separators=(",", ":"))
    json.dump({"version": version, "drugs": len(index), "products": len(prod_idx)}, open(os.path.join(a.out, "version.json"), "w"))
    print("완료", version, "성분", len(index), "제품명", len(prod_idx))

if __name__ == "__main__":
    main()
