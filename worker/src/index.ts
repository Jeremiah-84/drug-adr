/* 메디스캔 프로 급여체크 — AI 삭감 위험 판정 중계 서버 (Cloudflare Worker)
   - 두 갈래: 본인 Anthropic API 키(x-user-key)를 보낸 사람은 그 키로 Claude, 나머지는 Cloudflare 무료 모델(free.ts).
     서버는 자기 Anthropic 키를 갖지 않음 → 다른 사람이 쓴 요금이 운영자에게 청구되지 않음.
   - 브라우저는 기준 key와 환자 상태만 보냄. 기준 원문은 서버가 공개 자료(data/crit/*.json)에서 직접 꺼냄
     → 이 서버를 아무 질문이나 하는 AI 창구로 쓸 수 없음.
   - 요청 내용(환자 상태)은 기록하지 않음. */
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { MODEL, SYSTEM, FIELDS, Verdict, buildUser, checkQuotes, earlyVerdict, findPII, missingOf, type Crit, type Patient, type VerdictT } from "./judge";
import { FREE_NAME, askFree, isBusy, isQuota, parseFree, stripFence, type FreeAI } from "./free";

export interface Env {
  AI: FreeAI;                    // Cloudflare Workers AI (무료 판정)
  CRITERIA_BASE: string;         // 공개 기준 자료 폴더 주소 (끝에 /)
  ALLOWED_ORIGINS: string;       // 쉼표로 구분. chrome-extension:// 은 항상 허용
  DAILY_LIMIT?: string;          // IP당 하루 무료 판정 횟수
  DAILY_TOTAL?: string;          // 전체 하루 무료 판정 횟수
  MOCK?: string;                 // "1"이면 AI를 부르지 않고 예시 답 (화면 시험용)
  RL?: { limit(o: { key: string }): Promise<{ success: boolean }> };   // 분당 횟수 제한
  KV?: KVNamespace;              // 하루 횟수 세기
}

const MAX_KEYS = 5;
const SHARDS = new Map<string, { at: number; m: Record<string, Omit<Crit, "k">> }>();

/* 기준 원문은 공개 자료의 작은 조각(data/crit/<게시 연월>.json)에서 꺼냄. 무료 요금제 CPU 시간 안에 들도록 큰 파일은 안 읽음 */
async function lookup(env: Env, keys: string[]): Promise<Crit[]> {
  const out: Crit[] = [];
  await Promise.all([...new Set(keys.map(k => k.slice(0, 6)))].map(async ym => {
    if (!/^\d{6}$/.test(ym)) return;
    let sh = SHARDS.get(ym);
    if (!sh || Date.now() - sh.at > 6 * 3600e3) {
      const r = await fetch(`${env.CRITERIA_BASE}crit/${ym}.json`, { cf: { cacheTtl: 3600, cacheEverything: true } } as RequestInit);
      if (r.status === 404) return;
      if (!r.ok) throw new Error("criteria " + r.status);
      sh = { at: Date.now(), m: await r.json() };
      SHARDS.set(ym, sh);
    }
    for (const k of keys) if (k.startsWith(ym) && sh.m[k]) out.push({ k, ...sh.m[k] } as Crit);
  }));
  return keys.map(k => out.find(c => c.k === k)).filter((c): c is Crit => !!c);
}

