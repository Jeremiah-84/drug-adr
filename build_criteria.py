"""검사 급여기준 검색 — 메디스캔 프로와 별도인 확장 프로그램(dist/criteria-extension)과 웹 페이지(docs/criteria/)를 만듭니다.
사용법: python3 build_criteria.py
자료(docs/data/criteria.json)는 pipeline/hira_criteria.py 가 만듭니다. 확장에는 자료를 담고, 웹에 더 새 자료가 있으면 그걸 씁니다."""
import json, os, re, shutil, zipfile

NAME = "메디스캔 프로 급여체크"   # 「메디스캔」 단독은 남의 등록상표 → 항상 「메디스캔 프로」 조합
NAME_EN = "MediScan Pro Coverage"
REMOTE = "https://jeremiah-84.github.io/drug-adr/"
# AI 삭감 위험 판정 중계 서버(worker/). 비워 두면 AI 판정 칸이 숨겨짐. 키는 여기 넣지 않음(서버 비밀값)
AI_URL = os.environ.get("CRIT_AI_URL", "https://mediscan-coverage-ai.kyoungwookim84.workers.dev")

root = os.path.dirname(os.path.abspath(__file__))
src = os.path.join(root, "criteria")
page = open(os.path.join(src, "page.html"), encoding="utf-8").read().replace("{{NAME}}", NAME).replace("{{NAME_EN}}", NAME_EN)
# 로그인·화면 읽기 블록은 메디스캔 프로 확장의 급여체크 탭에서만 씀 (build_extension.py). 여기서는 통째로 뺌
page = re.sub(r"<!--EXTTAB-->.*?<!--/EXTTAB-->\n?", "", page, flags=re.S)
assert "scanGo" not in page and 'id="gate"' not in page
# 웹에서만 램플릿 글꼴(명조·Cormorant)을 받음. 확장은 바깥 글꼴 없이 기기 글꼴로 (병원 PC 오프라인·스토어 심사)
WEBFONTS = ('<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n'
            '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,500;1,400&family=Noto+Serif+KR:wght@400;600&display=swap">')
page_ext, page = page.replace("<!--WEBHEAD-->\n", ""), page.replace("<!--WEBHEAD-->", WEBFONTS)

# 확장 프로그램
dist = os.path.join(root, "dist", "criteria-extension")
shutil.rmtree(dist, ignore_errors=True)
shutil.copytree(os.path.join(src, "extension"), dist)
open(os.path.join(dist, "page.html"), "w", encoding="utf-8").write(page_ext)
JS = ("criteria.js", "check/rules.js", "check/check.js")   # 급여 조건 체크(AI 없음)는 check/ 에 있음
for f in JS: shutil.copy(os.path.join(src, f), dist)
os.makedirs(os.path.join(dist, "data"))
shutil.copy(os.path.join(root, "docs", "data", "criteria.json"), os.path.join(dist, "data"))
# 기록지 캡처 글자 인식(OCR): 메디스캔 프로 확장과 같은 방식으로 패키지 안에 담음 (MV3 원격 코드 금지, 엣지는 .gz 거부)
import gzip
shutil.copytree(os.path.join(root, "docs", "vendor", "ocr"), os.path.join(dist, "vendor", "ocr"), ignore=shutil.ignore_patterns("tesseract-core-lstm.wasm.js", "*.gz"))
for g in ("kor", "eng"):
    with gzip.open(os.path.join(root, "docs", "vendor", "ocr", g + ".traineddata.gz")) as fi, open(os.path.join(dist, "vendor", "ocr", g + ".traineddata"), "wb") as fo: shutil.copyfileobj(fi, fo)
for f in ("tesseract.min.js", "worker.min.js"):
    p = os.path.join(dist, "vendor", "ocr", f); t = open(p, encoding="utf-8").read(); t2 = t.replace("https://cdn.jsdelivr.net/npm/", "./")
    assert t2 != t, f; open(p, "w", encoding="utf-8").write(t2)
