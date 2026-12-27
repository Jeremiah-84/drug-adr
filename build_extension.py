"""확장 프로그램 설치 폴더(dist/drug-adr-extension)와 웹 버전(docs)을 만듭니다.
사용법: python3 build_extension.py [https://아이디.github.io/저장소/]
주소를 빼면 기본 공개 주소를 씁니다. 빈 주소("")로 만들면 확장의 광고·통계·자료 자동 갱신이 모두 꺼지므로 스토어용으로 쓰면 안 됩니다."""
import json, os, shutil, sys, zipfile
DEFAULT_REMOTE = "https://jeremiah-84.github.io/drug-adr/"
remote = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_REMOTE
if remote and not remote.endswith("/"): remote += "/"
root = os.path.dirname(os.path.abspath(__file__))
dist = os.path.join(root, "dist", "drug-adr-extension")
shutil.rmtree(dist, ignore_errors=True); os.makedirs(dist)
shutil.rmtree(dist); shutil.copytree(os.path.join(root, "extension"), dist)
for f in ("panel.html", "app.js", "i18n.js"): shutil.copy(os.path.join(root, "app", f), dist)
# 급여체크 탭(crit.html): criteria/ 화면을 그대로 쓰고 로그인(gate.js)·화면 읽기(scan.js)를 더함. 웹·미국판에는 탭이 없음
import re
AI_URL = "https://mediscan-coverage-ai.kyoungwookim84.workers.dev"   # build_criteria.py 와 같은 값
PRO_API = "https://lamplit-pro.kyoungwookim84.workers.dev"           # 의료진 로그인 (lamplit 저장소 worker/)
def ext_tab(html, keep):
    if keep: return re.sub(r"<!--/?EXTTAB-->\n?", "", html)
    return re.sub(r"<!--EXTTAB-->.*?<!--/EXTTAB-->\n?", "", html, flags=re.S)
p = os.path.join(dist, "panel.html"); t = open(p, encoding="utf-8").read()
open(p, "w", encoding="utf-8").write(ext_tab(t, True))
crit = ext_tab(open(os.path.join(root, "criteria", "page.html"), encoding="utf-8").read(), True)
for a, b in (("<!--WEBHEAD-->\n", ""), ("{{NAME_EN}}", "MediScan Pro Coverage"), ("<h1>{{NAME}} ", "<h1>급여체크 "), ('<body class="home">', '<body class="home locked">'),
             ('<script src="config.js"></script>', '<script src="crit-config.js"></script>'), ('<script src="criteria.js"></script>\n<script src="rules.js"></script>\n<script src="check.js"></script>', '<script src="gate.js"></script>')):
    assert crit.count(a) == 1, a
    crit = crit.replace(a, b)
crit = re.sub(r"<br>같은 제작자의 약 부작용 검색 도구:.*", "", crit).replace("{{NAME}}", "급여체크")
assert 'id="gate"' in crit and "scanGo" in crit and "{{" not in crit
open(os.path.join(dist, "crit.html"), "w", encoding="utf-8").write(crit)
open(os.path.join(dist, "crit-config.js"), "w").write("window.ADR_CONFIG=" + json.dumps({"mode": "ext", "remote": remote, "ai": AI_URL, "pro": PRO_API}) + ";\n")
for f in ("criteria.js", "gate.js", "scan.js", "check/rules.js", "check/values.js", "check/check.js"): shutil.copy(os.path.join(root, "criteria", f), dist)
# 바코드(웹 카메라 전용)·포털 페이지용 자료는 확장에 필요 없어서 뺌
shutil.copytree(os.path.join(root, "docs", "data"), os.path.join(dist, "data"), ignore=shutil.ignore_patterns("barcode.json", "brief.json", "history_*.json", "seq.json", "criteria-version.json", "crit"))
# 효능·효과(ee)·용법·용량(ud) 원문은 lamplit 약 사전 화면용이라 확장 패키지에서는 빼서 크기를 그대로 둠
import json as _json, glob as _glob
for _p in _glob.glob(os.path.join(dist, "data", "d", "*.json")):
    _r = _json.load(open(_p))
    if "ee" in _r or "ud" in _r:
        _r.pop("ee", None); _r.pop("ud", None); _json.dump(_r, open(_p, "w"), ensure_ascii=False, separators=(",", ":"))
