"""미국판(영문, FDA 라벨) 확장 프로그램과 웹 페이지를 만듭니다.
사용법: python3 build_us.py [https://아이디.github.io/저장소/]
- 확장: dist/us-extension (스토어용 zip: dist/us-extension-store.zip, manifest.json 이 zip 맨 위)
- 웹:   docs/us/index.html (+ config.js). 화면 코드는 app/ 하나를 한국판과 같이 씀 (config.js 의 edition:'us')
데이터는 docs/us/data (pipeline/us/run_us.py 가 만듦). 주소를 빼면 기본 공개 주소를 씁니다."""
import gzip, json, os, re, shutil, sys, zipfile
NAME = "Rx Label Lens"            # 스토어·화면에 보이는 이름 (미국 상표 확인 후 확정)
VERSION = "1.1.0"
DEFAULT_REMOTE = "https://jeremiah-84.github.io/drug-adr/"
remote = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_REMOTE
if remote and not remote.endswith("/"): remote += "/"
root = os.path.dirname(os.path.abspath(__file__))
data = os.path.join(root, "docs", "us", "data")
assert os.path.exists(os.path.join(data, "index.json")), "docs/us/data 가 없음: pipeline/us/run_us.py 를 먼저 실행"
dist = os.path.join(root, "dist", "us-extension")
shutil.rmtree(dist, ignore_errors=True); os.makedirs(dist)
for f in ("background.js", "icon-16.png", "icon-32.png", "icon-48.png", "icon-128.png"):
    shutil.copy(os.path.join(root, "extension", f), dist)
for f in ("panel.html", "app.js", "i18n.js"): shutil.copy(os.path.join(root, "app", f), dist)
# 급여체크 탭은 한국판 확장에만 있음
strip = lambda h: re.sub(r"<!--EXTTAB-->.*?<!--/EXTTAB-->\n?", "", h, flags=re.S)
p = os.path.join(dist, "panel.html"); t = open(p, encoding="utf-8").read(); open(p, "w", encoding="utf-8").write(strip(t))
# 영문 전용: 언어 묶음은 en 하나
os.makedirs(os.path.join(dist, "_locales", "en"))
msgs = {"extName": NAME + " - FDA Label Side Effect Checker", "extShortName": NAME,
        "extDesc": "Find which of a patient's drugs may explain new symptoms, kidney or liver lab changes, using official FDA drug labels.",
        "actionTitle": "Open " + NAME, "menuAdd": "Add to " + NAME + ": \"%s\"", "cmdOpen": "Open side panel"}
for k, v in msgs.items(): assert len(v) <= (75 if k == "extName" else 132 if k == "extDesc" else 999), (k, len(v))
json.dump({k: {"message": v} for k, v in msgs.items()}, open(os.path.join(dist, "_locales", "en", "messages.json"), "w"), ensure_ascii=False, indent=2)
man = json.load(open(os.path.join(root, "extension", "manifest.json")))
man.update({"version": VERSION, "default_locale": "en", "homepage_url": DEFAULT_REMOTE + "us/"})
json.dump(man, open(os.path.join(dist, "manifest.json"), "w"), ensure_ascii=False, indent=2)
shutil.copytree(data, os.path.join(dist, "data"))
# 글자 인식(OCR, 화면 캡처 붙여넣기): 영문 자료만 (MV3 원격 코드 금지 → 패키지 안, 엣지 스토어는 .gz 거부 → 풀어서)
ocr = os.path.join(root, "docs", "vendor", "ocr")
shutil.copytree(ocr, os.path.join(dist, "vendor", "ocr"), ignore=shutil.ignore_patterns("tesseract-core-lstm.wasm.js", "*.gz"))
with gzip.open(os.path.join(ocr, "eng.traineddata.gz")) as fi, open(os.path.join(dist, "vendor", "ocr", "eng.traineddata"), "wb") as fo: shutil.copyfileobj(fi, fo)
for f in ("tesseract.min.js", "worker.min.js"):
    p = os.path.join(dist, "vendor", "ocr", f); s = open(p, encoding="utf-8").read()
    s2 = s.replace("https://cdn.jsdelivr.net/npm/", "./"); assert s2 != s, f; open(p, "w", encoding="utf-8").write(s2)
for base, _, files in os.walk(dist):
    for f in files:
        if f.endswith((".js", ".html")):
            t = open(os.path.join(base, f), encoding="utf-8", errors="ignore").read()
            bad = [m for m in re.findall(r"https?://[^\s\"'`)]+", t) if re.search(r"cdn|unpkg|\.m?js\b|\.wasm\b", m)]
            assert not bad, (f, bad[:3])
assert not [f for _, _, fs in os.walk(dist) for f in fs if f.endswith(".gz")]
cfg = {"mode": "ext", "remote": remote, "edition": "us", "dataPath": "us/data/", "name": NAME}
open(os.path.join(dist, "config.js"), "w").write("window.ADR_CONFIG=" + json.dumps(cfg) + ";\n")
# 웹 (docs/us/): app.js·i18n.js·vendor 는 한국판 docs/ 것을 같이 씀
web = strip(open(os.path.join(root, "app", "panel.html"), encoding="utf-8").read())
web = web.replace('<html lang="ko">', '<html lang="en">').replace('src="i18n.js"', 'src="../i18n.js"').replace('src="app.js"', 'src="../app.js"')
web = re.sub(r"<title>.*?</title>", "<title>" + NAME + "</title>", web, count=1, flags=re.S)
os.makedirs(os.path.join(root, "docs", "us"), exist_ok=True)
open(os.path.join(root, "docs", "us", "index.html"), "w", encoding="utf-8").write(web)
open(os.path.join(root, "docs", "us", "config.js"), "w").write("window.ADR_CONFIG=" + json.dumps({"mode": "web", "remote": "", "edition": "us", "name": NAME, "vendor": "../"}) + ";\n")
z = os.path.join(root, "dist", "us-extension-store.zip")
with zipfile.ZipFile(z, "w", zipfile.ZIP_DEFLATED) as zf:
    for base, _, files in os.walk(dist):
        for f in files:
            p = os.path.join(base, f); zf.write(p, os.path.relpath(p, dist))
print("만듦:", dist, z, round(os.path.getsize(z) / 1e6, 1), "MB")
