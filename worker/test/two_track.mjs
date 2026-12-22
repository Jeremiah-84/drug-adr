/* 두 갈래 판정 시험: 가짜 Workers AI 와 가짜 Anthropic 서버로 돌림 (실제 AI는 부르지 않음)
   실행: cd worker && npm ci && node test/two_track.mjs */
import http from "node:http"; import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
const W = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), DATA = path.join(W, "..", "docs", "data", "crit");
const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "tt-")), "w.mjs");
buildSync({ entryPoints: [path.join(W, "src/index.ts")], bundle: true, format: "esm", platform: "node", outfile: out, logLevel: "error" });

const f = fs.readdirSync(DATA).filter(x => /^20/.test(x)).sort().at(-1), shard = JSON.parse(fs.readFileSync(path.join(DATA, f)));
const key = Object.keys(shard)[0], quote = shard[key].x.trim().slice(0, 40);
const good = { verdict: "unclear", summary: '요약 "따옴표" 포함 문장.', reasons: ["이유"], conditions: [{ text: "조건", status: "unknown", now: "확인" }], ways: ["길"], basis: [{ key, quote, meaning: "뜻" }], chart_note: "[ ]", cautions: [] };
const ans = JSON.stringify(good);

let claude = "ok", claudeCalls = 0, claudeKey = "";
const srv = http.createServer((q, s) => {
  if (q.url.startsWith("/data/crit/")) return fs.createReadStream(path.join(DATA, path.basename(q.url))).on("error", () => { s.writeHead(404); s.end(); }).pipe(s);
  q.resume(); q.on("end", () => {
    claudeCalls++; claudeKey = (q.headers.authorization || "").replace("Bearer ", "") || q.headers["x-api-key"];
    const bad = (c, t, m) => { s.writeHead(c, { "content-type": "application/json", "x-should-retry": "false" }); s.end(JSON.stringify({ type: "error", error: { type: t, message: m } })); };
    if (claude === "auth") return bad(401, "authentication_error", "x");
    if (claude === "credit") return bad(400, "invalid_request_error", "Your credit balance is too low");
    s.writeHead(200, { "content-type": "text/event-stream" });
    const e = (t, d) => s.write(`event: ${t}\ndata: ${JSON.stringify({ type: t, ...d })}\n\n`);
    e("message_start", { message: { id: "m", type: "message", role: "assistant", model: "claude-opus-5-5", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
    e("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
    for (let i = 0; i < ans.length; i += 9) e("content_block_delta", { index: 0, delta: { type: "text_delta", text: ans.slice(i, i + 9) } });
    e("content_block_stop", { index: 0 }); e("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 9 } }); e("message_stop", {}); s.end();
  });
});
await new Promise(r => srv.listen(0, "127.0.0.1", r));
const B = `http://127.0.0.1:${srv.address().port}`;
process.env.ANTHROPIC_BASE_URL = B; process.env.NO_PROXY = process.env.no_proxy = "*";
const w = (await import(out)).default;

let freeText = ans, freeErr = null, freeEnd = "stop", shape = "openai", freeCalls = 0, cancelled = false, lastInput;
const AI = { async run(model, input) {
  freeCalls++; lastInput = { model, ...input }; if (freeErr) throw new Error(freeErr);
  const enc = new TextEncoder(), parts = []; const line = o => `data: ${JSON.stringify(o)}\n\n`;
  if (shape === "openai") parts.push(line({ choices: [{ delta: { reasoning_content: '생각 {"verdict":"high","summary":"초안"}' } }] }));
  for (let i = 0; i < freeText.length; i += 9) { const t = freeText.slice(i, i + 9); parts.push(line(shape === "openai" ? { choices: [{ delta: { content: t } }] } : { response: t })); }
  if (shape === "openai") parts.push(line({ choices: [{ delta: {}, finish_reason: freeEnd }] }));
  parts.push("data: [DONE]\n\n");
  const all = enc.encode(parts.join("")); let at = 0;   // 한글 중간에서도 잘리게 50바이트씩
  return new ReadableStream({ async pull(c) { if (at >= all.length) return c.close(); await new Promise(r => setTimeout(r, 1)); c.enqueue(all.slice(at, at += 50)); }, cancel() { cancelled = true; } });
} };
const kv = () => { const m = new Map(); return { m, get: async k => m.get(k) ?? null, put: async (k, v) => void m.set(k, v) }; };
let env = { AI, CRITERIA_BASE: B + "/data/", ALLOWED_ORIGINS: "https://lamplit.kr", ANTHROPIC_API_KEY: "server-key-must-not-be-used" };
const call = (stream, { own, dx = "R51 두통", ip = "1.1.1.1" } = {}) => w.fetch(new Request("http://x/judge", { method: "POST",
  headers: { Origin: "https://lamplit.kr", "content-type": "application/json", "CF-Connecting-IP": ip, ...(own ? { "x-user-key": own } : {}) },
  body: JSON.stringify({ keys: [key], patient: { dx }, ...(stream ? { stream: true } : {}) }) }), env);
const lines = async r => (await r.text()).trim().split("\n").map(x => JSON.parse(x));
const ok = (n, c) => { console.log(c ? "PASS" : "FAIL", n); if (!c) process.exitCode = 1; };

let L = await lines(await call(true)), d = L.at(-1).done;
ok("무료: start → early → done 순서", L.map(o => Object.keys(o)[0]).join() === "start,early,done");
ok("무료: 생각 과정의 초안이 아니라 답의 결론을 먼저 보냄", L[1].early.verdict === "unclear" && L[1].early.summary === good.summary);
ok("무료: track·인용 확인·이유·조건·길", d.track === "free" && d.basis[0].verified && d.reasons.length === 1 && d.conditions.length === 1 && d.ways.length === 1 && d.missing.length === 1);
ok("무료: Claude(서버 키)를 부르지 않음", claudeCalls === 0 && freeCalls === 1);
ok("무료: 생각 끔, 이어 받기, 형식 안내", lastInput.stream && lastInput.chat_template_kwargs.enable_thinking === false && lastInput.messages[0].content.includes('"conditions"'));
freeText = "검토:\n1. 해당 항목 확인\n" + JSON.stringify({ ...good, summary: "기준 SYM 160", basis: [{ key: key + "_가_1", quote, meaning: "뜻" }, { text: quote, meaning: "뜻" }] }).replace("SYM", "\\ge");
L = await lines(await call(true)); d = L.at(-1).done;
ok("무료: 앞의 검토 메모는 빼고 결론을 먼저 보냄", L[1].early?.verdict === "unclear" && d?.verdict === "unclear" && !JSON.stringify(L).includes("해당 항목 확인"));
ok("무료: 근거 key가 틀리거나 빠져도 원문에서 찾아 바로잡음", d?.basis.length === 2 && d.basis.every(b => b.verified && b.key === key));
freeText = ans; freeCalls = 1;
let r = await call(false), j = await r.json(); ok("무료: 예전 화면은 JSON 한 덩어리", r.status === 200 && j.verdict === "unclear" && j.missing.length === 1);
shape = "old"; ok("무료: {response} 형식 조각도 읽음", (await lines(await call(true))).at(-1).done?.verdict === "unclear"); shape = "openai";
freeText = "```json\n" + ans + "\n```"; L = await lines(await call(true)); ok("무료: 코드 블록으로 감싸도 읽음", !!L[1].early && !!L.at(-1).done);
freeText = JSON.stringify({ verdict: "risk", summary: "요약", basis: [{ key, quote: "원문에 없는 문장", meaning: "" }], conditions: [{ text: "x", status: "모름" }] });
d = (await lines(await call(true))).at(-1).done; ok("무료: 빠지거나 틀린 칸은 비우고, 가짜 인용은 표시", d?.conditions.length === 0 && d.ways.length === 0 && d.basis[0].verified === false);
freeText = "죄송하지만 판정할 수 없습니다."; r = await call(false); ok("무료: 형식이 틀리면 오류", r.status === 502 && (await r.json()).error.includes("형식"));
freeText = ans; freeEnd = "length"; ok("무료: 길이 초과면 오류", (await lines(await call(true))).at(-1).error?.includes("끊겼")); freeEnd = "stop";
freeErr = "3036: You have used up your daily free allocation of 10,000 neurons."; r = await call(false); j = await r.json();
ok("무료: 하루 한도 안내(오전 9시·본인 키)", r.status === 429 && j.error.includes("오전 9시") && j.error.includes("본인 API 키"));
freeErr = "3040: Capacity temporarily exceeded"; ok("무료: 몰림 안내", (await (await call(false)).json()).error.includes("몰렸")); freeErr = null;
ok("무료 오류 때도 Claude로 넘어가지 않음", claudeCalls === 0);

let n = freeCalls; L = await lines(await call(true, { own: "sk-ant-mine" }));
ok("본인 키: 그 키로 Claude, 무료 모델은 안 부름", L.at(-1).done?.track === "own" && !!L[1].early && claudeKey === "sk-ant-mine" && freeCalls === n);
claude = "auth"; ok("본인 키: 틀린 키 안내", (await (await call(false, { own: "bad" })).json()).error.includes("맞지 않"));
claude = "credit"; ok("본인 키: 잔액 부족 안내", (await (await call(false, { own: "k" })).json()).error.includes("잔액")); claude = "ok";
ok("본인 키 오류 때 무료로 몰래 바뀌지 않음", freeCalls === n);

env = { ...env, KV: kv(), DAILY_LIMIT: "2", DAILY_TOTAL: "3" };
const st = []; for (const ip of ["9.9.9.9", "9.9.9.9", "9.9.9.9", "8.8.8.8", "7.7.7.7"]) st.push((await call(false, { ip })).status);
ok("하루 횟수: IP당 2, 전체 3에서 막힘", st.join() === "200,200,429,200,429");
ok("하루 횟수: IP 원래 값은 저장하지 않음", ![...env.KV.m.keys()].some(k => k.includes("9.9.9")));
ok("하루 횟수: 본인 키는 세지 않음", (await call(false, { own: "k", ip: "9.9.9.9" })).status === 200);
env.KV = { get: async () => { throw new Error("kv"); } }; ok("저장소가 고장 나도 판정은 됨", (await call(false)).status === 200);
delete env.KV;
r = await call(true, { dx: "이름: 홍길동" }); ok("개인정보는 막힘", r.status === 400);
cancelled = false; r = await call(true); const rd = r.body.getReader(); await rd.read(); await new Promise(r => setTimeout(r, 20)); await rd.cancel(); await new Promise(r => setTimeout(r, 100));
ok("화면을 닫으면 무료 모델 호출도 멈춤", cancelled);
process.exit();