# 글자 인식(OCR) 프로그램·한글/영어 자료를 패키지 안에 담음 (MV3는 원격 코드 금지). 크롬·엣지 114+는 SIMD를 지원하므로 SIMD 없는 판은 뺌
shutil.copytree(os.path.join(root, "docs", "vendor", "ocr"), os.path.join(dist, "vendor", "ocr"), ignore=shutil.ignore_patterns("tesseract-core-lstm.wasm.js", "*.gz"))
# 엣지 스토어는 패키지 안 압축(.gz) 파일을 거부 → 언어 자료는 풀어서 넣음
import gzip
for g in ("kor", "eng"):
    with gzip.open(os.path.join(root, "docs", "vendor", "ocr", g + ".traineddata.gz")) as fi, open(os.path.join(dist, "vendor", "ocr", g + ".traineddata"), "wb") as fo: shutil.copyfileobj(fi, fo)
# 스토어 심사(MV3 원격 코드 금지): tesseract 기본값에 남은 CDN 주소 문자열을 지움. 실제로는 app.js가 workerPath·corePath·langPath를 패키지 안 경로로 넘기므로 이 기본값은 쓰이지 않음
import re
for f in ("tesseract.min.js", "worker.min.js"):
    p = os.path.join(dist, "vendor", "ocr", f); s = open(p, encoding="utf-8").read()
    s2 = s.replace("https://cdn.jsdelivr.net/npm/", "./")
    assert s2 != s, f + ": CDN 문자열을 못 찾음"
    open(p, "w", encoding="utf-8").write(s2)
for base, _, files in os.walk(dist):
    for f in files:
        if f.endswith((".js", ".html", ".json")) and not f.startswith("pills"):
            t = open(os.path.join(base, f), encoding="utf-8", errors="ignore").read()
            bad = [m for m in re.findall(r"https?://[^\s\"'`)]+", t) if re.search(r"cdn|unpkg|\.m?js\b|\.wasm\b", m)]  # 원격 스크립트로 보일 만한 주소만 막음
            assert not bad, (f, bad[:3])
assert not [f for _, _, fs in os.walk(dist) for f in fs if f.endswith(".gz")], "엣지 스토어: 패키지 안에 .gz 파일이 있으면 안 됨"
open(os.path.join(dist, "config.js"), "w").write("window.ADR_CONFIG=" + json.dumps({"mode": "ext", "remote": remote}) + ";\n")
if not remote: print("경고: remote 주소가 비어 있음 → 이 패키지에는 광고·통계·자료 자동 갱신이 없습니다 (스토어에 올리지 마세요)", file=sys.stderr)
# 웹 버전
web = ext_tab(open(os.path.join(root, "app", "panel.html"), encoding="utf-8").read(), False).replace("</head>", '<link rel="manifest" href="manifest.webmanifest"><link rel="apple-touch-icon" href="apple-touch-icon.png"><meta name="theme-color" content="#1f6f5c">\n<script>if("serviceWorker" in navigator)navigator.serviceWorker.register("sw.js").catch(()=>{})</script>\n</head>', 1)
# 웹에서만: 램플릿 글꼴 + 사이트 머리줄·꼬리 (확장은 바깥 글꼴·사이트 메뉴 없음)
web = web.replace('<meta name="theme-color" content="#1f6f5c">', '<meta name="theme-color" content="#fffdf8">')
web = web.replace("</head>", '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n'
                  '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,500;1,400&family=Noto+Serif+KR:wght@400;600&display=swap">\n</head>', 1)
web = web.replace("<body>", '<body>\n<header class="lp-top"><div class="lp-in"><a class="lp-logo" href="https://lamplit.kr/" aria-label="램플릿 Lamplit 처음으로">Lamplit</a>'
                  '<nav class="lp-nav" aria-label="주 메뉴"><a href="https://lamplit.kr/find/">증상·약</a><a href="https://lamplit.kr/my/">내 약</a><a href="https://lamplit.kr/share/">지원제도</a><a href="https://lamplit.kr/pro/" aria-current="page">의료진</a></nav></div></header>', 1)
