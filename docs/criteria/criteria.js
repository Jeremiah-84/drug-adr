/* 검사 급여기준 찾기: 심평원 보험인정기준 원문(data/criteria.json)을 미리 받아 두고 이 컴퓨터 안에서만 검색.
   검색어는 저장하거나 어디로도 보내지 않음. */
'use strict';
const CFG = window.ADR_CONFIG || { mode: 'web', remote: '' };
const IS_EXT = !!(window.chrome && chrome.runtime && chrome.runtime.id);
const $ = id => document.getElementById(id);
const DP = CFG.dataPath || 'data/';   // 웹은 ../data/ (약 자료와 같은 폴더)
const HIRA = 'https://www.hira.or.kr/rc/insu/insuadtcrtr/InsuAdtCrtrPopup.do?';
const GROUP = { g: ['고시', 'b-g'], s: ['심사지침', 'b-s'], h: ['행정해석', 'b-h'] };

/* 같은 검사를 다르게 부르는 말 (검색어를 넓혀 줌). 왼쪽 말을 치면 오른쪽 말들도 같이 찾음 */
const SYN = [
  ['mri', '자기공명'], ['mra', '자기공명', '뇌혈관'], ['ct', '전산화단층'], ['pet', '양전자'], ['spect', '단일광자'],
  ['초음파', 'sono', 'us'], ['tcd', '경두개', '뇌혈류', '도플러'], ['경동맥', '경부혈관', '경동맥'],
  ['뇌파', 'eeg'], ['eeg', '뇌파'], ['근전도', 'emg'], ['emg', '근전도'], ['신경전도', 'ncs', 'ncv'], ['ncs', '신경전도'], ['ncv', '신경전도'],
  ['유발전위', 'ep', 'sep', 'vep', 'baep'], ['sep', '유발전위'], ['vep', '유발전위'], ['수면다원', 'psg'], ['psg', '수면다원'], ['mslt', '다중수면잠복기'],
  ['자율신경', '발한', '기립경사', '심박변이', 'qsart'], ['qsart', '발한'], ['tilt', '기립경사'],
  ['치매', '인지', '신경인지'], ['인지', '신경인지', '치매'], ['mmse', '신경인지', '치매'], ['snsb', '신경인지'], ['cerad', '신경인지'],
  ['두통', '두통'], ['어지럼', '어지럼', '현훈'], ['현훈', '어지럼'], ['비타민d', '비타민 d', '비타민d'],
  ['갑상선', '갑상선'], ['내시경', '내시경'], ['골밀도', '골밀도'], ['심전도', 'ecg', 'ekg'], ['홀터', 'holter', '심전도'],
  ['간기능', '간'], ['신장', '신장'], ['혈액', '혈액'], ['소변', '요'],
];
const QUICK = ['로수바스타틴', '도네페질', '보툴리눔', '프레가발린', '두통 MRI', '뇌 MRI', '경도인지장애 MRI', '신경전도', '근전도', 'F파', '뇌파', '비디오뇌파', '수면다원', '신경인지기능', '신경학적 검사', '초음파', '발한 검사', '비타민 D', '갑상선 기능', '골밀도', '심장초음파', '복부초음파', '갑상선초음파', '수면내시경', '홀터', '당화알부민', '척추 MRI', '관상동맥 CT', '잠복결핵', 'OCT'];

