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
  basis: z.array(z.preprocess(   // key를 빠뜨리거나 quote를 text로 쓰는 일이 있음. key는 checkQuotes가 인용문으로 다시 찾음
    b => b && typeof b === "object" ? { key: "", meaning: "", ...b, quote: (b as { quote?: string }).quote ?? (b as { text?: string }).text } : b, Verdict.shape.basis.element)).min(1),
  chart_note: Verdict.shape.chart_note.catch(""), cautions: Verdict.shape.cautions.catch([]),
});

const FORMAT = `

답 순서: 먼저 "검토:"로 시작하는 짧은 메모를 쓰고, 그다음 줄에 JSON 객체 하나를 쓰세요.
검토 메모(8줄 이내, 중괄호 금지)는 결론을 내리기 전에 따져 보는 곳입니다.
1. 이 검사·처방, 용량, 상병에 해당하는 원문 항목이 무엇인지 고르세요. 비슷하지만 다른 용량·다른 상병의 항목에 있는 조건(나이, 점수 등)을 가져오지 마세요.
2. 그 항목의 조건마다 원문의 요구와 환자 값을 나란히 적고 맞는지 쓰세요. 숫자는 이상·이하를 직접 비교하고, 개수를 세어야 하면 하나씩 세고, 빼라는 규정이 있으면 빼세요. "또는"으로 이어진 경우 하나만 맞아도 됩니다.
3. 예외·단서 조항, 횟수·간격 제한에 걸리는지 보세요.
4. 필요한 조건이 모두 맞으면 high, 하나라도 분명히 어긋나면 risk, 꼭 필요한 정보가 없으면 unclear입니다.
그다음 JSON의 결론은 이 메모와 같아야 합니다.

JSON 형식: 아래 스키마에 맞게 쓰고, 뒤에 설명을 붙이거나 코드 블록 표시(\`\`\`)를 쓰지 마세요. basis는 반드시 하나 이상, key·quote·meaning을 모두 채우세요. 수식 기호(LaTeX)와 역슬래시는 쓰지 말고 ≥, ≤ 같은 글자를 그대로 쓰세요. 칸 순서는 스키마 순서 그대로(verdict, summary가 맨 앞)입니다.
- conditions의 status는 그 조건이 이 환자에게 참이면 met, 거짓이면 unmet입니다. 예: 조건이 "위험요인: 흡연"인데 환자가 담배를 피우지 않으면 unmet입니다.
- basis의 key는 <criterion key="…">의 값을 그대로 쓰고 뒤에 항목 번호를 붙이지 마세요.
${JSON.stringify(z.toJSONSchema(Verdict))}`;

/* JSON 앞에 쓴 검토 메모와 코드 블록 표시를 떼어 내고, JSON에 없는 \ge 같은 표시는 글자로 살림 */
export const stripFence = (s: string) => {
  const a = s.indexOf("{");
  return a < 0 ? "" : s.slice(a).replace(/\\(\\|(?!["/bfnrtu]))/g, "\\\\").replace(/,\s*""\s*(?=,)/g, "");   // 칸 사이에 빈 "" 가 끼는 일이 있음
};

export function parseFree(text: string): VerdictT | null {
  const s = stripFence(text), b = s.lastIndexOf("}");
  if (b < 0) return null;
  try {
    const r = Loose.safeParse(JSON.parse(s.slice(0, b + 1)));
    return r.success ? r.data : null;
  } catch { return null; }
}

/* 하루 무료 한도(계정 전체 10,000 Neurons)를 다 쓴 오류: 3036 */
export const isQuota = (e: unknown) => /\b3036\b|daily free allocation/i.test(String((e as Error)?.message ?? e));
export const isBusy = (e: unknown) => /\b3040\b|capacity|\b429\b/i.test(String((e as Error)?.message ?? e));

export interface FreeAI { run(model: string, input: Record<string, unknown>, opt?: { signal?: AbortSignal }): Promise<unknown> }

/* 답을 이어 받으며 지금까지의 글을 onText 로 알려 줌. 길이 초과면 null.
   생각 과정은 끔: 켜면 결론까지 1분쯤 걸리고 무료 한도를 2.5배 씀. 대신 결론 전에 짧은 검토 메모를 쓰게 함 (비교: test/free_quality.mjs) */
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
