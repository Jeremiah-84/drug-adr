/* 급여 조건 체크 확장 전용: 화면에서 읽은 줄(scan.js 의 toLines) 가운데 고른 검사·약의 조건에 쓰는 값만 찾음 (AI 없음, 순수 함수).
   - 값이 하나로 정해질 때만 채움. 날짜가 있으면 가장 최근 것, 날짜 없이 값이 여러 개면 채우지 않고 note 로 알림.
   - 조건에 「안 맞음」이 되는 답은 화면만 보고 정하지 않음 (예: T-score 가 -2.5 보다 높으면 note 만 남김).
   돌려주는 것: { got: { 질문key: { v, why } }, notes: [글], miss: [못 찾은 값 이름] } */
(function (root) {
'use strict';
const NUM = '[-−–‐]?\\d+(?:\\.\\d+)?';
const toN = s => parseFloat(s.replace(/[−–‐]/, '-'));
const RANGE = /^\s*[-−]?\d+(\.\d+)?\s*[~～\-–]\s*[-−]?\d/;            // 0-30 같은 참고치
const SKIP = /(알레르기|알러지|allerg|부작용|금기|가족력|FHx)/i;

/* 날짜: 2026-03-02, 2026년 3월 2일, 26.03.02 */
function dateIn(t, now) {
  const out = [];
  for (const m of t.matchAll(/(?<![\d.\-/])((?:20)?\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})(?![\d])/g)) {
    const d = new Date(m[1].length === 2 ? 2000 + +m[1] : +m[1], +m[2] - 1, +m[3]);
    if (+m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31 && d <= now && d.getFullYear() > 1999) out.push(d);
  }
  return out;
}
const fmt = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const over = (a, b) => a.x < b.x + Math.max(b.w, 24) && a.x + a.w > b.x - 4;   // 같은 세로줄
/* 그 값의 날짜: 같은 줄에 하나뿐인 날짜 → 같은 세로줄 위쪽 머리글의 날짜 */
function dateFor(lines, li, cell, now) {
  const same = dateIn(lines[li].cells.map(c => c.t).join(' | '), now);
  if (same.length) return same.length === 1 ? same[0] : null;
  for (let k = li - 1; k >= Math.max(0, li - 15); k--) { const c = lines[k].cells.find(q => over(q, cell) && dateIn(q.t, now).length === 1); if (c) return dateIn(c.t, now)[0]; }
  return null;
}
/* 이름표 → 숫자. 같은 칸 → 오른쪽 칸(들) → 없으면 표 머리글로 보고 아래 칸 */
function findNum(lines, label, okv, now, bad) {
  const hits = [], tail = new RegExp(`^\\s*(?:점수|총점|결과|검사|score|total|stage|단계|class|grade)?\\s*[:：=(\\[]?\\s*(${NUM})(?![\\d])(.*)$`, 'i');
  const add = (n, li, cell, why) => { if (okv(n)) hits.push({ n, d: dateFor(lines, li, cell, now), why: why.trim().slice(0, 60) }); };
  const take = (t, li, cell, pre) => {
    if (RANGE.test(t) || dateIn(t.slice(0, 14), now).length) return false;
    const m = tail.exec(t); if (!m) return false;
    const full = /^\s*점?\s*만점(?:에|의|중)?\s*(\d+(?:\.\d+)?)/.exec(m[2]), next = new RegExp(`^\\s*점?\\s*(?:→|->|=>|⇒)\\s*(${NUM})`).exec(m[2]);
    if (bad && bad.tail.test(m[2])) return true;
    add(toN(full ? full[1] : m[1]), li, cell, pre + ' ' + (full ? full[1] : m[1]));
    if (next) add(toN(next[1]), li, cell, pre + ' ' + next[1]);
    return true;
  };
  lines.forEach((L, li) => {
    const s = L.cells.map(c => c.t).join(' | '); if (SKIP.test(s) || (bad && bad.line.test(s))) return;
    L.cells.forEach((c, ci) => {
      for (const m of c.t.matchAll(label)) {
        const rest = c.t.slice(m.index + m[0].length), name = m[0].trim();
        if (rest.replace(/[\s:：=()\[\].]/g, '')) { take(rest, li, c, name); continue; }
        let found = false;
        for (let k = ci + 1; k < Math.min(L.cells.length, ci + 7); k++) {   // 날짜별로 옆으로 늘어선 결과표까지
          const q = L.cells[k]; if (RANGE.test(q.t) || dateIn(q.t, now).length) { if (found) break; continue; }
          if (!/^\s*[-−]?\d/.test(q.t)) { if (found || k > ci + 1) break; continue; }
          if (take(q.t, li, q, name)) found = true;
          if (!lines.slice(Math.max(0, li - 15), li).some(P => P.cells.some(h => over(h, q) && dateIn(h.t, now).length))) break;   // 날짜 머리글이 없으면 첫 값만
        }
        if (found) continue;
        for (let k = li + 1, miss = 0; k < lines.length && miss < 2; k++) { const b = lines[k].cells.find(q => over(q, c)); if (b && take(b.t, k, b, name)) miss = 0; else miss++; }
      }
    });
  });
  return hits;
}
/* 여러 값 중 하나로: 모두 같으면 그 값, 모두 날짜가 있으면 최근 값, 아니면 정하지 않음 */
function settle(hits, name, notes) {
  if (!hits.length) return null;
  const vs = [...new Set(hits.map(h => h.n))], dated = hits.filter(h => h.d).sort((a, b) => b.d - a.d);
  if (vs.length === 1) return dated[0] || hits[0];
  if (dated.length === hits.length) { const top = dated.filter(h => +h.d === +dated[0].d); if (new Set(top.map(h => h.n)).size === 1) return top[0]; }
  notes.push(`${name} 값이 여러 개 보여서 채우지 않았습니다 (${vs.join(', ')}). 맞는 값을 넣어 주세요.`);
  return null;
}
const why = h => h.why + (h.d ? ` · ${fmt(h.d)}` : '');

/* 골밀도 T-score: 요추 평균과 대퇴 전체·경부만. 낱개 요추, 손목·발꿈치, Ward·전자부는 뺌 */
const PERI = /(손목|요골|전완|forearm|radius|wrist|발꿈치|종골|calcan|heel|말단)/i, SUBR = /(ward|troch|shaft|inter\b|전자부)/i, ONEL = /^\s*L\s?[1-5]\s*$/i;
function tscores(lines, now) {
  const hits = [], T = /T\s?[-–]?\s?(?:score|점수|값)/gi, val = /(?<![\d.])([-−–‐]?\d\.\d{1,2})(?!\d)/g;
  const add = (t, li, cell) => { const n = toN(t); if (n >= -7 && n <= 6) hits.push({ n, d: dateFor(lines, li, cell, now), why: 'T-score ' + n }); };
  lines.forEach((L, li) => {
    const s = L.cells.map(c => c.t).join(' | '); if (SKIP.test(s)) return;
    const hs = L.cells.filter(c => new RegExp(T.source, 'i').test(c.t)); if (!hs.length) return;
    for (const c of hs) {
      const at = c.t.search(new RegExp(T.source, 'i')), rest = c.t.slice(at).replace(new RegExp('^' + T.source, 'i'), '').split(/Z\s?[-–]?\s?score/i)[0];
      if (/[<>≤≥]|이하|미만|이상|초과/.test(rest.slice(0, 14))) continue;          // 기준을 설명하는 글
      const vals = [...rest.matchAll(val)];
      if (vals.length) { for (const m of vals) { const pre = rest.slice(0, m.index).split(/[,;/]/).pop(); if (!PERI.test(pre) && !SUBR.test(pre) && !PERI.test(c.t.slice(0, at)) && !ONEL.test(pre)) add(m[1], li, c); } continue; }
      const nx = L.cells[L.cells.indexOf(c) + 1];
      if (nx && new RegExp(`^\\s*${val.source}`).test(nx.t)) { if (!PERI.test(s) && !SUBR.test(s) && !ONEL.test(L.cells[0].t)) add(nx.t.match(new RegExp(val.source))[1], li, nx); continue; }
      for (let k = li + 1, miss = 0; k < lines.length && miss < 2; k++) {         // 표 머리글 아래
        const b = lines[k].cells.find(q => over(q, c)), m = b && new RegExp(`^\\s*${val.source}`).exec(b.t); if (!m) { miss++; continue; }
        miss = 0; const nm = lines[k].cells[0].t; if (b === lines[k].cells[0] || !(PERI.test(nm) || SUBR.test(nm) || ONEL.test(nm))) add(m[1], k, b);
      }
    }
  });
  const dated = hits.filter(h => h.d);
  const use = dated.length === hits.length && hits.length ? hits.filter(h => +h.d === Math.max(...dated.map(x => +x.d))) : hits;
  if (!use.length) return null;
  const lo = use.reduce((a, b) => b.n < a.n ? b : a), all = [...new Set(use.map(h => h.n))];
  return { n: lo.n, d: lo.d, why: `T-score ${lo.n}` + (all.length > 1 ? ` (보이는 ${all.join(', ')} 중 가장 낮은 값)` : '') };
}

/* 약 이름 → 보기. 함수는 (이름, 그 줄) 을 받아 보기 값을 돌려주거나 null */
const INJ = /(주사|주\s?\d|주$|주\(|inj|iv\b|수액|프리필드|시린지|펜)/i, PATCH = /(패취|패치|patch|TDS)/i;
const RX = {
  dem: t => /(도네페질|donepezil|아리셉트)/i.test(t) && /(메만틴|memantine)/i.test(t) ? 'combo' : /(donepezil|도네페질|아리셉트)/i.test(t) ? (/(?<![\d.])23\s*(mg|밀리|\/)/i.test(t) ? 'don23' : /(?<![\d.])3\s*(mg|밀리)/i.test(t) ? 'don3' : 'don')
    : /(memantine|메만틴|에빅사)/i.test(t) ? 'mem' : /(galantamine|갈란타민|레미닐)/i.test(t) ? 'gal' : /(rivastigmine|리바스티그민|엑셀론)/i.test(t) ? (PATCH.test(t) ? 'rivp' : /(캡슐|cap)/i.test(t) ? 'rivc' : null) : null,
  psy: t => /(zolpidem|zaleplon|졸피뎀|잘레플론|스틸녹스)/i.test(t) ? 'zol' : /(triazolam|트리아졸람|할시온)/i.test(t) ? 'tri' : /(chloral|클로랄|포크랄)/i.test(t) ? 'chl' : /(clonazepam|클로나제팜|리보트릴|phenobarbital|페노바르비탈)/i.test(t) ? 'non'
    : /(alprazolam|bromazepam|chlordiazepoxide|clobazam|clorazepate|clotiazepam|diazepam|loflazepate|etizolam|flunitrazepam|flurazepam|lorazepam|mexazolam|midazolam|eszopiclone|알프라졸람|브로마제팜|클로바잠|클로티아제팜|디아제팜|로플라제프|에티졸람|플루니트라제팜|플루라제팜|로라제팜|멕사졸람|에스조피클론|자낙스|아티반)/i.test(t) ? 'std' : null,
  fq: t => /(levofloxacin|레보플록사신|크라비트)/i.test(t) ? (INJ.test(t) ? 'inj' : 'levo') : INJ.test(t) ? null : /(ciprofloxacin|시프로플록사신|씨프로)/i.test(t) ? 'cipro' : /(moxifloxacin|목시플록사신|아벨록스)/i.test(t) ? 'moxi'
    : /(gemifloxacin|제미플록사신|팩티브)/i.test(t) ? 'gemi' : /(zabofloxacin|자보플록사신|자보란테)/i.test(t) ? 'zabo' : /((?<!lev)ofloxacin|(?<!레)(?<!레보)오플록사신)/i.test(t) ? 'oflo' : null,
  bpo: t => INJ.test(t) ? null : /(alendron|알렌드론|포사맥스)/i.test(t) ? 'ale' : /(risedron|리세드론|악토넬)/i.test(t) ? 'ris' : /(ibandron|이반드론|본비바)/i.test(t) ? 'bis' : /(raloxifene|bazedoxifene|라록시펜|바제독시펜|에비스타|비비안트)/i.test(t) ? 'serm' : /(alfacalcidol|calcitriol|알파칼시돌|칼시트리올|원알파)/i.test(t) ? 'avd' : null,
  binj: t => /(denosumab|데노수맙|프롤리아)/i.test(t) ? 'dmab' : /(romosozumab|로모소주맙|이베니티)/i.test(t) ? 'romo' : /(테리본)/i.test(t) ? 'tera' : /(teriparatide|테리파라타이드|포스테오)/i.test(t) ? (/(acetate|아세트산|초산)/i.test(t) ? 'tera' : 'teri')
    : /(zoledron|졸레드론|아클라스타)/i.test(t) && !/(?<![\d.])4\s*(mg|밀리)/i.test(t) ? 'zol' : /(ibandron|이반드론|본비바)/i.test(t) && INJ.test(t) ? 'bpi' : /(elcatonin|엘카토닌)/i.test(t) ? 'elc' : null,
};
/* 그 약 줄의 처방 일수: 「일수」 머리글 아래 칸, 또는 같은 줄의 「30일」 (1일 3회, 3일 전 등은 제외) */
function daysOf(lines, li) {
  const L = lines[li];
  for (let k = li - 1; k >= 0 && k > li - 30; k--) {
    const h = lines[k].cells.find(q => /^(일수|투여\s*일수|처방\s*일수|총\s*일수|투약\s*일수|Days?)$/i.test(q.t.trim()));
    if (h) { const c = L.cells.find(q => over(q, h)), m = c && /^\s*(\d{1,3})\s*일?\s*$/.exec(c.t); if (m) return +m[1]; break; }
  }
  const m = [...L.cells.map(c => c.t).join(' | ').matchAll(/(?<![\d.\-/월])\s?(\d{1,3})\s*(?:일(?:분|치|간)?|days?)(?![가-힣A-Za-z])(?!\s*(?:\d\s*회|전|후|째|마다|간격|\d\s*(?:정|T\b|cap)))/gi)];
  return m.length === 1 ? +m[0][1] : null;
}

const WANT = { sna: ['MMSE', 'CDR 또는 GDS'], dem: ['약 이름', 'MMSE', 'CDR 또는 GDS', '평가 날짜'], psg: ['Epworth 점수, BMI, 과거력'], dxa: ['지난 T-score'], bpo: ['약 이름', 'T-score'], binj: ['약 이름', 'T-score'], psy: ['약 이름', '처방 일수'], fq: ['약 이름'], hbsag: ['HBsAg 측정값 (중화검사)'] };

/* id: 고른 검사, frames: 화면 틀마다의 줄, o: { hx, dx, meds:[{t,ing}], now } */
function readValues(id, frames, o) {
  const now = (o && o.now) || new Date(), got = {}, notes = [], seen = new Set();
  const each = f => frames.flatMap(f), one = (label, okv, name, bad) => settle(each(L => findNum(L, label, okv, now, bad)), name, notes);
  const put = (k, v, w) => { if (v !== undefined && v !== null) got[k] = { v, why: w }; };

  if (id === 'sna' || id === 'dem') {
    const mm = one(/(?<![A-Za-z])(?:K\s?-\s?)?MMSE(?:\s?[-~]\s?(?:KC|DS|K|2(?!\d)))?(?![A-Za-z])/gi, n => n >= 0 && n <= 30 && Number.isInteger(n), 'MMSE');
    const cdr = one(/(?<![A-Za-z])(?:global\s*)?CDR(?:\s?-?\s?GS)?(?![A-Za-z])(?!\s*[-(]?\s*(?:SB|SOB|sum))/gi, n => [0, 0.5, 1, 2, 3, 4, 5].includes(n), 'CDR');
    const gds = one(/(?<![A-Za-z])GDS(?![A-Za-z])(?!\s*-?\s*(?:SF|K|15|30))/gi, n => n >= 1 && n <= 7 && Number.isInteger(n), 'GDS', { line: /(우울|depress)/i, tail: /^\s*점?\s*\/\s*(?:15|30)/ })   ;   // 노인우울척도(GDS)와 구별
    if (mm) { put('mm', mm.n, why(mm)); seen.add('MMSE'); }
    if (cdr) put('cdr', String(Math.min(3, cdr.n)), why(cdr));
    if (gds) put('gds', String(gds.n), why(gds));
    if (cdr || gds) seen.add('CDR 또는 GDS');
    const g = [cdr, gds].filter(h => h && h.d).map(h => +h.d);
    if (id === 'dem' && mm && mm.d && g.length) {   // 두 검사가 모두 있어야 한 번의 평가. 더 오래된 쪽 날짜로 셈
      const d = new Date(Math.min(+mm.d, Math.max(...g))), lim = m => new Date(d.getFullYear(), d.getMonth() + m, d.getDate(), 23, 59, 59);
      put('ev', now <= lim(12) ? '12' : now <= lim(36) ? '36' : 'over', `평가일 ${fmt(d)}`); seen.add('평가 날짜');
    }
  }
  if (id === 'psg') {
    const e = one(/(?<![A-Za-z])(?:Epworth(?:\s*sleepiness\s*scale)?|ESS)(?![A-Za-z])/gi, n => n >= 0 && n <= 24 && Number.isInteger(n), 'Epworth 점수');
    if (e) put('ess', e.n, why(e));
    const b = one(/(?<![A-Za-z])BMI(?![A-Za-z])|체질량\s*지수/gi, n => n > 10 && n < 80, 'BMI'), r = [], w = [];
    if (b && b.n >= 30) { r.push('bmi'); w.push(why(b)); }
    const hx = ((o && o.hx) || []).filter(t => !/[+\-−]\s*\/\s*[+\-−]/.test(t)).join(', ');   // HTN/DM (-/+) 꼴은 헷갈리므로 읽지 않음
    for (const [k, re, nm] of [['htn', /(?<![A-Za-z])(?:HTN|HBP|hypertension)|고혈압/gi, '고혈압'], ['dm', /(?<![A-Za-z])DM(?![A-Za-z])|diabetes|당뇨/gi, '당뇨'], ['cva', /(?<![A-Za-z])(?:CVA|stroke|TIA)(?![A-Za-z])|뇌졸중|뇌경색|뇌출혈/gi, '뇌혈관질환'], ['hd', /(?<![A-Za-z])(?:CAD|MI|AF|HF|angina)(?![A-Za-z])|협심증|심근경색|심부전|심방세동/gi, '심장질환']])
      for (const m of hx.matchAll(re)) {
        const aft = hx.slice(m.index + m[0].length), bef = hx.slice(Math.max(0, m.index - 10), m.index);
        if (/^[^,;]{0,8}?(?:\(\s*[-−–xX]\s*\)|없|음성|부정|neg|의심|r\/o)|^\s*[:：]?\s*[-−–]/i.test(aft) || /(no|denie[sd]|without|r\/o)\s*$/i.test(bef)) continue;
        if (!r.includes(k)) { r.push(k); w.push(`과거력 ${nm}`); }
      }
    if (r.length) put('risk', r, w.join(', '));
    const mp = one(/Mallampati(?:\s*(?:class|grade|score))?/gi, n => n >= 1 && n <= 4, 'Mallampati');
    if (mp && mp.n >= 3) put('mal', 'y', why(mp));
    if (e || b || r.length) seen.add(WANT.psg[0]);
  }
  if (id === 'dxa' || id === 'bpo' || id === 'binj') {
    const ts = frames.map(L => tscores(L, now)).filter(Boolean), t = ts.length ? ts.reduce((a, b) => b.n < a.n ? b : a) : null;
    if (t) {
      const w = why(t); seen.add('T-score'); seen.add('지난 T-score');
      if (id === 'dxa') put('last', t.n >= -1 ? 'nl' : t.n > -3 ? 'mid' : 'lo', w);
      else if (t.n <= -2.5) { if (/(?<![A-Z0-9])M80/i.test((o && o.dx) || '')) notes.push(`화면의 ${w}: 골절 상병(M80)이 있어 투여 근거는 골절로 두었습니다.`); else put('why', 't25', w); put('t', 'y', w); }
      else notes.push(`화면의 ${w} 는 -2.5 이하가 아닙니다. 투여 근거를 직접 골라 주세요.`);
      if (id === 'bpo' && t.n <= -1) put('t1', 'y', w);
    }
  }
  if (id === 'hbsag') { const h = one(/HBs\s?Ag/gi, n => n >= 0, 'HBsAg'); if (h) { put('val', h.n, why(h)); seen.add(WANT.hbsag[0]); } }
  if (RX[id]) {
    const f = RX[id], hit = new Map(), meds = (o && o.meds) || [];
    frames.forEach(L => L.forEach((ln, li) => {
      if (SKIP.test(ln.cells.map(c => c.t).join(' '))) return;
      for (const c of ln.cells) { const ing = meds.filter(m => m.t === c.t).map(m => m.ing).join(' '), v = f(ing + ' ' + c.t); if (v && !hit.has(v)) hit.set(v, { t: c.t, L, li }); }
    }));
    if (hit.size === 1) {
      const [v, h] = [...hit][0]; put('drug', v, h.t.slice(0, 40)); seen.add('약 이름');
      if (id === 'psy') { const d = daysOf(h.L, h.li); if (d) { put('day', d, `${h.t.slice(0, 24)} · ${d}일`); seen.add('처방 일수'); } }
    } else if (hit.size > 1) { notes.push(`해당하는 약이 여러 개 보여서 고르지 않았습니다 (${[...hit.values()].map(h => h.t.slice(0, 24)).join(', ')}).`); seen.add('약 이름'); }
  }
  return { got, notes, miss: (WANT[id] || []).filter(w => !seen.has(w)) };
}
const api = { readValues, WANT };
if (typeof module !== 'undefined') module.exports = api; else root.CHECKVAL = api;
})(typeof window !== 'undefined' ? window : globalThis);
