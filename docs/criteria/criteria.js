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
const QUICK = ['두통 MRI', '뇌 MRI', '경도인지장애 MRI', '신경전도', '근전도', 'F파', '뇌파', '비디오뇌파', '수면다원', '신경인지기능', '신경학적 검사', '초음파', '발한 검사', '비타민 D', '갑상선 기능', '골밀도', '심장초음파', '복부초음파', '갑상선초음파', '수면내시경', '홀터', '당화알부민', '척추 MRI', '관상동맥 CT', '잠복결핵', 'OCT'];

const norm = s => (s || '').toLowerCase().replace(/[\s·ㆍ,()［］\[\]「」『』"'‘’“”\-_/.:]+/g, '');
let D = null, IDX = [], lastHits = [], shown = 0;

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
  $('ver').textContent = `자료 기준일 ${D.v} · 기준 ${D.items.length.toLocaleString()}건 (고시·심사지침)${D.cards && D.cards.length ? ` · 요약 카드 ${D.cards.length}개` : ''}`;
  $('msg').textContent = '검사 이름이나 상황을 입력하세요. 여러 단어를 띄어 쓰면 모두 들어간 기준을 찾습니다.';
  for (const q of QUICK) { const b = document.createElement('button'); b.className = 'qs'; b.type = 'button'; b.textContent = q; b.onclick = () => { $('q').value = q; b.closest('details').open = false; run(); }; $('quick').appendChild(b); }
}

function expand(term) {
  const n = norm(term); const alts = new Set([n]);
  for (const g of SYN) if (g[0] === n) g.slice(1).forEach(x => alts.add(norm(x)));
  return [...alts].filter(Boolean);
}

function search(q) {
  const terms = q.split(/\s+/).map(t => t.trim()).filter(Boolean).map(expand);
  if (!terms.length) return [];
  const onlyTest = $('onlyTest').checked, showOld = $('showOld').checked;
  const out = [];
  for (const r of IDX) {
    const it = r.it;
    if (onlyTest && !it.test) continue;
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
  if (!D.cards) return [];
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
      <span class="m"><span class="badge ${gc}">${gn}</span>${it.del ? '<span class="badge b-del">삭제됨</span>' : ''}${it.old ? '<span class="badge b-old">이전 판일 수 있음</span>' : ''}<span>${esc(it.b)}</span><span>게시 ${esc(it.d)}</span></span>
      <span class="snip">${hl(snippet(it, q), q)}</span></summary>
      <div class="body">${hl(it.x, q)}\n\n<a href="${url}" target="_blank" rel="noopener">심평원 원문 보기 ↗</a></div>`;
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
    $('res').innerHTML = ''; shown = 0;
    renderCards(q);
    if (!q) { lastHits = []; $('more').hidden = true; $('msg').textContent = '검사 이름이나 상황을 입력하세요. 여러 단어를 띄어 쓰면 모두 들어간 기준을 찾습니다.'; return; }
    lastHits = search(q);
    $('msg').textContent = lastHits.length ? `${lastHits.length.toLocaleString()}건 찾음 · 제목에 들어간 기준부터, 같은 순위면 최근 것부터 보여 줍니다.` : '찾은 기준이 없습니다. 다른 이름(예: MRI ↔ 자기공명)이나 검사 코드로 찾아보세요.' + ($('onlyTest').checked ? ' "검사 관련만"을 끄면 수술·처치 기준까지 찾습니다.' : '');
    renderMore(q);
  }, 120);
}

$('q').addEventListener('input', run);
$('onlyTest').addEventListener('change', run);
$('showOld').addEventListener('change', run);
$('more').addEventListener('click', () => renderMore($('q').value.trim()));
loadData().then(d => {
  if (!d) { $('msg').textContent = '자료를 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.'; return; }
  D = d; build();
  const p = new URLSearchParams(location.search).get('q'); if (p) { $('q').value = p; }
  run();
});
