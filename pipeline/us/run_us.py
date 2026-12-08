"""FDA 허가 라벨로 미국판(영문) 약 이상반응 데이터를 만듭니다.

사용법:
  python3 pipeline/us/fetch_labels.py --cache .cache-us      # openFDA 라벨 일괄 내려받기 (약 1.8 GB, 몇 분)
  python3 pipeline/us/run_us.py --cache .cache-us --out docs/us/data

1) 먹는 약·주사·외용(흡입·점안·피부 등) 단일 성분 라벨을 성분별로 묶고
2) 성분마다 대표 라벨 1개를 고른 뒤 (신약 NDA 우선 → 이상반응 표가 있는 것 → 최신)
3) 이상반응·경고·신/간기능 정보를 규칙으로 추출하고 (AI 없음)
4) 상품명(복합제 포함) → 성분 색인을 만들어
5) docs/us/data 에 index.json, d/<약>.json, version.json 을 씁니다 (한국판과 같은 형식).
"""
import argparse, collections, datetime, gzip, json, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE); sys.path.insert(0, os.path.dirname(HERE))
from extract_us import extract_adr, extract_organ, adr_paragraphs
from problems import PROBLEMS
from run import base_name, slug

# 성분 이름에서 떼어 낼 말 (한국판 염 목록에 더해 FDA 표기)
EXTRA = r"\b(usp|nf|er|xr|dr|odt|extended[- ]release|delayed[- ]release|tablets?|capsules?|oral|solution|suspension|chewable|film[- ]coated|injection|injectable|for injection|cream|ointment|gel|lotion|topical|ophthalmic|nasal|spray|inhalation|aerosol|powder|patch|transdermal)\b"
SKIP_TYPES = ("HOMEOPATHIC", "UNAPPROVED HOMEOPATHIC")
# 먹는 약이지만 이상반응 검색 대상이 아닌 것들 (영양·진단·소화관 세척 등)
SKIP_ING = re.compile(r"\b(barium|sodium fluoride|fluoride|vitamin|multivitamin|electrolyte|polyethylene glycol 3350 with|ascorbic|cyanocobalamin|folic acid|iron|ferrous|zinc|calcium carbonate|"
                      r"glucose|dextrose|water|alcohol|menthol|camphor|benzocaine|sennosides?|docusate|bisacodyl|simethicone|homeopath|"
                      # 주사·외용에서 이상반응 검색 대상이 아닌 것들: 조영제·방사성 진단약·수액·알레르겐·자외선 차단제·소독제
                      r"io(hexol|pamidol|dixanol|versol|promide|meprol)|gado\w+|perflutren|hexafluoride|technetium|tc[- ]?99m|fludeoxyglucose|f[- ]?18|ga[- ]?68|"
                      r"rubidium|thallium|indium|xenon|sodium chloride|lactated|ringer|plasma-?lyte|amino acids?|lipid injectable|soybean oil|fish oil triglycerides|"
                      r"allergenic|pollen|mite|venom|dander|avobenzone|octinoxate|oxybenzone|homosalate|octocrylene|octisalate|titanium dioxide|zinc oxide|"
                      r"benzalkonium|chlorhexidine|povidone|isopropyl|ethanol|hydrogen peroxide|sterile water|oxygen|nitrogen|carbon dioxide|helium|nitrous oxide|"
                      # 진단용 색소·방사성 동위원소·미량 원소·첨가물·조직 제품 (화면 읽기에서 흔한 낱말로 잘못 잡히기도 함)
                      r"air|heptahydrate|unspecified|nitric|nitrite|tetradecyl|trisodium|cupric|chromic|copper|manganese|selenium|silver|potassium acetate|sodium acetate|"
                      r"glycine|sorbitol|cysteine|glycerophosphate|ammonium|edetate|talc|tissue|stool|felis|coccidioides|tuberculin|benzylpenicilloyl|"
                      r"histamine|methacholine|fluorescein|indocyanine|isosulfan|trypan|brilliant blue|indigotindisulfonate|pafolacianine|pegulicianine|ethiodized|"
                      r"diatrizoate|iothalamate|mebrofenin|medronic|oxidronate|tetrofosmin|betiatide|gozetotide|sincalide|pentetate|pentetic|albumin aggregated|"
                      r"[a-z]{1,2}-\d{2,3}m?)\b", re.I)

def ing_id(name):
    n = re.sub(EXTRA, " ", (name or "").lower())
    b = base_name(n)
    if len(b) < 3:   # 염만 남는 경우(potassium chloride 등)는 전체 이름
        b = re.sub(r"\s+", " ", re.sub(r"[^a-z0-9\- ]", " ", n)).strip()
    return b

