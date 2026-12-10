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

# 확장 프로그램
dist = os.path.join(root, "dist", "criteria-extension")
shutil.rmtree(dist, ignore_errors=True)
shutil.copytree(os.path.join(src, "extension"), dist)
open(os.path.join(dist, "page.html"), "w", encoding="utf-8").write(page)
shutil.copy(os.path.join(src, "criteria.js"), dist)
os.makedirs(os.path.join(dist, "data"))
shutil.copy(os.path.join(root, "docs", "data", "criteria.json"), os.path.join(dist, "data"))
open(os.path.join(dist, "config.js"), "w").write("window.ADR_CONFIG=" + json.dumps({"mode": "ext", "remote": REMOTE, "ai": AI_URL}) + ";\n")
msgs = {
    "ko": {"extName": f"{NAME} - 검사 급여기준 검색", "extShortName": NAME,
           "extDesc": "검사의 건강보험 급여기준을 바로 찾습니다. 심평원 보험인정기준(고시·심사지침) 원문을 고시 번호와 함께 보여 줍니다.",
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
z = os.path.join(root, "dist", "criteria-extension-store.zip")   # manifest.json 이 zip 맨 위에 오도록 폴더 안 내용만 담음
with zipfile.ZipFile(z, "w", zipfile.ZIP_DEFLATED) as zf:
    for base, _, files in os.walk(dist):
        for f in files:
            p = os.path.join(base, f); zf.write(p, os.path.relpath(p, dist))

# 웹 (docs/criteria/), 자료는 약 자료와 같은 docs/data 를 씀
web = os.path.join(root, "docs", "criteria")
os.makedirs(web, exist_ok=True)
open(os.path.join(web, "index.html"), "w", encoding="utf-8").write(page)
shutil.copy(os.path.join(src, "criteria.js"), web)
open(os.path.join(web, "config.js"), "w").write("window.ADR_CONFIG=" + json.dumps({"mode": "web", "remote": "", "dataPath": "../data/", "ai": AI_URL}) + ";\n")
# 예전 주소(docs/criteria.html)로 들어와도 새 페이지로
open(os.path.join(root, "docs", "criteria.html"), "w", encoding="utf-8").write('<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=criteria/"><link rel="canonical" href="criteria/"><a href="criteria/">검사 급여기준 검색으로 이동</a>\n')
print("만듦:", dist, z, web)
