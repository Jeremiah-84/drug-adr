"""급여 조건 체크 시안 화면을 한 파일로 만듦.  사용법: python3 criteria/check/build.py 나올파일.html"""
import json, os, re, subprocess, sys
here = os.path.dirname(os.path.abspath(__file__))
rd = lambda *p: open(os.path.join(here, *p), encoding="utf-8").read()
data = json.loads(rd("..", "..", "docs", "data", "criteria.json"))
extra = json.loads(rd("src_extra.json"))
keys = json.loads(subprocess.check_output(["node", "-p", "JSON.stringify([...new Set(require('%s').T.flatMap(t=>t.src))])" % os.path.join(here, "rules.js")]))
by = {i["k"]: i for i in data["items"]}
src = {k: {"t": by[k]["t"], "b": by[k]["b"], "x": extra.get(k, by[k]["x"])} for k in keys}
page = rd("page.src.html").replace("{{V}}", data["v"]).replace("/*RULES*/", rd("rules.js")).replace("/*SRC*/null", json.dumps(src, ensure_ascii=False).replace("</", "<\\/"))
open(sys.argv[1], "w", encoding="utf-8").write(page)
print("만듦:", sys.argv[1], len(page))
