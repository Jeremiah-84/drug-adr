/* 무료 판정: Cloudflare Workers AI 의 공개 모델. 본인 API 키를 넣지 않은 사람은 모두 이 길로 감.
   형식을 강제하는 기능(JSON mode)은 이어 받기(stream)를 지원하지 않아, 형식은 프롬프트로 부탁하고 받은 뒤에 검사함 */
import { z } from "zod";
import { SYSTEM, Verdict, type VerdictT } from "./judge";

export const FREE_MODEL = "@cf/google/gemma-4-26b-a4b-it";
export const FREE_NAME = "Gemma 4 26B";
const MAX_TOKENS = 4000;

/* 작은 모델은 칸 하나를 빠뜨리거나 틀리게 쓸 수 있음. 결론·요약·근거만 필수로 보고 나머지는 비워 둠 */
const Loose = Verdict.extend({
  reasons: Verdict.shape.reasons.catch([]), conditions: Verdict.shape.conditions.catch([]), ways: Verdict.shape.ways.catch([]),
  chart_note: Verdict.shape.chart_note.catch(""), cautions: Verdict.shape.cautions.catch([]),
});

const FORMAT = `

답 형식: 아래 JSON 스키마에 맞는 JSON 객체 하나만 쓰세요. 앞뒤 설명이나 코드 블록 표시(\`\`\`)는 쓰지 마세요. 칸 순서는 스키마 순서 그대로(verdict, summary가 맨 앞)입니다.
- conditions의 status는 그 조건이 이 환자에게 참이면 met, 거짓이면 unmet입니다. 예: 조건이 "위험요인: 흡연"인데 환자가 담배를 피우지 않으면 unmet입니다.
- basis의 key는 <criterion key="…">의 값을 그대로 쓰고 뒤에 항목 번호를 붙이지 마세요.
${JSON.stringify(z.toJSONSchema(Verdict))}`;

export const stripFence = (s: string) => s.replace(/^\s*```(?:json)?\s*/, "");

export function parseFree(text: string): VerdictT | null {
  const s = stripFence(text), a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a < 0 || b < a) return null;
  try {
    const r = Loose.safeParse(JSON.parse(s.slice(a, b + 1)));
    return r.success ? r.data : null;
  } catch { return null; }
}

/* 하루 무료 한도(계정 전체 10,000 Neurons)를 다 쓴 오류: 3036 */
export const isQuota = (e: unknown) => /\b3036\b|daily free allocation/i.test(String((e as Error)?.message ?? e));
export const isBusy = (e: unknown) => /\b3040\b|capacity|\b429\b/i.test(String((e as Error)?.message ?? e));

export interface FreeAI { run(model: string, input: Record<string, unknown>, opt?: { signal?: AbortSignal }): Promise<unknown> }

/* 답을 이어 받으며 지금까지의 글을 onText 로 알려 줌. 길이 초과면 null.
   생각 과정은 끔: 지어낸 환자로 견준 결과(test/free_quality.mjs) 켜도 더 맞지 않고, 네 배 느리고, 무료 한도를 2.5배 씀 */
export async function askFree(ai: FreeAI, user: string, signal: AbortSignal, onText: (snap: string) => void): Promise<string | null> {
  const body = await ai.run(FREE_MODEL, {
    messages: [{ role: "system", content: SYSTEM + FORMAT }, { role: "user", content: user }],
    max_completion_tokens: MAX_TOKENS, chat_template_kwargs: { enable_thinking: false }, stream: true,
  }, { signal }) as ReadableStream<Uint8Array>;
  const rd = body.getReader(), dec = new TextDecoder();
  const stop = () => { rd.cancel().catch(() => {}); };
  signal.addEventListener("abort", stop, { once: true });
  let buf = "", text = "";
  for (;;) {
    const { done, value } = await rd.read();
    signal.throwIfAborted();
    buf += done ? dec.decode() : dec.decode(value, { stream: true });
    const lines = buf.split("\n"); buf = done ? "" : lines.pop()!;
    for (const ln of lines) {
      const d = ln.startsWith("data:") ? ln.slice(5).trim() : "";
      if (!d || d === "[DONE]") continue;
      const o = JSON.parse(d) as { response?: string; error?: unknown; errors?: unknown; choices?: { delta?: { content?: string | null }; finish_reason?: string | null }[] };
      if (o.error || o.errors) throw new Error(JSON.stringify(o.error || o.errors));
      const c = o.choices?.[0], t = c?.delta?.content ?? o.response;
      if (t) { text += t; onText(text); }
      if (c?.finish_reason === "length") return null;
    }
    if (done) return text;
  }
}
