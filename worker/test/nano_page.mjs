/* 크롬 내장 AI(Gemini Nano)를 본인 PC에서 시험하는 한 장짜리 페이지를 만듦. 실행: node test/nano_page.mjs 만들파일.html */
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { CASES } from "./cases.mjs";
const W = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), DATA = path.join(W, "..", "docs", "data", "crit");
const need = [...new Set(CASES.flatMap(c => c[2]))].map(k => ({ k, ...JSON.parse(fs.readFileSync(path.join(DATA, k.slice(0, 6) + ".json")))[k] }));
const js = buildSync({ stdin: { contents: 'import { z } from "zod"; import { SYSTEM, Verdict, buildUser, checkQuotes } from "./src/judge"; import { parseFree } from "./src/free"; window.J = { SYSTEM, SCHEMA: z.toJSONSchema(Verdict), buildUser, checkQuotes, parseFree };', resolveDir: W, loader: "ts" }, bundle: true, minify: true, format: "iife", write: false, logLevel: "error" }).outputFiles[0].text;
const safe = s => s.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");
const app = fs.readFileSync(path.join(W, "test", "nano_app.js"), "utf8");
fs.writeFileSync(process.argv[2], `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>크롬 내장 AI 급여 판정 시험</title><style>
body{font:16px/1.6 system-ui,"Malgun Gothic",sans-serif;max-width:760px;margin:0 auto;padding:24px 16px;color:#22211d;background:#fffefa}h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;margin:28px 0 8px}
button{font:inherit;padding:10px 18px;border:1px solid #22211d;background:#22211d;color:#fff;border-radius:4px;cursor:pointer}button.g{background:#fff;color:#22211d}button:disabled{opacity:.45;cursor:default}
li{margin:4px 0}.b{border:1px solid #d9d4c5;border-radius:4px;padding:12px 14px;margin:12px 0;background:#fff}.h{color:#6a675e;font-size:14px}.ok{color:#1c6b3c;font-weight:600}.no{color:#a2341f;font-weight:600}details{border-top:1px solid #e6e1d3;padding:8px 0}pre{white-space:pre-wrap;font-size:13px;margin:6px 0}</style></head><body>
<h1>크롬 내장 AI 급여 판정 시험</h1><p class="h">지어낸 환자 ${CASES.length}명으로 시험합니다. AI는 이 PC 안에서만 돌고, 내용은 밖으로 나가지 않습니다. 실제 환자 정보는 넣지 않습니다.</p>
<h2>1. 이 PC에서 되는지</h2><ul id="chk"></ul>
<h2>2. 시험</h2><button id="go" disabled>시험 시작</button> <button id="stop" class="g" hidden>멈추기</button><div class="b" id="st" aria-live="polite">확인하는 중…</div>
<h2>3. 결과</h2><div id="sum" class="h">아직 없습니다.</div><div id="out"></div><p><button id="copy" class="g" disabled>결과 복사</button> <span class="h" id="cm"></span></p>
<script>${safe(js)}</script><script>const CASES=${safe(JSON.stringify(CASES))},CRIT=${safe(JSON.stringify(need))};
${safe(app)}</script></body></html>`);
console.log("만듦:", process.argv[2]);