const norm = s => (s || '').toLowerCase().replace(/[\s·ㆍ,()［］\[\]「」『』"'‘’“”\-_/.:]+/g, '');
let D = null, IDX = [], lastHits = [], shown = 0, BYK = new Map(), DN = new Map();

async function loadData() {
  let local = null;
  try { local = await (await fetch(DP + 'criteria.json')).json(); } catch (e) {}
  if (IS_EXT && CFG.remote) {
    try {
      const ctl = new AbortController(); setTimeout(() => ctl.abort(), 4000);
      const RD = CFG.remote + 'data/';
      const rv = await (await fetch(RD + 'criteria-version.json', { cache: 'no-cache', signal: ctl.signal })).json();
      if (!local || rv.v > local.v) {
        const cache = await caches.open('crit-' + rv.v);
        for (const k of await caches.keys()) if (k.startsWith('crit-') && k !== 'crit-' + rv.v) caches.delete(k);
        let hit = await cache.match(RD + 'criteria.json');
        if (!hit) { const r = await fetch(RD + 'criteria.json', { cache: 'no-cache' }); if (r.ok) { await cache.put(RD + 'criteria.json', r.clone()); hit = r; } }
        if (hit) return await hit.json();
      }
    } catch (e) {}
  }
  return local;
}

function build() {
  IDX = D.items.map(it => ({ it, nt: norm(it.t), nb: norm(it.x) }));
  BYK = new Map(D.items.map(it => [it.k, it]));
  DN = new Map(Object.entries(D.dn || {}).map(([k, v]) => [norm(k), v]));
  $('ver').textContent = `자료 기준일 ${D.v} · 기준 ${D.items.length.toLocaleString()}건 (고시·심사지침, 약제 ${D.items.filter(x => x.dr).length.toLocaleString()}건 포함)${D.cards && D.cards.length ? ` · 요약 카드 ${D.cards.length}개` : ''}`;
  $('msg').textContent = '검사 이름이나 상황을 입력하세요. 여러 단어를 띄어 쓰면 모두 들어간 기준을 찾습니다.';
  for (const q of QUICK) { const b = document.createElement('button'); b.className = 'qs'; b.type = 'button'; b.textContent = q; b.onclick = () => { $('q').value = q; b.closest('details').open = false; run(); }; $('quick').appendChild(b); }
}

/* 약 이름(한글 성분명·제품명) → 영문 성분명 (약제 기준 제목은 영문 성분명). 메디스캔 프로 약 자료로 만든 표 D.dn */
function drugEn(n) {
  if (!D || !D.dn || n.length < 2) return null;
  const m = DN.get(n) || DN.get(n.replace(/(서방정|장용정|필름코팅정|정|캡슐|연질캡슐|시럽|액|주|주사|주사액|프리필드|펜|패취|패치|크림|연고|겔|점안액)?[\d.]*(mg|mcg|g|ml|밀리그램|밀리그람|마이크로그램)?$/i, ''));
  return m ? m.split(' ') : null;
}
function expand(term) {
  const n = norm(term); const alts = new Set([n]);
  for (const g of SYN) if (g[0] === n) g.slice(1).forEach(x => alts.add(norm(x)));
  (drugEn(n) || []).forEach(x => alts.add(norm(x)));
  return [...alts].filter(Boolean);
}

function search(q, scope = $('scope').value, showOld = $('showOld').checked) {
  const terms = q.split(/\s+/).map(t => t.trim()).filter(Boolean).map(expand);
  if (!terms.length) return [];
  const out = [];
  for (const r of IDX) {
    const it = r.it;
    if (scope === 't' && !it.test) continue;
    if (scope === 'm' && !it.dr) continue;
    if (scope === 'tm' && !it.test && !it.dr) continue;
    if (!showOld && (it.old || it.del)) continue;
    let score = 0, ok = true;
    for (const alts of terms) {
      let best = 0;
      for (const a of alts) {
        if (r.nt.includes(a)) best = Math.max(best, r.nt.startsWith(a) ? 14 : 10);
        else if (r.nb.includes(a)) best = Math.max(best, 2 + Math.min(3, (r.nb.split(a).length - 1) / 3));
      }
      if (!best) { ok = false; break; }
      score += best;
    }
    if (!ok) continue;
    if (it.g === 'g') score += 1; else if (it.g === 'h') score -= 4;   // 고시를 먼저, 질의회신(행정해석)은 뒤로
    if (it.old || it.del) score -= 3;
    score -= Math.min(3, Math.max(0, 2022 - (+it.d.slice(0, 4) || 2022)) * 0.3);   // 오래된 기준은 조금 뒤로
    out.push([score, it]);
  }
  out.sort((a, b) => b[0] - a[0] || (b[1].d > a[1].d ? 1 : b[1].d < a[1].d ? -1 : 0));
  return out.map(x => x[1]);
}

function cardsFor(q) {
  if (!D.cards || !q) return [];   // 검색어 없으면 요약 카드도 안 보임
  const terms = q.split(/\s+/).filter(Boolean).map(expand);
  return D.cards.filter(c => {
    const hay = norm([c.name, ...(c.aliases || [])].join(' '));
    return terms.every(alts => alts.some(a => hay.includes(a)));
  }).slice(0, 3);
}

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function hl(text, q) {
  let h = esc(text);
  const words = q.split(/\s+/).filter(w => w.length >= 2).flatMap(w => [w, ...(SYN.find(g => g[0] === norm(w)) || []).slice(1)]).filter(w => w && w.length >= 2);
  for (const w of [...new Set(words)].sort((a, b) => b.length - a.length)) {
    try { h = h.replace(new RegExp(esc(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), m => `<mark>${m}</mark>`); } catch (e) {}
  }
  return h;
}
function snippet(it, q) {
  const body = it.x.replace(/\s+/g, ' ');
  const w = q.split(/\s+/).find(t => t.length >= 2 && body.toLowerCase().includes(t.toLowerCase()));
  let i = w ? body.toLowerCase().indexOf(w.toLowerCase()) : 0;
  const s = Math.max(0, i - 40);
  return (s ? '…' : '') + body.slice(s, s + 150) + (body.length > s + 150 ? '…' : '');
}

function renderCards(q) {
  const box = $('cards'); box.innerHTML = '';
  for (const c of cardsFor(q)) {
    const el = document.createElement('section'); el.className = 'sum';
    const li = a => (a || []).map(x => `<li>${esc(x)}</li>`).join('');
    el.innerHTML = `<h2>${esc(c.name)} <span class="badge b-g">요약</span>${c.reviewed ? '' : '<span class="badge b-rev">검수 전</span>'}</h2>
      ${c.ok && c.ok.length ? `<div class="ok"><h3>급여 되는 경우</h3><ul>${li(c.ok)}</ul></div>` : ''}
      ${c.no && c.no.length ? `<div class="no"><h3>급여 안 되는 경우 · 본인부담 높아지는 경우</h3><ul>${li(c.no)}</ul></div>` : ''}
      ${c.lim && c.lim.length ? `<div class="lim"><h3>횟수 · 기간 제한</h3><ul>${li(c.lim)}</ul></div>` : ''}
      <div class="src">근거: ${(c.src || []).map(s => `<a href="${HIRA}${esc(s.k)}" target="_blank" rel="noopener">${esc(s.t)}</a>`).join(' · ')}${c.note ? ' · ' + esc(c.note) : ''}</div>`;
    box.appendChild(el);
  }
}

function renderMore(q) {
  const box = $('res');
  const next = lastHits.slice(shown, shown + 30);
  for (const it of next) {
    const d = document.createElement('details'); d.className = 'item';
    const [gn, gc] = GROUP[it.g] || ['기준', 'b-g'];
    const k = it.k.split('_');
    const url = `${HIRA}mtgHmeDd=${k[0]}&sno=${k[1]}&mtgMtrRegSno=${k[2]}`;
    d.innerHTML = `<summary><span class="t">${hl(it.t, q)}</span>
      <span class="m"><span class="badge ${gc}">${gn}</span>${it.dr ? '<span class="badge b-dr">약제</span>' : ''}${it.del ? '<span class="badge b-del">삭제됨</span>' : ''}${it.old ? '<span class="badge b-old">이전 판일 수 있음</span>' : ''}<span>${esc(it.b)}</span><span>게시 ${esc(it.d)}</span>${CFG.ai ? pickBtn(it.k) : ''}</span>
      <span class="snip">${hl(snippet(it, q), q)}</span></summary>
      <div class="body">${hl(it.x, q)}\n\n<a href="${url}" target="_blank" rel="noopener">심평원 원문 보기 ↗</a>${CFG.ai ? '\n' + pickBtn(it.k) : ''}</div>`;
    box.appendChild(d);
  }
  shown += next.length;
  $('more').hidden = shown >= lastHits.length;
}

let timer = 0;
function run() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (!D) return;
    const q = $('q').value.trim();
    document.body.classList.toggle('home', !q);
    $('res').innerHTML = ''; shown = 0;
    renderCards(q);
    if (!q) { lastHits = []; syncAI(); $('more').hidden = true; $('msg').textContent = '검사 이름이나 상황을 입력하세요. 여러 단어를 띄어 쓰면 모두 들어간 기준을 찾습니다.'; return; }
    lastHits = search(q);
    $('msg').textContent = lastHits.length ? `${lastHits.length.toLocaleString()}건 찾음 · 제목에 들어간 기준부터, 같은 순위면 최근 것부터 보여 줍니다.` : '찾은 기준이 없습니다. 다른 이름(예: MRI ↔ 자기공명)이나 검사 코드로 찾아보세요.' + ($('scope').value !== 'all' ? ' 찾을 범위를 "전체"로 바꾸면 수술·처치 기준까지 찾습니다.' : '');
    renderMore(q);
    syncAI();
  }, 120);
}

