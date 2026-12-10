/* 메디스캔 프로 급여체크 — AI 삭감 위험 판정 중계 서버 (Cloudflare Worker)
   - API 키는 Worker 비밀값(ANTHROPIC_API_KEY)에만 둠. 저장소·웹 페이지에는 없음.
   - 브라우저는 기준 key와 환자 상태만 보냄. 기준 원문은 서버가 공개 자료(data/crit/*.json)에서 직접 꺼냄
     → 이 서버를 아무 질문이나 하는 AI 창구로 쓸 수 없음.
   - 요청 내용(환자 상태)은 기록하지 않음. */
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { MODEL, SYSTEM, FIELDS, Verdict, buildUser, checkQuotes, findPII, type Crit, type Patient, type VerdictT } from "./judge";

export interface Env {
  ANTHROPIC_API_KEY?: string;
  CRITERIA_BASE: string;         // 공개 기준 자료 폴더 주소 (끝에 /)
  ALLOWED_ORIGINS: string;       // 쉼표로 구분. chrome-extension:// 은 항상 허용
  DAILY_LIMIT?: string;          // IP당 하루 횟수 (내 키 사용 시)
  DAILY_TOTAL?: string;          // 전체 하루 횟수 (내 키 사용 시)
  MOCK?: string;                 // "1"이면 AI를 부르지 않고 예시 답 (화면 시험용)
  RL?: { limit(o: { key: string }): Promise<{ success: boolean }> };   // 분당 횟수 제한
  KV?: KVNamespace;              // 하루 횟수 세기
}

const MAX_KEYS = 5;
const SHARDS = new Map<string, { at: number; m: Record<string, Omit<Crit, "k">> }>();

/* 기준 원문은 공개 자료의 작은 조각(data/crit/<게시 연월>.json)에서 꺼냄. 무료 요금제 CPU 시간 안에 들도록 큰 파일은 안 읽음 */
async function lookup(env: Env, keys: string[]): Promise<Crit[]> {
  const out: Crit[] = [];
  for (const ym of [...new Set(keys.map(k => k.slice(0, 6)))]) {
    if (!/^\d{6}$/.test(ym)) continue;
    let sh = SHARDS.get(ym);
    if (!sh || Date.now() - sh.at > 6 * 3600e3) {
      const r = await fetch(`${env.CRITERIA_BASE}crit/${ym}.json`, { cf: { cacheTtl: 3600, cacheEverything: true } } as RequestInit);
      if (r.status === 404) continue;
      if (!r.ok) throw new Error("criteria " + r.status);
      sh = { at: Date.now(), m: await r.json() };
      SHARDS.set(ym, sh);
    }
    for (const k of keys) if (k.startsWith(ym) && sh.m[k]) out.push({ k, ...sh.m[k] } as Crit);
  }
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

async function countDay(env: Env, ip: string): Promise<string | null> {
  if (!env.KV) return null;
  const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);   // 한국 날짜
  const lim = +(env.DAILY_LIMIT || 30), tot = +(env.DAILY_TOTAL || 500);
  const [a, b] = await Promise.all([env.KV.get(`ip:${day}:${ip}`), env.KV.get(`all:${day}`)]);
  if (+(a || 0) >= lim) return `오늘 이 기기(인터넷 주소)에서 쓸 수 있는 ${lim}회를 다 썼습니다. 내일 다시 쓰거나, 설정에서 본인 API 키를 넣어 주세요.`;
  if (+(b || 0) >= tot) return "오늘 전체 무료 사용량이 다 찼습니다. 내일 다시 쓰거나, 설정에서 본인 API 키를 넣어 주세요.";
  await Promise.all([
    env.KV.put(`ip:${day}:${ip}`, String(+(a || 0) + 1), { expirationTtl: 172800 }),
    env.KV.put(`all:${day}`, String(+(b || 0) + 1), { expirationTtl: 172800 }),
  ]);
  return null;
}

const MOCK_ANSWER = (crits: Crit[]): VerdictT => ({
  verdict: "unclear",
  summary: "시험용 예시 답입니다. 실제 AI 판정이 아닙니다.",
  basis: crits.slice(0, 1).map(c => ({ key: c.k, quote: c.x.split(/\n|(?<=다\.)\s/)[0].trim().slice(0, 120), meaning: "예시 설명" })),
  missing: ["예시: 이전 검사 날짜"], chart_note: "예시: [증상 시작일] 부터 지속되는 …", cautions: ["예시 주의점"],
});

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const h = cors(req.headers.get("Origin") || "", env);
    if (!h) return new Response("forbidden", { status: 403 });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
    const url = new URL(req.url);
    if (req.method !== "POST" || url.pathname !== "/judge") return json({ error: "없는 주소입니다." }, 404, h);

    let body: { keys?: unknown; patient?: Patient };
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
      return json({ ...v, basis: checkQuotes(v, crits), model: "mock" }, 200, h);
    }
    if (!userKey) {
      if (!env.ANTHROPIC_API_KEY) return json({ error: "서버에 AI 키가 아직 설정되지 않았습니다." }, 503, h);
      const lim = await countDay(env, ip);
      if (lim) return json({ error: lim }, 429, h);
    }

    const client = new Anthropic({ apiKey: userKey || env.ANTHROPIC_API_KEY, maxRetries: 1, timeout: 90_000 });
    try {
      const msg = await client.beta.messages.parse({
        model: MODEL,
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "medium", format: zodOutputFormat(Verdict) },
        system: SYSTEM,
        messages: [{ role: "user", content: buildUser(crits, p) }],
      });
      if (msg.stop_reason === "refusal") return json({ error: "AI가 이 요청에 답하지 않았습니다. 입력을 바꿔 다시 해 주세요." }, 422, h);
      if (msg.stop_reason === "max_tokens" || !msg.parsed_output) return json({ error: "AI 답이 중간에 끊겼습니다. 다시 해 주세요." }, 502, h);
      const v = msg.parsed_output;
      return json({ ...v, basis: checkQuotes(v, crits), model: msg.model }, 200, h);
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError) return json({ error: userKey ? "넣은 API 키가 맞지 않습니다." : "서버 AI 키에 문제가 있습니다." }, 502, h);
      if (e instanceof Anthropic.RateLimitError) return json({ error: "AI 사용량이 몰렸습니다. 잠시 뒤 다시 해 주세요." }, 429, h);
      if (e instanceof Anthropic.APIConnectionError) return json({ error: "AI 서버에 연결하지 못했습니다." }, 502, h);
      if (e instanceof Anthropic.APIError) return json({ error: `AI 오류(${e.status ?? "?"})가 났습니다. 잠시 뒤 다시 해 주세요.` }, 502, h);
      return json({ error: "판정 중 오류가 났습니다." }, 500, h);
    }
  },
};