web = web.replace("</body>", '<footer class="lp-foot"><div class="lp-in"><a href="https://lamplit.kr/about/">만든 사람과 원칙</a><a href="https://lamplit.kr/privacy/">개인정보처리방침</a>'
                  '<a href="https://lamplit.kr/about/#report">오류 알리기</a><br>운영: 노트랩(NoteLab) · 감수: 신경과 전문의 김경우</div></footer>\n</body>', 1)
assert web.count('class="lp-top"') == 1 and web.count('class="lp-foot"') == 1
# 웹 버전은 lamplit.kr/pro/mediscan/ 으로 옮김 (2026-12-21). 여기서는 lamplit 이 가져다 쓸 한 장짜리 페이지
# (docs/lamplit-mediscan.html: 스크립트·자료·광고를 모두 이 Pages 주소에서 받음)를 만들고,
# 예전 주소(docs/index.html)는 lamplit 으로 넘깁니다. lamplit 저장소의 tools/sync_mediscan.py 가 이 파일을 복사합니다.
P = "https://jeremiah-84.github.io/drug-adr/"
lam = web
for a, b in ((re.search(r'<link rel="manifest"[^\n]*\n', lam).group(0), ''),
             ('<script>if("serviceWorker" in navigator)navigator.serviceWorker.register("sw.js").catch(()=>{})</script>\n', ''),
             ('<script src="config.js"></script>', '<script>window.ADR_CONFIG=' + json.dumps({"mode": "web", "remote": "", "data": P + "data/", "vendor": P, "ad": P + "ad.html?theme=light&from=mediscan"}) + ';</script>'),
             ('<script src="i18n.js"></script>', f'<script src="{P}i18n.js"></script>'),
             ('<script src="app.js"></script>', f'<script src="{P}app.js"></script>'),
             ('<title>메디스캔 프로 (MediScan Pro)</title>', '<title>메디스캔 프로 | 램플릿</title>\n<link rel="canonical" href="https://lamplit.kr/pro/mediscan/">')):
    assert lam.count(a) == 1, a
    lam = lam.replace(a, b)
open(os.path.join(root, "docs", "lamplit-mediscan.html"), "w", encoding="utf-8").write(lam)
open(os.path.join(root, "docs", "index.html"), "w", encoding="utf-8").write(
    '<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>메디스캔 프로 웹 버전이 옮겼어요</title>'
    '<meta name="robots" content="noindex"><link rel="canonical" href="https://lamplit.kr/pro/mediscan/">'
    '<script>location.replace("https://lamplit.kr/pro/mediscan/"+location.search+location.hash)</script>'
    '<meta http-equiv="refresh" content="0;url=https://lamplit.kr/pro/mediscan/"></head>'
    '<body style="font:18px/1.6 -apple-system,\'Apple SD Gothic Neo\',\'Malgun Gothic\',sans-serif;color:#23201c;max-width:640px;margin:48px auto;padding:0 20px">'
    '<p>메디스캔 프로 웹 버전은 <a href="https://lamplit.kr/pro/mediscan/">lamplit.kr/pro/mediscan/</a>으로 옮겼어요.</p></body></html>\n')
for f in ("app.js", "i18n.js"): shutil.copy(os.path.join(root, "app", f), os.path.join(root, "docs", f))
open(os.path.join(root, "docs", "config.js"), "w").write("window.ADR_CONFIG=" + json.dumps({"mode": "web", "remote": ""}) + ";\n")
z = os.path.join(root, "dist", "drug-adr-extension.zip")
with zipfile.ZipFile(z, "w", zipfile.ZIP_DEFLATED) as zf:
    for base, _, files in os.walk(dist):
        for f in files:
            p = os.path.join(base, f); zf.write(p, os.path.relpath(p, os.path.dirname(dist)))
print("만듦:", dist, z)
