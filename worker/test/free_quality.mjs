/* 무료 모델의 실제 답 비교. Workers AI를 REST로 부르므로 하루 무료 한도(Neurons)를 씀.
   실행: CLOUDFLARE_ACCOUNT_ID=… CLOUDFLARE_API_TOKEN=…(Workers AI 권한) node test/free_quality.mjs [변형 이름…]
   환자는 모두 지어낸 예시이고, 기대 답은 기준 원문의 숫자·조건만으로 정해지는 것만 골랐음 */
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { CASES as TUNED, HELD_OUT } from "./cases.mjs";
const W = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), DATA = path.join(W, "..", "docs", "data", "crit");
const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "fq-")), "m.mjs");
buildSync({ stdin: { contents: 'export * from "./src/free"; export { buildUser, checkQuotes, earlyVerdict } from "./src/judge";', resolveDir: W, loader: "ts" }, bundle: true, format: "esm", platform: "node", outfile: out, logLevel: "error" });
const { askFree, parseFree, stripFence, buildUser, checkQuotes, earlyVerdict } = await import(out);

const args = process.argv.slice(2).filter(a => a !== "--held-out"), CASES = args.length < process.argv.length - 2 ? HELD_OUT : TUNED;   // --held-out: 확인용 예시로
const VARIANTS = {   // 이름: [모델, 바꿀 설정, 입력·출력 100만 토큰당 Neurons]
  "gemma-think": ["@cf/google/gemma-4-26b-a4b-it", { chat_template_kwargs: { enable_thinking: true }, max_completion_tokens: 8000 }, 9091, 27273],
  "gemma-fast": ["@cf/google/gemma-4-26b-a4b-it", {}, 9091, 27273],
  "gpt-oss-120b": ["@cf/openai/gpt-oss-120b", { chat_template_kwargs: undefined, max_completion_tokens: 8000, reasoning_effort: "medium" }, 31818, 68182],
  "solar-pro-4": ["solar-pro-4", { chat_template_kwargs: undefined, max_completion_tokens: undefined, max_tokens: 8000, reasoning_effort: "medium" }, 0, 0, "https://api.upstage.ai/v1/chat/completions"],   // 업스테이지 (UPSTAGE_API_KEY)
};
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
const names = args.length ? args : Object.keys(VARIANTS).filter(n => (n.startsWith("solar") ? process.env.UPSTAGE_API_KEY : tok));
const all = [];
for (const n of [...names]) {   // 먼저 한 건씩: 권한이 없는 곳은 빼고 진행
  const p = await one(n, CASES[0]);
  if (/HTTP 40[0-4]/.test(p.error || "")) { console.log("못 부름:", n, p.error); names.splice(names.indexOf(n), 1); process.exitCode = 2; } else all.push(p);
}
await Promise.all(names.map(async n => {
  const q = CASES.slice(1);
  await Promise.all([0, 1, 2, 3, 4].map(async () => { while (q.length) all.push(await one(n, q.shift())); }));
}));
for (const n of names) {
  const R = all.filter(r => r.name === n); console.log(`\n## ${n}  맞음 ${R.filter(r => r.got === r.want).length}/${R.length}  평균 ${Math.round(R.reduce((s, r) => s + r.ms, 0) / R.length / 100) / 10}초  Neurons ${R.reduce((s, r) => s + (r.neurons || 0), 0)}`);
  for (const r of R) console.log(`${r.got === r.want ? "O" : "X"} ${r.label}: 기대 ${r.want} / 답 ${r.got || r.error} · 결론 ${r.early ?? "-"}ms 전체 ${r.ms}ms · 인용 ${r.quotes?.filter(Boolean).length ?? 0}/${r.quotes?.length ?? 0} · 토큰 ${r.tokens ?? "-"} · ${r.neurons ?? "-"}N`);
}
console.log("\n=== 전체 답\n" + all.map(r => JSON.stringify({ n: r.name, c: r.label, a: r.answer, e: r.error, raw: r.answer ? undefined : (r.text || r.head) })).join("\n"));