ORAL_R = {"ORAL", "SUBLINGUAL", "BUCCAL"}
TOP_R = re.compile(r"TOPICAL|OPHTHALMIC|INHALATION|NASAL|TRANSDERMAL|VAGINAL|RECTAL|OTIC|^CUTANEOUS|DENTAL|PERIODONTAL|URETHRAL|INTRAVESICAL|ENDOTRACHEAL|^MUCOSAL|SCALP")
FORMS = ["경구", "주사", "외용"]
def form_of(r):
    """라벨의 투여 경로 → 경구(먹는 약)·주사·외용(흡입·점안·피부·질 등). 한국판과 같은 이름을 씀"""
    rs = [x.upper() for x in r["of"].get("route") or []]
    if any(x in ORAL_R for x in rs): return "경구"
    if any(TOP_R.search(x) for x in rs): return "외용"
    if rs: return "주사"
    # 일부 라벨(Humira 등 키트 포장)은 openFDA 투여 경로가 비어 있음 → 단일 성분이면 용법 글에서 주사인지 판단하고 성분은 일반명으로
    gn = (r["of"].get("generic_name") or [""])[0]
    if not r["of"].get("substance_name") and gn and not re.search(r",| and |/", gn, re.I):
        da = " ".join(r.get("dosage_and_administration") or [])[:3000]
        if re.search(r"subcutaneous|intravenous|intramuscular|inject", da, re.I) and not re.search(r"\b(tablets?|capsules?) (orally|by mouth)", da, re.I):
            r["of"]["substance_name"] = [re.sub(r"-[a-z]{4}$", "", gn.lower())]   # adalimumab-adbm → adalimumab (바이오시밀러 접미어)
            return "주사"
    return None

# 재포장(repackager) 회사 라벨은 원개발사 라벨을 그대로 옮긴 것이므로 대표 라벨로는 원개발사 것을 고름
REPACK = re.compile(r"repack|prepack|bryant ranch|a-s medication|proficient rx|nucare|pd-rx|aphena|preferred pharm|northwind|coupler|american health packaging|"
                    r"direct[_ ]?rx|golden state|cardinal health|asclemed|advanced rx|redpharm|st\. mary|avkare|avpak|vangard|amazon\.com|quality care|henry schein|"
                    r"lake erie|denton|aidarex|medsource|unit dose|rebel distributors|physicians total care|blenheim|stat rx|lifestar|safecor|major pharm|marlex|"
                    r"h\.j\. harkins|keltman|readymeds|nucare|medvantx|contract pharmacy|clinical solutions wholesale|altura|dispensing solutions|liberty pharm|"
                    r"carilion|mckesson|precision dose|legacy pharm|atlantic biologicals|medical purchasing|bi-coastal|rpk pharm|quallent|chain drug", re.I)
def repack(r):
    m = (r["of"].get("manufacturer_name") or [""])[0]
    return 1 if m and REPACK.search(m) else 0

def app_rank(r):
    a = " ".join(r["of"].get("application_number") or []).upper()
    return 0 if a.startswith(("NDA", "BLA")) else 1 if a.startswith("ANDA") else 2

def title(s):
    s = re.sub(r"\s+", " ", s).strip()
    return " ".join(w if (len(w) <= 3 and w.isupper() and w not in ("AND", "THE")) else w.capitalize() for w in s.split(" ")) if s.isupper() else s

STOP = {"oral", "tablets", "capsules", "solution", "regular", "extra", "strength", "maximum", "relief", "care", "health", "plus", "day", "night",
        "sleep", "allergy", "cold", "pain", "focus", "calm", "balance", "simply", "equate", "basic", "select", "good", "neighbor", "leader", "up", "kirkland",
        "and", "with", "hr", "all", "sinus", "congestion", "flu", "pm", "am", "multi", "symptom", "arthritis", "back", "muscle", "easy", "open", "headache",
        "migraine", "fever", "children", "childrens", "junior", "infants", "adult", "tablet", "tablets", "caplets", "gelcaps", "softgels", "liquid", "gels",
        "hour", "daily", "release", "extended", "acid", "reducer", "heartburn", "antacid", "laxative", "stool", "softener", "nasal", "cough", "chest", "mucus"}

INN_TAIL = {"glargine", "degludec", "detemir", "lispro", "aspart", "glulisine", "human", "isophane", "regular", "alfa", "beta", "pegol"}