open(os.path.join(dist, "config.js"), "w").write("window.ADR_CONFIG=" + json.dumps({"mode": "ext", "remote": REMOTE, "ai": AI_URL}) + ";\n")
msgs = {
    "ko": {"extName": f"{NAME} - 검사 급여기준 검색", "extShortName": NAME,
           "extDesc": "검사·약제(먹는 약·주사·외용)의 건강보험 급여기준을 바로 찾습니다. 심평원 보험인정기준 원문과 참고용 AI 삭감 위험 판정.",
           "actionTitle": f"{NAME} 열기", "cmdOpen": "옆 패널 열기"},
    "en": {"extName": f"{NAME_EN} - Korean test coverage criteria", "extShortName": NAME_EN,
           "extDesc": "Search Korean national health insurance coverage criteria for medical tests (HIRA official notices), with notice numbers and source links.",
           "actionTitle": f"Open {NAME_EN}", "cmdOpen": "Open side panel"},
}
for lang, m in msgs.items():
    os.makedirs(os.path.join(dist, "_locales", lang), exist_ok=True)
    json.dump({k: {"message": v} for k, v in m.items()}, open(os.path.join(dist, "_locales", lang, "messages.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
for base, _, files in os.walk(dist):   # 스토어 심사: 원격 스크립트 주소가 없어야 함
    for f in files:
        if f.endswith((".js", ".html")):
            t = open(os.path.join(base, f), encoding="utf-8").read()
            assert not re.findall(r"<script[^>]+src=[\"']https?:", t), f
            bad = [m for m in re.findall(r"https?://[^\s\"'`)]+", t) if re.search(r"cdn|unpkg|\.m?js\b|\.wasm\b", m)]
            assert not bad, (f, bad[:3])
assert not [f for _, _, fs in os.walk(dist) for f in fs if f.endswith(".gz")], "엣지 스토어: .gz 파일 금지"
z = os.path.join(root, "dist", "criteria-extension-store.zip")   # manifest.json 이 zip 맨 위에 오도록 폴더 안 내용만 담음
with zipfile.ZipFile(z, "w", zipfile.ZIP_DEFLATED) as zf:
    for base, _, files in os.walk(dist):
        for f in files:
            p = os.path.join(base, f); zf.write(p, os.path.relpath(p, dist))

# 웹 (docs/criteria/), 자료는 약 자료와 같은 docs/data 를 씀
web = os.path.join(root, "docs", "criteria")
os.makedirs(web, exist_ok=True)
webpage = page.replace('<body class="home">', '<body class="web home">', 1)  # 웹 전용 첫 화면 배치
for f in JS: shutil.copy(os.path.join(src, f), web)
open(os.path.join(web, "config.js"), "w").write("window.ADR_CONFIG=" + json.dumps({"mode": "web", "remote": "", "dataPath": "../data/", "vendor": "../vendor/", "ai": AI_URL}) + ";\n")
# 웹 화면은 lamplit.kr/pro/criteria/ 에 있음. 램플릿 저장소(tools/sync_mediscan.py)가 docs/lamplit-criteria.html 을 가져가고,
# 자료·스크립트·OCR 은 계속 이 Pages 에서 읽음. 예전 주소 docs/criteria/ 는 새 주소로 넘김 (?q= 도 그대로).
P = "https://jeremiah-84.github.io/drug-adr/"
NEW = "https://lamplit.kr/pro/criteria/"
cfg = {"mode": "web", "remote": "", "dataPath": P + "data/", "vendor": P + "vendor/", "ai": AI_URL}
lp = webpage.replace('<script src="config.js"></script>', "<script>window.ADR_CONFIG=" + json.dumps(cfg) + ";</script>", 1)
for f in JS:
    f = os.path.basename(f); assert lp.count(f'<script src="{f}"></script>') == 1, f
    lp = lp.replace(f'<script src="{f}"></script>', f'<script src="{P}criteria/{f}"></script>')
lp = re.sub(r"<title>[^<]*</title>", f'<title>{NAME} | 램플릿</title>\n<link rel="canonical" href="{NEW}">', lp, count=1)
assert "ADR_CONFIG" in lp and P + "criteria/criteria.js" in lp and NEW in lp
open(os.path.join(root, "docs", "lamplit-criteria.html"), "w", encoding="utf-8").write(lp)
open(os.path.join(web, "index.html"), "w", encoding="utf-8").write(
    '<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>급여체크가 옮겼어요</title><meta name="robots" content="noindex">'
    f'<link rel="canonical" href="{NEW}"><script>location.replace("{NEW}"+location.search+location.hash)</script>'
    f'<meta http-equiv="refresh" content="0;url={NEW}"></head><body style="font:18px/1.6 -apple-system,\'Apple SD Gothic Neo\',\'Malgun Gothic\',sans-serif;color:#23201c;max-width:640px;margin:48px auto;padding:0 20px">'
    f'<p>급여체크는 <a href="{NEW}">lamplit.kr/pro/criteria/</a>로 옮겼어요.</p></body></html>\n')
# 예전 주소(docs/criteria.html)로 들어와도 새 페이지로
open(os.path.join(root, "docs", "criteria.html"), "w", encoding="utf-8").write('<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=https://lamplit.kr/pro/criteria/"><link rel="canonical" href="https://lamplit.kr/pro/criteria/"><a href="https://lamplit.kr/pro/criteria/">검사 급여기준 검색으로 이동</a>\n')
print("만듦:", dist, z, web)
