/* nano_page.mjs 가 만드는 시험 페이지의 동작 */
const $ = id => document.getElementById(id), esc = s => String(s ?? "").replace(/[<>&"]/g, c => `&#${c.charCodeAt(0)};`);
const NAME = { high: "인정 가능성 높음", unclear: "애매", risk: "삭감 위험" };
const R = []; let ctl = null, env = {}, opt = {};
const st = t => { $("st").textContent = t; };
const line = (t, good) => { $("chk").insertAdjacentHTML("beforeend", `<li><span class="${good ? "ok" : "no"}">${good ? "됨" : "안 됨"}</span> ${esc(t)}</li>`); };

async function check() {
  const v = +(/Chrome\/(\d+)/.exec(navigator.userAgent) || [])[1] || 0, edge = /Edg\//.test(navigator.userAgent);
  env = { chrome: v, edge, mobile: /Mobile|Android/.test(navigator.userAgent), cores: navigator.hardwareConcurrency };
  line(`크롬 148 이상 (지금 ${v || "크롬 아님"}${edge ? ", 엣지" : ""})`, v >= 148 && !edge);
  if (env.mobile) line("휴대폰에서는 되지 않습니다. PC 크롬에서 열어 주세요", false);
  const has = "LanguageModel" in self; line("크롬에 내장 AI 기능이 있음", has);
  if (!has) return st("이 브라우저에는 내장 AI 기능이 없습니다. PC의 크롬을 최신으로 업데이트한 뒤 다시 열어 주세요.");
  const ask = async o => { try { return await LanguageModel.availability(o); } catch (e) { return "오류 " + e.name; } };
  const lang = l => ({ expectedInputs: [{ type: "text", languages: [l] }], expectedOutputs: [{ type: "text", languages: [l] }] });
  env.ko = await ask(lang("ko")); env.any = await ask({});
  const can = a => ["available", "downloadable", "downloading"].includes(a);
  line(can(env.ko) ? "한국어를 공식 지원함" : "한국어 공식 지원 (지원하지 않아도 시험은 해 봅니다)", can(env.ko));
  line({ available: "모델이 이미 있음", downloadable: "모델을 받을 수 있음 (처음 한 번 큰 파일을 받습니다)", downloading: "모델을 받는 중" }[env.any] || `이 PC 사양으로는 쓸 수 없음 (${env.any})`, can(env.any));
  if (!can(env.any)) return st("이 PC에서는 내장 AI를 쓸 수 없습니다. 빈 저장 공간 22GB와, 그래픽 메모리 4GB 초과 또는 메모리 16GB와 4코어 이상이 필요합니다. 아래 「결과 복사」를 눌러 알려 주세요.");
  opt = can(env.ko) ? lang("ko") : {};
  $("go").disabled = false; st("「시험 시작」을 눌러 주세요. 모델이 없으면 먼저 내려받습니다. PC에 따라 몇 분에서 수십 분 걸립니다.");
}

async function one([label, want, keys, patient]) {
  const crits = keys.map(k => CRIT.find(c => c.k === k)), t0 = performance.now(), r = { label, want }; let s;
  const limit = AbortSignal.any([ctl.signal, AbortSignal.timeout(300000)]);
  try {
    s = await LanguageModel.create({ ...opt, initialPrompts: [{ role: "system", content: J.SYSTEM }], signal: limit,
      monitor(m) { m.addEventListener("downloadprogress", e => st(`모델을 받는 중… ${Math.round(e.loaded * 100)}%`)); } });
    st(`${label} 판정 중… (${R.length + 1}/${CASES.length})`);
    env.window = s.contextWindow ?? s.inputQuota;
    const t1 = performance.now(); let text = "";
    for await (const c of s.promptStreaming(J.buildUser(crits, patient), { responseConstraint: J.SCHEMA, signal: limit })) { text += c; r.first ??= Math.round(performance.now() - t1); }
    r.ms = Math.round(performance.now() - t1); r.used = s.contextUsage ?? s.inputUsage;
    const v = J.parseFree(text);
    if (v) { r.got = v.verdict; const q = J.checkQuotes(v, crits); r.quotes = `${q.filter(b => b.verified).length}/${q.length}`; r.answer = v; } else { r.error = "형식 틀림"; r.raw = text.slice(0, 1500); }
  } catch (e) { r.ms ??= Math.round(performance.now() - t0); r.error = `${e.name}: ${e.message}`.slice(0, 300); }
  finally { try { s?.destroy(); } catch {} }
  return r;
}
function show() {
  const ok = R.filter(r => r.got === r.want).length; $("sum").textContent = `맞음 ${ok} / ${R.length}`;
  $("out").innerHTML = R.map(r => `<details><summary><span class="${r.got === r.want ? "ok" : "no"}">${r.got === r.want ? "맞음" : "틀림"}</span> ${esc(r.label)} · 기대 ${NAME[r.want]} · 답 ${esc(NAME[r.got] || r.error)} · ${(r.ms / 1000).toFixed(1)}초</summary><pre>${esc(JSON.stringify(r.answer || r.raw || r.error, null, 1))}</pre></details>`).join("");
}
$("go").onclick = async () => {
  R.length = 0; ctl = new AbortController(); $("go").disabled = true; $("stop").hidden = false; $("copy").disabled = true;
  for (const c of CASES) { if (ctl.signal.aborted) break; const r = await one(c); if (ctl.signal.aborted) break; R.push(r); show(); }
  $("go").disabled = false; $("stop").hidden = true; $("copy").disabled = false;
  st(ctl.signal.aborted ? "멈췄습니다. 지금까지의 결과는 복사할 수 있습니다." : "끝났습니다. 「결과 복사」를 눌러 대화창에 붙여넣어 주세요.");
};
$("stop").onclick = () => ctl.abort();
$("copy").onclick = async () => {
  const t = JSON.stringify({ env, R });
  try { await navigator.clipboard.writeText(t); $("cm").textContent = "복사했습니다."; }
  catch { const a = document.createElement("textarea"); a.value = t; document.body.append(a); a.select(); document.execCommand("copy"); a.remove(); $("cm").textContent = "복사했습니다."; }
};
check().catch(e => st("확인하다 오류가 났습니다: " + e.message)).finally(() => { if ($("go").disabled) $("copy").disabled = false; });