$('q').addEventListener('input', run);
$('scope').addEventListener('change', run);
$('showOld').addEventListener('change', run);
$('more').addEventListener('click', () => renderMore($('q').value.trim()));
/* ───── AI 삭감 위험 판정 (참고용) ─────
   「판정하기」를 누를 때만 고른 기준 key와 환자 상태를 중계 서버(CFG.ai)로 보냄. 기준 원문은 서버가 공개 자료에서 직접 꺼냄.
   본인 Anthropic 키를 넣으면 그 키를 함께 보내 Claude로, 넣지 않으면 Cloudflare 무료 모델로 판정함. */
const AI = { sel: [], manual: false, copied: '', busy: false };
const AI_MAX = 5, KEY_LS = 'crit.aikey';
const PII = [
  [/\d{6}\s*[-–]?\s*[1-8]\d{6}/, '주민등록번호'],
  [/\b01[016789][-\s.]?\d{3,4}[-\s.]?\d{4}\b/, '휴대전화 번호'],
  [/\b0\d{1,2}[-\s.]\d{3,4}[-\s.]\d{4}\b/, '전화번호'],
  [/[\w.+-]+@[\w-]+\.[\w.]+/, '이메일'],
  [/(성명|이름|환자명|주민번호|주민등록|등록번호|차트번호|병록번호|생년월일|주소)\s*[:：=]\s*(?!\[가림\])[^\s\[]/, '이름·번호·주소 항목'],
  [/(19|20)\d{2}[.\-/년\s]+\d{1,2}[.\-/월\s]+\d{1,2}일?\s*(생|출생)/, '생년월일'],
];
const PF = { note: 'pNote', test: 'pTest', dx: 'pDx', sx: 'pSx', prior: 'pPrior', results: 'pRes', setting: 'pSet', age: 'pAge', sex: 'pSex', extra: 'pExtra' };
const VERD = { high: ['인정 가능성 높음', 'v-high'], unclear: ['애매 · 정보 더 필요', 'v-unclear'], risk: ['삭감 위험', 'v-risk'] };

/* 판정에 쓸 기준 고르기: AI 상자 안의 「하려는 검사 · 처방」 칸이 곧 검색칸. 찾은 기준을 바로 아래에 보여 줌.
   직접 고르기 전에는 위쪽 3건을 자동으로 씀. 비슷한 것만 찾았을 때는 엉뚱한 기준으로 판정하지 않게 자동으로 쓰지 않음 */
const AI_AUTO = 3, AI_LIST = 5;
let found = { q: null, hits: [], near: false }, listN = AI_LIST;
const DOSE = /^\d[\d.,/]*\s*(mg|mcg|g|ml|iu|단위|정|캡슐|회|%|밀리그램|밀리그람)?$/i;
function findCriteria(text) {
  let near = false;
  const lists = text.split(/[,;\n]+/).map(t => t.trim()).filter(Boolean).slice(0, 5).map(t => {
    const top = $('q').value.trim();
    if (t === top && lastHits.length) return lastHits;
    const words = t.split(/\s+/).filter(w => !DOSE.test(w)), q = words.join(' ');
    if (!q) return [];
    let r = search(q, 'tm', false);
    if (!r.length) r = cardsFor(q).flatMap(c => (c.src || []).map(s => BYK.get([...new URLSearchParams(s.k).values()].join('_')))).filter(Boolean);   // 요약 카드가 있는 검사는 그 근거 고시
    if (!r.length) r = search(q, 'all', false);
    if (r.length) return r;
    for (let n = words.length - 1; n > 0 && !r.length; n--) r = search(words.slice(0, n).join(' '), 'tm', false);
    if (r.length) near = true;
    return r;
  });
  const hits = new Set();   // 검사를 여러 개 적으면 번갈아 하나씩
  for (let i = 0; i < Math.max(0, ...lists.map(l => l.length)); i++) for (const l of lists) if (l[i]) hits.add(l[i].k);
  return { hits: [...hits], near };
}
function refreshFound() {
  if (!D) return;
  const q = $('pTest').value.trim() || $('q').value.trim(), id = q + '|' + lastHits.length + (lastHits[0] ? lastHits[0].k : '');
  if (found.q === id) return;
  found = { q: id, text: q, ...findCriteria(q) }; listN = AI_LIST;
  if (!AI.sel.length) AI.manual = false;
}
/* 위 검색칸에서 옮겨 온 글이면 위에서 다시 검색할 때 따라 바뀜. 직접 적은 글은 그대로 둠 */
function syncAI() {
  const t = $('pTest'), q = $('q').value.trim();
  if ($('ai').open && (!t.value || t.value === AI.copied)) t.value = AI.copied = q.slice(0, 200);
  if ($('ai').open) renderSel();
}
function aiKeys() { refreshFound(); return AI.manual ? AI.sel : found.near ? [] : found.hits.slice(0, AI_AUTO); }
const pickBtn = k => `<button class="pick" type="button" data-k="${esc(k)}" aria-pressed="${AI.sel.includes(k)}">${AI.sel.includes(k) ? '✓ AI 판정에 쓰는 중' : '＋ AI 판정에 쓰기'}</button>`;
function renderSel(msg) {
  const ul = $('aiSel'), used = aiKeys(), rest = found.hits.filter(k => !used.includes(k));
  const row = (k, on) => {
    const it = BYK.get(k); if (!it) return '';
    return `<li class="${on ? 'on' : ''}"><span>${on ? `<b>${AI.manual ? '✓' : '✓ (자동)'}</b> ` : ''}${esc(it.t)} <small class="hint">· ${esc((GROUP[it.g] || ['기준'])[0])} · ${esc(it.d)}</small></span><button type="button" data-k="${esc(k)}" aria-label="${esc(it.t)} ${on ? '빼기' : '판정에 쓰기'}">${on ? '빼기' : '＋ 쓰기'}</button></li>`;
  };
  const say = t => `<li class="say" role="status"><span>${esc(t)}</span></li>`;
  let h = msg ? say(msg) : '';
  if (!D) h += say('기준 자료를 불러오는 중입니다…');
  else if (!found.text && !used.length) h += say('위 칸에 검사나 약 이름을 적으면 여기에 기준이 나옵니다.');
  else {
    if (!found.hits.length && found.text) h += say(`「${found.text}」로 찾은 기준이 없습니다. 「뇌 MRI」, 「신경전도」처럼 짧게 적어 보세요.`);
    else if (found.near) h += say('딱 맞는 기준이 없어 비슷한 기준을 보여 줍니다. 맞는 것이 있으면 「＋ 쓰기」를 누르세요.');
    h += used.map(k => row(k, true)).join('');
    if (rest.length) h += (used.length ? '<li class="say"><span>다른 기준도 쓰려면 「＋ 쓰기」를 누르세요.</span></li>' : '') + rest.slice(0, listN).map(k => row(k, false)).join('');
    if (rest.length > listN) h += `<li class="say"><button type="button" data-more>기준 더 보기 (${rest.length - listN}건 남음)</button></li>`;
  }
  ul.innerHTML = h;
}
function setSel(keys) {
  AI.sel = keys; AI.manual = true;
  document.querySelectorAll('.pick').forEach(b => { const on = AI.sel.includes(b.dataset.k); b.setAttribute('aria-pressed', on); b.textContent = on ? '✓ AI 판정에 쓰는 중' : '＋ AI 판정에 쓰기'; });
}
const FULL = `기준은 ${AI_MAX}개까지 쓸 수 있습니다. 하나를 빼고 다시 누르세요.`;
/* AI 상자 안에서 누름: 자동으로 들어간 것까지 보이는 그대로에서 더하고 뺌 */
function toggleUsed(k) {
  const cur = aiKeys(), on = cur.includes(k);
  if (!on && cur.length >= AI_MAX) { renderSel(FULL); return; }
  setSel(on ? cur.filter(x => x !== k) : [...cur, k]); renderSel();
}
/* 아래 검색 결과에서 누름: 누른 것만 고름 */
function togglePick(k) {
  const on = AI.sel.includes(k);
  if (!on && AI.sel.length >= AI_MAX) { $('ai').open = true; renderSel(FULL); $('aiSel').scrollIntoView({ block: 'center' }); return; }
  setSel(on ? AI.sel.filter(x => x !== k) : [...AI.sel, k]);
  if (!AI.sel.length) AI.manual = false;
  if (!on) $('ai').open = true;
  renderSel();
}
function aiMsg(t, cls) { $('aiOut').innerHTML = `<div class="${cls || 'warn'}">${esc(t)}</div>`; }
function patient() { const p = {}; for (const [k, id] of Object.entries(PF)) p[k] = $(id).value.trim(); return p; }

/* 지금 어느 쪽으로 판정하는지 버튼 바로 아래에 보여 줌 (예전 화면에는 이 칸이 없을 수 있음) */
function showTrack() {
  const el = $('aiTrack'); if (!el) return;
  el.innerHTML = $('aiKey').value.trim()
    ? '지금은 <b>본인 키 판정</b>(Claude)입니다. 요금은 본인 Anthropic 계정으로 청구됩니다.'
    : '지금은 <b>무료 판정</b>(Cloudflare · Gemma 4)입니다. 작은 모델이라 본인 키로 쓰는 Claude보다 틀릴 가능성이 크고, 하루 한도를 전체 이용자가 함께 씁니다. 바꾸려면 아래 설정을 여세요.';
}

async function judge() {
  if (AI.busy) return;
  if (!CFG.ai) { aiMsg('AI 판정 서버가 아직 준비되지 않았습니다.'); return; }
  const keys = aiKeys();
  if (!keys.length) { aiMsg('판정에 쓸 기준이 없습니다. 맨 위 「하려는 검사 · 처방」 칸에 검사 이름을 적고 기준을 고르세요.'); return; }
  const p = patient();
  if (!p.test) p.test = $('q').value.trim();
  if (!(p.dx || p.sx || p.results || p.prior || p.note)) { aiMsg('기록지를 넣거나 상병명·증상 등 환자 상태를 하나 이상 적어 주세요.'); return; }
  if (p.note) { const m = maskPII(p.note); if (m !== p.note) { p.note = m; $('pNote').value = m; } }
  const all = Object.values(p).join('\n');
  for (const [re, name] of PII) if (re.test(all)) { aiMsg(`개인정보(${name})가 들어 있는 것 같아 보내지 않았습니다. 지우고 다시 눌러 주세요.`); return; }
  const key = $('aiKey').value.trim();
  if ($('aiKeySave').checked && key) localStorage.setItem(KEY_LS, key); else localStorage.removeItem(KEY_LS);
  AI.busy = true; $('aiGo').disabled = true; $('aiGo').textContent = $('aiKey').value.trim() ? '판정 중… (1분쯤 걸릴 수 있어요)' : '판정 중… (보통 10~20초)';
  $('aiOut').innerHTML = '<div class="hint">원문과 환자 상태를 맞춰 보는 중입니다…</div>';
  try {
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 120000);
    const h = { 'content-type': 'application/json' }; if (key) h['x-user-key'] = key;
    const r = await fetch(CFG.ai.replace(/\/$/, '') + '/judge', { method: 'POST', headers: h, body: JSON.stringify({ keys, patient: p, stream: true }), signal: ctl.signal });
    const d = await readAnswer(r);
    clearTimeout(tm);
    if (!r.ok || !d || d.error) { aiMsg((d && d.error) || `판정하지 못했습니다 (${r.status}). 잠시 뒤 다시 해 주세요.`); return; }
    renderVerdict(d, keys);
  } catch (e) {
    aiMsg(e.name === 'AbortError' ? '응답이 너무 늦어 멈췄습니다. 다시 눌러 주세요.' : '판정 서버에 연결하지 못했습니다. 인터넷 연결을 확인하세요.');
  } finally { AI.busy = false; $('aiGo').disabled = false; $('aiGo').textContent = '삭감 위험 판정하기'; }
}

