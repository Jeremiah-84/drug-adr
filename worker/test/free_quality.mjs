/* 무료 모델의 실제 답 비교. Workers AI를 REST로 부르므로 하루 무료 한도(Neurons)를 씀.
   실행: CLOUDFLARE_ACCOUNT_ID=… CLOUDFLARE_API_TOKEN=…(Workers AI 권한) node test/free_quality.mjs [변형 이름…]
   환자는 모두 지어낸 예시이고, 기대 답은 기준 원문의 숫자·조건만으로 정해지는 것만 골랐음 */
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
const W = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), DATA = path.join(W, "..", "docs", "data", "crit");
const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "fq-")), "m.mjs");
buildSync({ stdin: { contents: 'export * from "./src/free"; export { buildUser, checkQuotes, earlyVerdict } from "./src/judge";', resolveDir: W, loader: "ts" }, bundle: true, format: "esm", platform: "node", outfile: out, logLevel: "error" });
const { askFree, parseFree, stripFence, buildUser, checkQuotes, earlyVerdict } = await import(out);

const VARIANTS = {   // 이름: [모델, 바꿀 설정, 입력·출력 100만 토큰당 Neurons]
  "gemma-think": ["@cf/google/gemma-4-26b-a4b-it", {}, 9091, 27273],
  "gemma-fast": ["@cf/google/gemma-4-26b-a4b-it", { chat_template_kwargs: { enable_thinking: false } }, 9091, 27273],
  "gpt-oss-120b": ["@cf/openai/gpt-oss-120b", { chat_template_kwargs: undefined, reasoning_effort: "medium" }, 31818, 68182],
  "solar-pro-4": ["solar-pro-4", { chat_template_kwargs: undefined, max_completion_tokens: undefined, max_tokens: 8000, reasoning_effort: "medium" }, 0, 0, "https://api.upstage.ai/v1/chat/completions"],   // 업스테이지 (UPSTAGE_API_KEY)
};
const DON = "20250501_2_0003", DXA = "20231229_6_0031", LIP = "20140301_1_0004", PRE = "20190901_6_0013", NCT = "20231229_6_0018";
const CASES = [
  ["도네페질 충족", "high", [DON], { test: "도네페질 5mg 경구", dx: "알츠하이머 치매 (경증)", results: "MMSE 20점, CDR 1", age: "65세 이상", sex: "여" }],
  ["도네페질 점수 초과", "risk", [DON], { test: "도네페질 5mg 새로 시작", dx: "경도인지장애", results: "MMSE 28점, CDR 0.5, GDS 2", age: "65세 이상", sex: "남" }],
  ["도네페질 검사 없음", "unclear", [DON], { test: "도네페질 5mg", dx: "알츠하이머 치매", sx: "1년 전부터 기억력 저하", age: "65세 이상", sex: "여" }],
  ["골밀도 간격 부족", "risk", [DXA], { test: "골밀도검사(DXA) 추적", dx: "폐경 후 상태", prior: "5개월 전 골밀도검사 정상 (T-score -0.5)", age: "65세 이상", sex: "여", extra: "68세. 스테로이드 복용 없음, 부갑상선 질환 없음, 골절 없음" }],
  ["골밀도 남 72세", "high", [DXA], { test: "골밀도검사(DXA) 중심골", dx: "골다공증 의심", prior: "골밀도검사 받은 적 없음", age: "65세 이상", sex: "남", extra: "72세" }],
  ["스타틴 위험요인 3", "high", [LIP], { test: "로수바스타틴 10mg", dx: "순수 고콜레스테롤혈증, 고혈압", sx: "현재 흡연, 고혈압약 복용 중", results: "LDL-C 142 mg/dL, HDL-C 45, TG 130", sex: "남", extra: "52세" }],
  ["스타틴 위험요인 0", "risk", [LIP], { test: "로수바스타틴 10mg 새로 시작", dx: "고콜레스테롤혈증", sx: "흡연 안 함, 고혈압·당뇨·심혈관질환·가족력 없음", results: "LDL-C 135 mg/dL, HDL-C 55, TG 110", sex: "여", extra: "45세" }],
  ["프레가발린 병용", "risk", [PRE], { test: "프레가발린 75mg", dx: "당뇨병성 말초 신경병증성 통증", prior: "둘록세틴 60mg 복용 중이며 계속 함께 쓸 예정", age: "40~64세", sex: "남" }],
  ["신경인지 57세", "risk", [NCT], { test: "신경인지기능검사(종합검사)", dx: "경도인지장애", results: "MMSE 26점, CDR 0.5", prior: "없음", age: "40~64세", sex: "여", extra: "57세" }],
];
const crit = k => ({ k, ...JSON.parse(fs.readFileSync(path.join(DATA, k.slice(0, 6) + ".json")))[k] });
const acc = process.env.CLOUDFLARE_ACCOUNT_ID, tok = process.env.CLOUDFLARE_API_TOKEN;