function cors(origin: string, env: Env): Record<string, string> | null {
  const ok = origin.startsWith("chrome-extension://") || origin.startsWith("extension://")
    || env.ALLOWED_ORIGINS.split(",").map(s => s.trim()).includes(origin);
  if (!ok) return null;
  return {
    "Access-Control-Allow-Origin": origin, "Vary": "Origin",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type, x-user-key",
    "Access-Control-Max-Age": "86400",
  };
}
const json = (body: unknown, status: number, h: Record<string, string>) =>
  new Response(JSON.stringify(body), { status, headers: { ...h, "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

type Send = (part: Record<string, unknown>) => void;
type Result = { body: Record<string, unknown>; status: number };
/* 한 줄에 JSON 하나씩 보냄(NDJSON): {early:…} 결론 먼저 → {done:…} 전체 답 또는 {error:…}.
   예전 화면·확장은 stream 을 보내지 않으므로 지금처럼 JSON 한 덩어리를 받음 */
function ndjson(run: (send: Send) => Promise<Result>, h: Record<string, string>, abort: () => void): Response {
  const enc = new TextEncoder();
  let open = true;
  const body = new ReadableStream<Uint8Array>({
    async start(c) {
      const send: Send = o => { if (open) c.enqueue(enc.encode(JSON.stringify(o) + "\n")); };
      send({ start: true });
      const r = await run(send);
      send(r.status === 200 ? { done: r.body } : r.body);
      if (open) { open = false; c.close(); }
    },
    cancel() { open = false; abort(); },   // 화면을 닫거나 취소하면 AI 호출도 멈춤
  });
  return new Response(body, { status: 200, headers: { ...h, "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } });
}

const FULL = "오늘 무료 판정 한도를 모두 썼습니다. 무료 한도는 전체 이용자가 함께 쓰며 매일 오전 9시에 다시 채워집니다. 급하면 아래 설정에 본인 API 키를 넣어 주세요.";
/* 무료 판정 횟수. 날짜는 Cloudflare 한도와 같이 UTC 0시(한국 오전 9시)에 바뀜. IP는 그대로 두지 않고 날짜와 섞은 해시로만 저장.
   저장소에 문제가 있으면 세지 않고 통과시킴 (Cloudflare 자체 한도가 뒤에서 막음) */
async function countDay(env: Env, ip: string): Promise<string | null> {
  if (!env.KV) return null;
  try {
    const day = new Date().toISOString().slice(0, 10);
    const lim = +(env.DAILY_LIMIT || 20), tot = +(env.DAILY_TOTAL || 150);
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${day}|${ip}`));
    const ik = `ip:${day}:${[...new Uint8Array(hash)].slice(0, 12).map(x => x.toString(16).padStart(2, "0")).join("")}`, ak = `all:${day}`;
    const [a, b] = await Promise.all([env.KV.get(ik), env.KV.get(ak)]);
    if (+(a || 0) >= lim) return `오늘 이 인터넷 주소(같은 병원은 보통 하나로 셈)에서 쓸 수 있는 무료 판정 ${lim}회를 다 썼습니다. 매일 오전 9시에 다시 채워집니다. 급하면 아래 설정에 본인 API 키를 넣어 주세요.`;
    if (+(b || 0) >= tot) return FULL;
    await Promise.all([
      env.KV.put(ik, String(+(a || 0) + 1), { expirationTtl: 172800 }),
      env.KV.put(ak, String(+(b || 0) + 1), { expirationTtl: 172800 }),
    ]);
  } catch { /* 통과 */ }
  return null;
}

const MOCK_ANSWER = (crits: Crit[]): VerdictT => ({
  verdict: "unclear",
  summary: "시험용 예시 답입니다. 실제 AI 판정이 아닙니다.",
  basis: crits.slice(0, 1).map(c => ({ key: c.k, quote: c.x.split(/\n|(?<=다\.)\s/)[0].trim().slice(0, 120), meaning: "예시 설명" })),
  reasons: ["예시: 두통이 언제 시작됐는지 입력에 없어 원문의 조건에 맞는지 알 수 없습니다."],
  conditions: [
    { text: "예시: 신경학적 이상 소견", status: "met", now: "왼쪽 근력 저하" },
    { text: "예시: 이전 검사 날짜", status: "unknown", now: "마지막 검사 날짜를 확인하세요" },
    { text: "예시: 인정 상병", status: "unmet", now: "입력된 상병은 목록에 없음" },
  ],
  ways: ["예시: 환자가 실제로 신경학적 이상을 보이고 마지막 검사 뒤 정해진 기간이 지났다면"],
  chart_note: "예시: [증상 시작일] 부터 지속되는 …", cautions: ["예시 주의점"],
});

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const h = cors(req.headers.get("Origin") || "", env);
    if (!h) return new Response("forbidden", { status: 403 });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
    const url = new URL(req.url);
    if (req.method !== "POST" || url.pathname !== "/judge") return json({ error: "없는 주소입니다." }, 404, h);

    let body: { keys?: unknown; patient?: Patient; stream?: unknown };
    try {
      if (+(req.headers.get("content-length") || 0) > 40000) throw 0;
      body = await req.json();
    } catch { return json({ error: "요청 형식이 잘못됐습니다." }, 400, h); }

    const keys = Array.isArray(body.keys) ? [...new Set(body.keys.filter(k => typeof k === "string"))].slice(0, MAX_KEYS) as string[] : [];
    if (!keys.length) return json({ error: "판정에 쓸 기준을 하나 이상 고르세요." }, 400, h);
    const p: Patient = {};
    for (const [k, , max] of FIELDS) {
      const v = (body.patient as Record<string, unknown> | undefined)?.[k];
      if (typeof v === "string") p[k] = v.slice(0, max);
    }
    if (!(p.dx || p.sx || p.results || p.prior || p.note)) return json({ error: "상병명이나 증상 등 환자 상태를 하나 이상 적어 주세요." }, 400, h);
    const pii = findPII(FIELDS.map(([k]) => p[k] || "").join("\n"));
    if (pii) return json({ error: `개인정보(${pii})가 들어 있는 것 같아 보내지 않았습니다. 지우고 다시 시도하세요.` }, 400, h);

    const userKey = (req.headers.get("x-user-key") || "").trim();
    const ip = req.headers.get("CF-Connecting-IP") || "?";
    if (env.RL && !(await env.RL.limit({ key: ip })).success) return json({ error: "너무 자주 눌렀습니다. 1분 뒤 다시 해 주세요." }, 429, h);

    let crits: Crit[];
    try { crits = await lookup(env, keys); } catch { return json({ error: "기준 자료를 불러오지 못했습니다. 잠시 뒤 다시 해 주세요." }, 502, h); }
    if (!crits.length) return json({ error: "고른 기준을 찾지 못했습니다. 페이지를 새로 고쳐 주세요." }, 400, h);

    if (env.MOCK === "1") {
      const v = MOCK_ANSWER(crits);
      const full = { ...v, missing: missingOf(v), basis: checkQuotes(v, crits), track: userKey ? "own" : "free", model: "mock" };
      if (body.stream !== true) return json(full, 200, h);
      return ndjson(async send => {
        send({ early: { verdict: v.verdict, summary: v.summary } });
        await new Promise(r => setTimeout(r, 1500));
        return { body: full, status: 200 };
      }, h, () => {});
    }
    if (!userKey) {
      const lim = await countDay(env, ip);
      if (lim) return json({ error: lim }, 429, h);
    }

    const ctl = new AbortController();
    const err = (error: string, status: number): Result => ({ body: { error }, status });
    const CUT = "AI 답이 중간에 끊겼습니다. 다시 해 주세요.";
    const answer = (v: VerdictT, track: "free" | "own", model: string): Result =>
      ({ body: { ...v, missing: missingOf(v), basis: checkQuotes(v, crits), track, model }, status: 200 });
    /* 결론과 요약이 완성되는 순간 한 번만 먼저 보냄 */
    const earlyOnce = (send?: Send) => {
      let sent = !send;
      return (snap: string) => {
        if (sent) return;
        const e = earlyVerdict(snap);
        if (e) { sent = true; send!({ early: e }); }
      };
    };

    const runFree = async (send?: Send): Promise<Result> => {
      const signal = AbortSignal.any([ctl.signal, AbortSignal.timeout(100_000)]);
      try {
        const early = earlyOnce(send);
        const ask = () => askFree(env.AI, buildUser(crits, p), signal, snap => early(stripFence(snap)));
        let text = await ask(), v = text === null ? null : parseFree(text);
        if (!v) { text = await ask(); v = text === null ? null : parseFree(text); }   // 형식이 틀리면 한 번만 다시 물음
        if (text === null) return err(CUT, 502);
        return v ? answer(v, "free", FREE_NAME) : err("무료 AI가 정해진 형식으로 답하지 못했습니다. 다시 눌러 주세요.", 502);
      } catch (e) {
        if (isQuota(e)) return err(FULL, 429);
        if (isBusy(e)) return err("무료 AI에 요청이 몰렸습니다. 잠시 뒤 다시 해 주세요.", 429);
        if (signal.aborted) return err("무료 AI의 답이 너무 늦어 멈췄습니다. 다시 눌러 주세요.", 504);
        return err("무료 AI에 오류가 났습니다. 잠시 뒤 다시 해 주세요.", 502);
      }
    };

    const runOwn = async (send?: Send): Promise<Result> => {
      const client = new Anthropic({ apiKey: userKey, maxRetries: 1, timeout: 90_000 });
      try {
        const stream = client.beta.messages.stream({
          model: MODEL,
          max_tokens: 16000,
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          output_config: { effort: "medium", format: zodOutputFormat(Verdict) },
          system: SYSTEM,
          messages: [{ role: "user", content: buildUser(crits, p) }],
        }, { signal: ctl.signal });
        if (send) { const early = earlyOnce(send); stream.on("text", (_d, snap) => early(snap)); }
        const msg = await stream.finalMessage();
        if (msg.stop_reason === "refusal") return err("AI가 이 요청에 답하지 않았습니다. 입력을 바꿔 다시 해 주세요.", 422);
        if (msg.stop_reason === "max_tokens" || !msg.parsed_output) return err(CUT, 502);
        return answer(msg.parsed_output as VerdictT, "own", msg.model);
      } catch (e) {
        if (e instanceof Anthropic.AuthenticationError) return err("넣은 API 키가 맞지 않습니다. 키를 지우면 무료 판정으로 쓸 수 있습니다.", 502);
        if (e instanceof Anthropic.APIError && /credit balance/i.test(e.message)) return err("본인 Anthropic 계정의 잔액이 부족합니다. 충전하거나, 키를 지우고 무료 판정을 쓰세요.", 502);
        if (e instanceof Anthropic.RateLimitError) return err("본인 API 키의 사용 한도에 걸렸습니다. 잠시 뒤 다시 해 주세요.", 429);
        if (e instanceof Anthropic.APIConnectionError) return err("AI 서버에 연결하지 못했습니다.", 502);
        if (e instanceof Anthropic.APIError) return err(`AI 오류(${e.status ?? "?"})가 났습니다. 잠시 뒤 다시 해 주세요.`, 502);
        return err("판정 중 오류가 났습니다.", 500);
      }
    };
    const run = userKey ? runOwn : runFree;
    if (body.stream === true) return ndjson(run, h, () => ctl.abort());
    const r = await run();
    return json(r.body, r.status, h);
  },
};