/* 서버가 한 줄씩 보내면(NDJSON) 결론을 먼저 보여 주고 근거는 이어서 채움. 한 덩어리 JSON 답도 그대로 받음 */
async function readAnswer(r) {
  if (!r.ok || !r.body || !(r.headers.get('content-type') || '').includes('ndjson')) { try { return await r.json(); } catch (e) { return null; } }
  const rd = r.body.getReader(), dec = new TextDecoder(); let buf = '', out = null;
  for (;;) {
    const { done, value } = await rd.read();
    buf += done ? dec.decode() : dec.decode(value, { stream: true });
    const lines = buf.split('\n'); buf = done ? '' : lines.pop();
    for (const ln of lines) {
      if (!ln.trim()) continue;
      const o = JSON.parse(ln);
      if (o.early) renderEarly(o.early); else if (o.done) out = o.done; else if (o.error) out = o;
    }
    if (done) return out || { error: 'AI 답이 중간에 끊겼습니다. 다시 해 주세요.' };
  }
}
function renderEarly(e) {
  const [vt, vc] = VERD[e.verdict] || VERD.unclear;
  $('aiGo').textContent = '근거 정리 중…';
  $('aiOut').innerHTML = `<section class="verdict ${vc}"><div class="vt">${vt}</div><div>${esc(e.summary || '')}</div><div class="hint">이유와 필요한 조건, 근거 원문을 정리하는 중입니다. 근거를 보기 전에는 결론만으로 판단하지 마세요.</div></section>`;
}
function renderVerdict(d, keys) {
  const [vt, vc] = VERD[d.verdict] || VERD.unclear;
  const li = a => (a || []).filter(Boolean).map(x => `<li>${esc(x)}</li>`).join('');
  const basis = (d.basis || []).map(b => {
    const it = BYK.get(b.key); const k = (b.key || '').split('_');
    const link = it ? `<a href="${HIRA}mtgHmeDd=${esc(k[0])}&sno=${esc(k[1])}&mtgMtrRegSno=${esc(k[2])}" target="_blank" rel="noopener">${esc(it.t)} ↗</a>` : '';
    return `<li><blockquote>${esc(b.quote)}</blockquote>${esc(b.meaning)}<div class="src">${b.verified ? '<span class="badge b-ok">원문과 일치</span>' : '<span class="badge b-no">원문에서 못 찾음 · 직접 확인</span>'} ${link}</div></li>`;
  }).join('');
  const ST = { unmet: ['b-no', '✕ 안 맞음'], unknown: ['b-rev', '? 확인 필요'], met: ['b-ok', '✓ 맞음'] };   // 안 맞는 것부터
  const conds = Object.entries(ST).flatMap(([s, [cl, nm]]) => (d.conditions || []).filter(c => c.status === s)
    .map(c => `<li><span class="badge ${cl}">${nm}</span> ${esc(c.text)}${c.now ? ` <small class="hint">→ ${esc(c.now)}</small>` : ''}</li>`)).join('');
  $('aiOut').innerHTML = `<section class="verdict ${vc}">
    <div class="vt">${vt}</div><div>${esc(d.summary || '')}</div>
    ${li(d.reasons) ? `<h3>${d.verdict === 'risk' ? '왜 삭감 위험인가요' : '왜 애매한가요'}</h3><ul>${li(d.reasons)}</ul>` : ''}
    ${li(d.ways) ? `<h3>이런 경우라면 급여가 가능해요</h3><ul>${li(d.ways)}</ul><div class="hint">환자가 실제로 해당할 때만 적용됩니다.</div>` : ''}
    ${conds ? `<h3>조건 하나씩 보기</h3><ul>${conds}</ul>` : ''}
    ${basis ? `<h3>근거 원문</h3><ul>${basis}</ul>` : ''}
    ${!conds && (d.missing || []).length ? `<h3>빠졌거나 확인할 조건</h3><ul>${li(d.missing)}</ul>` : ''}
    ${d.chart_note ? `<h3>차트에 적어 두면 좋은 문구</h3><div class="note" id="aiNote">${esc(d.chart_note)}</div><div class="row"><button class="ghost" type="button" id="aiCopy">문구 복사</button><span class="hint">[ ] 부분은 실제 내용으로 채우세요.</span></div>` : ''}
    ${(d.cautions || []).length ? `<h3>주의</h3><ul>${li(d.cautions)}</ul>` : ''}
    <div class="disc">${d.track === 'free' ? '무료 판정 (Gemma 4) · 작은 모델이라 근거 원문과 차트 문구를 꼭 확인하세요 · ' : d.track === 'own' ? '본인 키 판정 (Claude) · ' : ''}참고용 · 기준 ${keys.length}건으로 판정 · 실제 심사와 다를 수 있습니다.</div></section>`;
  const c = $('aiCopy'); if (c) c.onclick = async () => { try { await navigator.clipboard.writeText(d.chart_note); c.textContent = '복사됨'; } catch (e) { c.textContent = '복사 실패'; } };
}