def clean_brand(b):
    """'ADVIL PM- diphenhydramine citrate and ibuprofen tablet, coated' → 'Advil PM'"""
    b = re.split(r"\s+-\s+|-\s+(?=[a-z])|,|\(|\s+(?=[a-z]{4,}\b)", b or "")[0].strip()
    b = re.sub(r"\s+(tablets?|capsules?|oral|solution|suspension|caplets?)$", "", b, flags=re.I)
    words = []
    for w in b.split():
        words.append(w.capitalize() if (w.isupper() and len(w) > 3 and not re.search(r"\d", w)) else w)
    return " ".join(words)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", default=".cache-us"); ap.add_argument("--out", default="docs/us/data")
    a = ap.parse_args()
    labels = []
    with gzip.open(os.path.join(a.cache, "labels.jsonl.gz"), "rt", encoding="utf-8") as f:
        for line in f:
            r = json.loads(line)
            pt = " ".join(r["of"].get("product_type") or []).upper()
            if any(s in pt for s in SKIP_TYPES): continue
            r["form"] = form_of(r)
            if not r["form"]: continue
            apn = " ".join(r["of"].get("application_number") or []).upper()
            if not apn: continue   # 승인 번호 없는 라벨(미승인·동종요법 등)은 뺌
            labels.append(r)
    print("labels", len(labels), collections.Counter(r["form"] for r in labels), flush=True)

    # 성분 묶기: 단일 성분 라벨만 대표 라벨 후보, 복합제는 상품명 색인에만 씀
    groups = collections.defaultdict(list)
    combos = []
    for r in labels:
        subs = r["of"].get("substance_name") or []
        gn = (r["of"].get("generic_name") or [""])[0]
        if len(subs) == 1 and not re.search(r",| and |/", gn, re.I):
            i = ing_id(subs[0])
            if len(i) >= 3 and not SKIP_ING.search(i): groups[i].append(r)
        elif len(subs) > 1:
            combos.append(r)
    # 같은 성분이 다른 이름으로 갈린 묶음(afatinib dimaleate, atorvastatin propylene glycol solvate …)은 첫 낱말 성분으로 합침
    for gid in sorted(groups, key=len, reverse=True):
        w = gid.split(" ")
        for k in range(len(w) - 1, 0, -1):
            head = " ".join(w[:k])
            # 염·용매화물만 다른 이름일 때만 (insulin glargine 을 insulin 에 합치지 않게)
            if head in groups and head != gid and all(re.search(r"(ate|ide|solvate|glycol|propylene|hydrate|ium|mil|ine)$", x) and x not in INN_TAIL for x in w[k:]):
                groups[head].extend(groups.pop(gid)); break
    print("single-ingredient groups", len(groups), flush=True)

    def bkey(r): return clean_brand((r["of"].get("brand_name") or [""])[0]).lower()
    def rep_key(r, pop):
        pt = " ".join(r["of"].get("product_type") or []).upper()
        # 처방약 → 신약(NDA) → 라벨이 가장 많은 상품명(재포장 라벨이 많을수록 널리 쓰이는 원개발 상품) → 이상반응 표 → 최신
        # 먹는 약 → 주사 → 외용 순으로 대표 라벨을 고름 (한국판과 같음)
        return (0 if "PRESCRIPTION" in pt else 1, FORMS.index(r["form"]), app_rank(r), 0 if r.get("adverse_reactions") else 1, -pop.get(bkey(r), 0), repack(r),
                0 if r.get("adverse_reactions_table") else 1, -int(r.get("date") or 0))

    drugs = {}
    for gid, rs in groups.items():
        rx = [r for r in rs if "PRESCRIPTION" in " ".join(r["of"].get("product_type") or []).upper()]
        # 처방약 라벨이 없는 일반약은 먹는 약 중 이상반응·경고 항목이 있는 것만 (아세트아미노펜처럼 경고문만 있는 일반약 포함).
        # 주사·외용 일반약(자외선 차단제·소독제 등)은 뺌
        if not rx and not any((r.get("adverse_reactions") or r.get("warnings")) and r["form"] == "경구" for r in rs): continue
        forms = sorted({r["form"] for r in (rx or rs)}, key=FORMS.index)
        pop = collections.Counter(k for k in (bkey(r) for r in rs if app_rank(r) == 0) if k and ing_id(k) != gid and gid not in k)
        rs.sort(key=lambda r: rep_key(r, pop))
        brands = collections.Counter()
        for r in rs:
            if app_rank(r) != 0: continue
            for b in r["of"].get("brand_name") or []:
                b = clean_brand(b)
                ws = re.findall(r"[a-z0-9]+", b.lower())
                if b and len(re.sub(r"[^A-Za-z0-9]", "", b)) >= 4 and re.match(r"[A-Z]", b) and not all(w in STOP or w.isdigit() for w in ws) and ing_id(b) != gid and gid not in b.lower() and len(b) <= 30: brands[b] += 1
        gname = title((rs[0]["of"].get("generic_name") or [gid])[0])
        drugs[gid] = {"id": gid, "rep": rs[0], "generic": gname, "brands": [b for b, _ in brands.most_common(6)], "forms": forms}
    print("ingredients", len(drugs), flush=True)

    # 상품명 → 성분 (단일 성분 + 복합제). 짧거나 흔한 낱말인 상품명은 화면 읽기에서 엉뚱하게 잡히므로 뺌
    WORDS = {w for g in drugs for w in g.split()}
    products = collections.defaultdict(set); pforms = collections.defaultdict(set)
    def add_prod(name, ids, form="경구"):
        n = clean_brand(name)
        k = re.sub(r"[^a-z0-9]", "", n.lower())
        ws = re.findall(r"[a-z0-9]+", n.lower())
        if len(k) < 4 or not re.match(r"[A-Z]", n) or all(w in STOP or w.isdigit() for w in ws): return
        if all(w in STOP or w in WORDS or w.isdigit() for w in ws): return   # 성분 이름·흔한 말로만 된 이름 (Alogliptin and Pioglitazone 등)
        if k in drugs or n.lower() in drugs: return
        products[n].update(ids); pforms[n].add(form)
    for gid, rs in groups.items():
        if gid not in drugs: continue
        for r in rs:
            if app_rank(r) == 0:
                for b in r["of"].get("brand_name") or []:
                    if ing_id(b) != gid: add_prod(b, [gid], r["form"])
    for r in combos:
        if app_rank(r) != 0 or not r["form"]: continue
        ids = sorted({ing_id(s) for s in r["of"].get("substance_name") or []} & set(drugs))
        if len(ids) < 2: continue
        for b in r["of"].get("brand_name") or []: add_prod(b, ids, r["form"])
    # 상품명 첫 낱말(Flonase Allergy Relief → Flonase)도 인식: 그 낱말로 시작하는 상품이 모두 단일 성분이고 성분이 2개 이하일 때만
    first = collections.defaultdict(list)
    for n, ids in products.items():
        w = n.split()
        if len(w) > 1: first[w[0]].append((n, ids))
    for w0, lst in first.items():
        u = set().union(*[ids for _, ids in lst])
        k = w0.lower()
        if w0 in products or len(k) < 5 or not re.match(r"[A-Z][a-z]+$", w0) or k in STOP or k in WORDS: continue
        if all(len(ids) == 1 for _, ids in lst) and len(u) <= 2:
            products[w0].update(u); pforms[w0].update(*[pforms[n] for n, _ in lst])
    print("brand names", len(products), flush=True)

    os.makedirs(os.path.join(a.out, "d"), exist_ok=True)
    for f in os.listdir(os.path.join(a.out, "d")): os.remove(os.path.join(a.out, "d", f))
    index = []
    for i, (gid, d) in enumerate(sorted(drugs.items())):
        r = d["rep"]
        prod = clean_brand((r["of"].get("brand_name") or [d["generic"]])[0]) or d["generic"]
        mf = (r["of"].get("manufacturer_name") or [""])[0]
        dt = str(r.get("date") or "")
        rec = {"product": f"{prod} ({mf})" if mf else prod, "date": dt, "seq": r["set_id"],
               "adr": extract_adr(r, [gid, d["generic"]] + d["brands"] + (r["of"].get("brand_name") or [])), "organ": extract_organ(r), "txt": adr_paragraphs(r)}
        f = slug(gid)
        json.dump(rec, open(os.path.join(a.out, "d", f + ".json"), "w"), ensure_ascii=False, separators=(",", ":"))
        index.append({"id": gid, "f": f, "ko": d["generic"], "en": gid, "brand": ", ".join(d["brands"][:3]), "seq": r["set_id"],
                      "tier": 1 if app_rank(r) == 0 else 2, "form": d["forms"], "p": sorted(rec["adr"].keys())})
        if i % 200 == 0: print("extract", i, "/", len(drugs), flush=True)
    known = {x["id"] for x in index}
    prod_idx = {k: sorted(v & known) for k, v in sorted(products.items()) if v & known}
    exp = {}
    try: exp = json.load(open(os.path.join(a.cache, "export.json")))
    except Exception: pass
    version = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H%M")
    json.dump({"version": version, "source": "openFDA drug label", "export": exp.get("export_date"), "drugs": index,
               "problems": [{"id": p, "category": c, "name": n} for p, c, n, _ in PROBLEMS],
               "products": prod_idx, "pform": {k: "·".join(sorted(pforms[k], key=FORMS.index)) for k in prod_idx if pforms[k] != {"경구"}}}, open(os.path.join(a.out, "index.json"), "w"), ensure_ascii=False, separators=(",", ":"))
    json.dump({"version": version, "drugs": len(index), "products": len(prod_idx)}, open(os.path.join(a.out, "version.json"), "w"))
    print("done", version, "ingredients", len(index), "brand names", len(prod_idx))

if __name__ == "__main__":
    main()
