"""FDA 허가 라벨(openFDA drug/label 일괄 내려받기)에서 먹는 약 라벨만 골라 가벼운 파일로 저장합니다.

사용법: python3 pipeline/us/fetch_labels.py --cache .cache-us
결과: .cache-us/labels.jsonl.gz (라벨 1개 = 1줄, 필요한 항목만)
openFDA 자료는 미국 정부 공공 자료(퍼블릭 도메인)라 인증키 없이 받을 수 있습니다.
"""
import argparse, gzip, io, json, os, sys, time, urllib.request, zipfile

KEEP = ["adverse_reactions", "adverse_reactions_table", "warnings_and_cautions", "warnings", "boxed_warning",
        "contraindications", "use_in_specific_populations", "dosage_and_administration", "precautions"]
OF = ["brand_name", "generic_name", "substance_name", "route", "product_type", "manufacturer_name", "application_number", "dosage_form" ]

def get(url, path, tries=5):
    for a in range(tries):
        try:
            tmp = path + ".part"
            with urllib.request.urlopen(url, timeout=120) as r, open(tmp, "wb") as f:
                while True:
                    b = r.read(1 << 20)
                    if not b: break
                    f.write(b)
            os.replace(tmp, path); return
        except Exception as e:
            print("  retry", url, e, flush=True); time.sleep(10 * (a + 1))
    raise RuntimeError("download failed: " + url)

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--cache", default=".cache-us"); a = ap.parse_args()
    os.makedirs(a.cache, exist_ok=True)
    with urllib.request.urlopen("https://api.fda.gov/download.json", timeout=60) as r:
        meta = json.load(r)["results"]["drug"]["label"]
    print("openFDA label export", meta["export_date"], meta["total_records"], flush=True)
    out = gzip.open(os.path.join(a.cache, "labels.jsonl.gz.part"), "wt", encoding="utf-8")
    n = 0
    for p in meta["partitions"]:
        zp = os.path.join(a.cache, "part.zip")
        get(p["file"], zp)
        with zipfile.ZipFile(zp) as z:
            data = json.load(io.TextIOWrapper(z.open(z.namelist()[0]), encoding="utf-8"))["results"]
        os.remove(zp)
        for r in data:
            of = r.get("openfda") or {}
            if not of.get("generic_name"): continue
            pt = " ".join(of.get("product_type") or [])
            if "HUMAN PRESCRIPTION" not in pt and "HUMAN OTC" not in pt: continue
            rec = {"set_id": r.get("set_id"), "date": r.get("effective_time"), "of": {k: of.get(k) for k in OF if of.get(k)}}
            for k in KEEP:
                if r.get(k): rec[k] = r[k]
            out.write(json.dumps(rec, ensure_ascii=False) + "\n"); n += 1
        print(p["display_name"], "kept", n, flush=True)
        del data
    out.close(); os.replace(os.path.join(a.cache, "labels.jsonl.gz.part"), os.path.join(a.cache, "labels.jsonl.gz"))
    json.dump({"export_date": meta["export_date"]}, open(os.path.join(a.cache, "export.json"), "w"))
    print("done", n)

if __name__ == "__main__":
    main()