async function one(name, [label, want, keys, patient]) {
  const [model, patch, inN, outN, url] = VARIANTS[name], crits = keys.map(crit), t0 = Date.now(), r = { name, label, want };
  let usage;
  const ai = { async run(_m, input, { signal }) {
    const res = await fetch(url || `https://api.cloudflare.com/client/v4/accounts/${acc}/ai/run/${model}`, { method: "POST", signal,
      headers: { authorization: `Bearer ${url ? process.env.UPSTAGE_API_KEY : tok}`, "content-type": "application/json" }, body: JSON.stringify({ ...(url ? { model } : {}), ...input, ...patch, stream_options: { include_usage: true } }) });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
    const [a, b] = res.body.tee();
    usage = new Response(b).text().then(t => { r.head = t.slice(0, 400); const m = [...t.matchAll(/"prompt_tokens":(\d+).*?"completion_tokens":(\d+)/g)].at(-1); return m && [+m[1], +m[2]]; }).catch(() => null);
    return a;
  } };
  try {
    const text = await askFree(ai, buildUser(crits, patient), AbortSignal.timeout(150_000), s => { if (!r.early && earlyVerdict(stripFence(s))) r.early = Date.now() - t0; });
    r.ms = Date.now() - t0; r.text = text; const u = await usage;
    if (u) { r.tokens = u; r.neurons = Math.round((u[0] * inN + u[1] * outN) / 1e6); }
    const v = text && parseFree(text);
    if (!v) r.error = text === null ? "길이 초과" : "형식 틀림";
    else { r.got = v.verdict; r.quotes = checkQuotes(v, crits).map(b => b.verified); r.answer = v; }
  } catch (e) { r.ms = Date.now() - t0; r.error = String(e.message).slice(0, 400); }
  return r;
}
const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(VARIANTS).filter(n => (n.startsWith("solar") ? process.env.UPSTAGE_API_KEY : tok));
const all = [];
for (const n of [...names]) {   // 먼저 한 건씩: 권한이 없는 곳은 빼고 진행
  const p = await one(n, CASES[0]);
  if (/HTTP 40[0-4]/.test(p.error || "")) { console.log("못 부름:", n, p.error); names.splice(names.indexOf(n), 1); process.exitCode = 2; } else all.push(p);
}
await Promise.all(names.map(async n => {
  const q = CASES.slice(1);
  await Promise.all([0, 1, 2].map(async () => { while (q.length) all.push(await one(n, q.shift())); }));
}));
for (const n of names) {
  const R = all.filter(r => r.name === n); console.log(`\n## ${n}  맞음 ${R.filter(r => r.got === r.want).length}/${R.length}  평균 ${Math.round(R.reduce((s, r) => s + r.ms, 0) / R.length / 100) / 10}초  Neurons ${R.reduce((s, r) => s + (r.neurons || 0), 0)}`);
  for (const r of R) console.log(`${r.got === r.want ? "O" : "X"} ${r.label}: 기대 ${r.want} / 답 ${r.got || r.error} · 결론 ${r.early ?? "-"}ms 전체 ${r.ms}ms · 인용 ${r.quotes?.filter(Boolean).length ?? 0}/${r.quotes?.length ?? 0} · 토큰 ${r.tokens ?? "-"} · ${r.neurons ?? "-"}N`);
}
console.log("\n=== 전체 답\n" + all.map(r => JSON.stringify({ n: r.name, c: r.label, a: r.answer, e: r.error, raw: r.answer ? undefined : (r.text || r.head) })).join("\n"));