/* ── 진료 기록지: 붙여넣은 글이나 캡처 그림(글자 인식)을 넣으면 개인정보를 [가림] 처리 ──
   그림은 이 컴퓨터 안에서 읽고(tesseract), 밖으로 보내지 않음. 보내는 것은 가린 뒤의 글뿐. */
const M = '[가림]';
function maskPII(t) {
  return String(t)
    .replace(/\d{6}\s*[-–]?\s*[1-8](\d{6}|\*{6}|[*xX]{6})/g, M)                                    // 주민번호
    .replace(/\b01[016789][-\s.]?\d{3,4}[-\s.]?\d{4}\b/g, M).replace(/\b0\d{1,2}[-\s.]\d{3,4}[-\s.]\d{4}\b/g, M)   // 전화
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, M)
    .replace(/((?:성명|이름|환자명|환자\s*이름|수진자|보호자)\s*[:：=]?\s*)([가-힣]{2,4}|[A-Za-z]+(?:\s[A-Za-z]+){0,2})(?=[\s,/()\[\]|]|$)/g, '$1' + M)
    .replace(/((?:등록번호|차트번호|병록번호|환자번호|ID|접수번호|수진번호)\s*[:：=#]?\s*)[A-Za-z]?\d[\d-]{3,}/gi, '$1' + M)
    .replace(/((?:생년월일|생일|DOB)\s*[:：=]?\s*)[\d.\-/년월일\s]{6,14}/gi, '$1' + M + ' ')
    .replace(/((?:주소)\s*[:：=]?\s*)[^\n]{4,}/g, '$1' + M)
    .replace(/(?<![\d.])\d{8,}(?![\d.])/g, M);                                                       // 긴 숫자(등록번호 등)
}
function setNote(t, how) {
  const m = maskPII(t); $('pNote').value = m.slice(0, 4000);
  const n = (m.match(/\[가림\]/g) || []).length;
  $('noteMsg').textContent = (how === 'ocr' ? '캡처 글자를 읽었습니다. 틀린 글자는 고쳐 주세요. ' : '') + (n ? `개인정보로 보이는 ${n}곳을 [가림] 처리했습니다. ` : '') + '이름 등 남은 개인정보가 없는지 확인한 뒤 판정하세요.' + (m.length > 4000 ? ' (4,000자까지만 씁니다)' : '');
}
const loadScript = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error(src)); document.head.appendChild(s); });
const VEND = CFG.vendor || 'vendor/';
let ocrW = null, ocrBusy = false;
function ocrWorker() {
  if (!ocrW) ocrW = (async () => {
    const u = p => new URL(VEND + p, location.href).href;
    if (!window.Tesseract) await loadScript(u('ocr/tesseract.min.js'));
    return Tesseract.createWorker(['kor', 'eng'], 1, { workerPath: u('ocr/worker.min.js'), corePath: u('ocr/'), langPath: u('ocr/'), gzip: !IS_EXT, workerBlobURL: !IS_EXT,
      logger: m => { if (m.status === 'recognizing text') $('noteMsg').textContent = `글자 읽는 중… ${Math.round((m.progress || 0) * 100)}%`; } });
  })();
  ocrW.catch(() => { ocrW = null; });
  return ocrW;
}
async function ocrNote(file) {
  if (!file || ocrBusy) return; ocrBusy = true;
  $('noteMsg').textContent = '글자 인식 준비 중… (처음 한 번은 10초쯤 걸립니다)';
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.max(1, Math.min(2, 3600 / Math.max(bmp.width, bmp.height))), c = document.createElement('canvas');   // 화면 캡처 글자는 작아서 2배로 읽음
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.filter = 'grayscale(1)'; g.drawImage(bmp, 0, 0, c.width, c.height);
    const { data } = await (await ocrWorker()).recognize(c);
    const prev = $('pNote').value.trim();
    setNote((prev ? prev + '\n' : '') + ((data && data.text) || '').trim(), 'ocr');
  } catch (e) { $('noteMsg').textContent = '글자를 읽지 못했습니다: ' + (e && e.message || e); }
  finally { ocrBusy = false; }
}
{
  const cz = $('noteCap'), img = items => { for (const it of items || []) if (it.kind === 'file' && /^image\//.test(it.type)) return it.getAsFile(); return null; };
  cz.addEventListener('click', e => { if (e.target.id !== 'noteFile') cz.focus(); });
  cz.addEventListener('paste', e => { const f = img(e.clipboardData && e.clipboardData.items); if (f) { e.preventDefault(); ocrNote(f); } else { const t = e.clipboardData.getData('text'); if (t) { e.preventDefault(); setNote(($('pNote').value.trim() + '\n' + t).trim()); } } });
  cz.addEventListener('dragover', e => { e.preventDefault(); cz.classList.add('drag'); });
  cz.addEventListener('dragleave', () => cz.classList.remove('drag'));
  cz.addEventListener('drop', e => { e.preventDefault(); cz.classList.remove('drag'); const f = [...(e.dataTransfer.files || [])].find(f => /^image\//.test(f.type)); if (f) ocrNote(f); });
  $('noteFile').addEventListener('click', () => $('noteFileIn').click());
  $('noteFileIn').addEventListener('change', e => { ocrNote(e.target.files[0]); e.target.value = ''; });
  $('pNote').addEventListener('paste', e => {
    const f = img(e.clipboardData && e.clipboardData.items); if (f) { e.preventDefault(); ocrNote(f); return; }
    setTimeout(() => setNote($('pNote').value), 0);
  });
}

function aiClear() { for (const id of Object.values(PF)) $(id).value = ''; setSel([]); AI.manual = false; renderSel(); $('aiOut').innerHTML = ''; $('noteMsg').textContent = '붙여넣으면 이름·주민번호·등록번호·연락처를 자동으로 [가림] 처리합니다. 보내기 전에 남은 개인정보가 없는지 꼭 확인하세요.'; }

$('res').addEventListener('click', e => { const b = e.target.closest('.pick'); if (b) { e.preventDefault(); togglePick(b.dataset.k); } });   // 제목 줄 안의 버튼이라 펼쳐지지 않게
$('aiSel').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.k) toggleUsed(b.dataset.k); else { listN += 10; renderSel(); }
});
let aiTimer = 0;
$('pTest').addEventListener('input', () => { clearTimeout(aiTimer); aiTimer = setTimeout(renderSel, 150); });
$('aiGo').addEventListener('click', judge);
$('aiClear').addEventListener('click', aiClear);
$('ai').addEventListener('toggle', syncAI);
$('aiKey').addEventListener('input', showTrack);
$('ai').hidden = !CFG.ai;
try { const sk = localStorage.getItem(KEY_LS); if (sk && !sk.startsWith('sk-ant-')) localStorage.removeItem(KEY_LS); /* 크롬이 키 칸에 잘못 채운 로그인 비밀번호가 남았으면 지움 */ else if (sk) { $('aiKey').value = sk; $('aiKeySave').checked = true; } } catch (e) {}
showTrack();

loadData().then(d => {
  if (!d) { $('msg').textContent = '자료를 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.'; return; }
  D = d; build();
  const p = new URLSearchParams(location.search).get('q'); if (p) { $('q').value = p; }
  run();
  document.dispatchEvent(new Event('crit-data'));   // 조건 체크(check.js)가 원문을 보여 줄 수 있게 알림
});
