/* 급여체크 확장 전용: 지금 열린 화면(EMR)의 글자를 한 번 읽어 나이대·성별·상병·과거력·약을 AI 판정 칸에 채움.
   - 읽은 글자는 이 컴퓨터 메모리에서만 쓰고 저장·전송하지 않음. 칸에 들어간 내용만 「판정하기」를 누를 때 criteria.js 가 보냄.
   - AI 없이 규칙으로만 찾음. 값이 여러 개면(예: 대기 환자 목록) 채우지 않고 고르게 함.
   - 이름·등록번호는 버림. 주민번호·생년월일은 나이·성별 계산에만 쓰고 버림.
   criteria.js 다음에 불러옴 ($, esc, DN, norm, maskPII, PF 를 함께 씀). */
'use strict';

/* 열린 화면 안에서 실행되는 함수. 실제로 보이는 글자만 위치와 함께 돌려줌 */
function readScreen() {
  const out = [], W = innerWidth, H = innerHeight, okCache = new Map();
  const styleOk = el => {
    if (okCache.has(el)) return okCache.get(el);
    const cs = getComputedStyle(el), up = el.parentElement;
    const ok = cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > 0.05 && (!up || cs.visibility === 'visible' && opacityOk(up));
    okCache.set(el, ok); return ok;
  };
  const opacityOk = el => { for (let e = el; e; e = e.parentElement) if (+getComputedStyle(e).opacity <= 0.05) return false; return true; };
  const alpha = c => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return 1; const p = m[1].split(/[,/ ]+/).filter(Boolean); return p.length > 3 ? parseFloat(p[3]) : 1; };
  // 다른 창(팝업)에 가려졌거나 스크롤 밖으로 잘린 글자는 제외. 복사 방지용 투명 막은 무시
  const visibleAt = (el, r, root) => {
    if (r.width < 1 || r.height < 1 || r.bottom <= 0 || r.right <= 0 || r.top >= H || r.left >= W) return false;
    for (let p = el; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
      if (getComputedStyle(p).overflow === 'visible') continue;
      const b = p.getBoundingClientRect(), cy = r.top + r.height / 2;
      if (cy < b.top || cy > b.bottom || r.left > b.right || r.right < b.left) return false;
    }
    const x = Math.min(W - 1, Math.max(0, r.left + Math.min(r.width / 2, 20))), y = Math.min(H - 1, Math.max(0, r.top + r.height / 2));
    for (const e of (root.elementsFromPoint ? root : document).elementsFromPoint(x, y)) {
      if (e === el || e.contains(el) || el.contains(e)) return true;
      const cs = getComputedStyle(e);
      if (+cs.opacity > 0.5 && (alpha(cs.backgroundColor) > 0.5 || /^(IMG|CANVAS|VIDEO|IFRAME)$/.test(e.tagName))) return false;
    }
    return true;
  };
  const add = (el, r, text, pre, root) => {
    if (!styleOk(el) || !visibleAt(el, r, root)) return;
    const f = /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || !!el.closest('td,dd,[role=gridcell],[role=cell]');
    const ls = pre ? text.split(/\r?\n/) : [text], lh = ls.length > 1 ? (parseFloat(getComputedStyle(el).lineHeight) || 18) : r.height;
    ls.forEach((t, i) => { t = t.replace(/\s+/g, ' ').trim(); if (t) out.push({ t: t.slice(0, 2000), x: r.left, y: r.top + i * lh, w: r.width, h: Math.min(r.height, lh), f }); });
  };
  const scan = root => {
    const skipEl = new Set(), skipTx = new Set();   // 고르지 않은 라디오·체크 상자의 이름표 (예: ○남 ●여 의 「남」)
    root.querySelectorAll('input[type=radio],input[type=checkbox]').forEach(e => {
      if (e.checked) return;
      if (e.labels && e.labels.length) e.labels.forEach(l => skipEl.add(l));
      else if (e.nextSibling) (e.nextSibling.nodeType === 3 ? skipTx : skipEl).add(e.nextSibling);
    });
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), rg = document.createRange(); let n;
    while ((n = tw.nextNode())) {
      if (!n.nodeValue.trim() || skipTx.has(n)) continue;
      const el = n.parentElement;
      if (!el || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|TEXTAREA|OPTION|TITLE)$/.test(el.tagName)) continue;
      let sk = false; for (let p = el; p && skipEl.size; p = p.parentElement) if (skipEl.has(p)) { sk = true; break; }
      if (sk) continue;
      rg.selectNodeContents(n); const r = [...rg.getClientRects()].find(q => q.width > 0.5); if (!r) continue;
      add(el, r, n.nodeValue, /^pre/.test(getComputedStyle(el).whiteSpace), root);
    }
    root.querySelectorAll('input,textarea,select').forEach(e => {
      if (/^(radio|checkbox|password|hidden|button|submit|reset|image|file|range|color)$/.test(e.type)) return;
      const v = e.tagName === 'SELECT' ? (e.selectedOptions[0] || {}).text : e.value;
      if (v && v.trim()) add(e, e.getBoundingClientRect(), v, e.tagName === 'TEXTAREA', root);
    });
    root.querySelectorAll('*').forEach(el => { if (el.shadowRoot) scan(el.shadowRoot); });
  };
  if (document.body) scan(document.body);
  return out;
}

/* 글자 조각 → 줄 → 칸. 같은 높이면 한 줄, 가까이 붙은 조각은 한 칸 */
function toLines(items) {
  const lines = [];
  for (const it of [...items].sort((a, b) => (a.y + a.h / 2) - (b.y + b.h / 2) || a.x - b.x)) {
    const cy = it.y + it.h / 2, L = lines[lines.length - 1];
    if (L && Math.abs(L.cy - cy) <= Math.max(4, Math.min(L.h, it.h) * 0.45)) L.raw.push(it);
    else lines.push({ cy, h: it.h, raw: [it] });
  }
  for (const L of lines) {
    L.cells = [];
    for (const it of L.raw.sort((a, b) => a.x - b.x)) {
      const c = L.cells[L.cells.length - 1];
      if (c && !c.f && !it.f && it.x - (c.x + c.w) < Math.max(4, it.h * 0.5)) { c.t += ' ' + it.t; c.w = it.x + it.w - c.x; }
      else L.cells.push({ ...it });
    }
    delete L.raw;
  }
  return lines;
}

const AGE_BANDS = [[6, '소아(만 6세 미만)'], [19, '소아·청소년(6~18세)'], [40, '19~39세'], [65, '40~64세'], [130, '65세 이상']];
const ageBand = a => (AGE_BANDS.find(b => a < b[0]) || [0, ''])[1];
const SEX_RE = '(?:남자|여자|남성|여성|남|여|Male|Female|M|F)';
const sexOf = s => /^(남|m$|male)/i.test(s) ? '남' : '여';
const ageAt = (y, m, d, now) => now.getFullYear() - y - (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d) ? 1 : 0);

// 병 이름으로 볼 만한 말 (사람 이름·검사 이름과 구별)
const DIS = /(통증|두통|편두통|요통|흉통|복통|통$|증$|증후군|병$|병증|질환|염$|압$|암$|당뇨|비만|빈혈|출혈|현훈|어지럼|부전|장애|마비|경련|발작|치매|간질|뇌전증|천식|습진|발진|발열|기침|실신|골절|탈구|염좌|손상|종양|신생물|궤양|결석|부종|경색|협착|폐쇄|탈출|저림|떨림|불면|우울|불안|이상$|상태$|감염|결핍|syndrome|disease|disorder|itis\b|pain|ache|osis\b|emia\b|pathy\b|infarct|stroke|dementia|epilep|seizure|migraine|hypertension|diabetes|palsy|fracture|insomnia|dizziness|vertigo|tremor|neuralgia)/i;
const NOT_DX = /(비타민|vitamin|검사|촬영|초음파|측정|분석|배양|처치|주사|수술|술$|료$|정$|캡슐|시럽|mg|ml|호실|병동|층$)/i;
const STATUS = /^(의증|확진|배제|추정|R\/O|r\/o)$/;
const NEXT_LABEL = /\s*(가족력|사회력|수술력|입원력|알레르기|알러지|현병력|주호소|주소증|투약|복용약|약물|흡연|음주|신체검진|C\.?C\.?|PI|FHx?|SHx?|PSHx?|ROS|P\/?E|Allergy|Medication|Imp(?:ression)?|Dx|Plan)\s*[:：].*$/i;
const HX = /^(?:[-•·*#\s]*)(과거\s*병력|과거력|병력|기저\s*질환|동반\s*질환|PMHx?|P\/H|PHx|Past\s*(?:medical\s*)?history|Underlying(?:\s*disease)?)\s*([:：]?)\s*(.*)$/i;
const DXL = /^(?:[-•·*#\s]*)(진단명|진단|상병명|주상병|부상병|상병|Dx|Diagnosis|Impression|Imp|Assessment)\s*[:：]\s*(.+)$/i;
const LABELISH = /^(과거력|가족력|사회력|수술력|현병력|주호소|투약|처방|검사|진단|상병|알레르기|기록|예약|결과|나이|성별|이름|성명|환자명|등록번호)[\s:：]*$/;

/* 읽은 조각들 → { ages:[{v,why}], sexes, dx:[글], hx:[글], drugs:[글] }. 화면 틀(frame)마다 따로 줄을 만듦 */
function extractPatient(frames, opt) {
  const { dn = new Map(), mask = x => x, now = new Date() } = opt || {};
  const S = { age: [], sex: [], yr: [] }, Wk = { age: [], sex: [], yr: [] }, dx = [], hx = [], drugs = [], meds = [], names = new Set();
  const put = (o, k, v, why) => { if (v && !o[k].some(x => x.v === v)) o[k].push({ v, why }); };
  const putAge = (o, a, why) => { a = +a; if (a >= 0 && a <= 120) { put(o, 'age', ageBand(a), why || `${a}세`); if (!o.yr.some(x => x.v === a)) o.yr.push({ v: a, why: why || '' }); } };
  const enNames = new Set([...dn.values()].filter(v => /^[a-z-]{6,}$/.test(v)));

  for (const items of frames) {
    const lines = toLines(items || []);
    lines.forEach((L, li) => {
      const s = L.cells.map(c => c.t).join(' | ');
      let m;
      /* 이름: 결과에서 지우려고만 모음 */
      for (const re of [/(?:성명|이름|환자명|수진자|보호자)[\s:：|]*([가-힣]{2,4})(?![가-힣])/g, new RegExp(`(?<![가-힣])([가-힣]{2,4})[\\s|(]{1,5}${SEX_RE}\\s*[/|,·]\\s*\\d{1,3}(?!\\d)`, 'g'), new RegExp(`(?<![가-힣])([가-힣]{2,4})[\\s|(]{1,5}\\d{1,3}\\s*세?\\s*[/|,·]\\s*${SEX_RE}(?![가-힣A-Za-z])`, 'g')])
        while ((m = re.exec(s))) if (!DIS.test(m[1]) && !LABELISH.test(m[1])) names.add(m[1]);

      /* 주민번호·생년월일 → 나이·성별만 계산 */
      const rrn = /(?<!\d)(\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])\s*[-–]\s*([1-8])(?=[\d*xX●•]|\s|$|\|)/g;
      while ((m = rrn.exec(s))) {
        const y = +m[1] + (/[1256]/.test(m[4]) ? 1900 : 2000);
        putAge(S, ageAt(y, +m[2], +m[3], now), '주민번호로 계산'); put(S, 'sex', +m[4] % 2 ? '남' : '여', '주민번호로 계산');
      }
      if ((m = /(?:생년월일|생일|DOB|Birth(?:\s*date)?)[\s:：|]*((?:19|20)\d{2})[.\-/년\s]{1,3}(\d{1,2})[.\-/월\s]{1,3}(\d{1,2})/i.exec(s))) putAge(S, ageAt(+m[1], +m[2], +m[3], now), '생년월일로 계산');

      /* 나이·성별이 붙어 있는 꼴: 남/67, F/45, 67세 / 여, (M, 67Y) */
      const B = '(?<![가-힣A-Za-z\\d/.-])', E = '(?![가-힣A-Za-z\\d])', YR = '(?:세|Y|yrs?|yo|y/o)';
      for (const [re, ai, si] of [
        [new RegExp(`${B}(${SEX_RE})\\s*[/|,·]?\\s*(?:만\\s*)?(\\d{1,3})\\s*${YR}(?![A-Za-z])`, 'gi'), 2, 1],
        [new RegExp(`${B}(${SEX_RE})\\s*/\\s*(\\d{1,3})(?![\\d./-])`, 'gi'), 2, 1],
        [new RegExp(`${B}(?:만\\s*)?(\\d{1,3})\\s*${YR}(?:\\s*\\d{1,2}\\s*(?:개월|M(?=\\s*[/|,)])))?\\s*[/|,·(]?\\s*(${SEX_RE})${E}`, 'gi'), 1, 2],
        [new RegExp(`${B}(\\d{1,3})\\s*/\\s*(${SEX_RE})${E}(?!/)`, 'gi'), 1, 2],
      ]) while ((m = re.exec(s))) { if (+m[ai] <= 120) { putAge(S, m[ai], `${sexOf(m[si])}/${+m[ai]}`); put(S, 'sex', sexOf(m[si]), `${sexOf(m[si])}/${+m[ai]}`); } }

      /* 이름표가 있는 꼴: 나이 67, 성별 | 여, 또는 표 머리글 아래 */
      L.cells.forEach((c, ci) => c.t.split(/[\s,/]+(?=(?:만\s*나이|나이|연령|Age|성별|Sex|Gender)\s*[:：])/i).forEach(part => {
        const lab = /^(만\s*나이|나이|연령|Age|성별|Sex|Gender)\s*[:：]?\s*(.*)$/i.exec(part); if (!lab) return;
        const isAge = /나이|연령|age/i.test(lab[1]);
        const take = t => {
          if (isAge) {
            const a = /^(?:만\s*)?(\d{1,3})\s*(세|Y|yrs?|yo|개월)?(?![\d.\-/%])/i.exec(t); if (!a) return false;
            putAge(S, a[2] === '개월' ? 0 : a[1], `나이 ${a[1]}${a[2] === '개월' ? '개월' : ''}`); return true;
          }
          const g = new RegExp(`^(${SEX_RE})(?![가-힣A-Za-z\\d])`, 'i').exec(t); if (!g) return false;
          put(S, 'sex', sexOf(g[1]), `성별 ${g[1]}`); return true;
        };
        if (lab[2]) { take(lab[2]); return; }
        const nx = L.cells[ci + 1]; if (nx && take(nx.t)) return;
        let miss = 0, y = L.cy;   // 표 머리글: 같은 세로줄 아래 값들을 모두 봄 (여러 명이면 고르게 됨)
        for (let k = li + 1; k < lines.length && miss < 2; k++) {
          if (lines[k].cy - y > Math.max(40, L.h * 3)) break;
          const b = lines[k].cells.find(q => q.x < c.x + Math.max(c.w, 24) && q.x + q.w > c.x - 4);
          if (b && take(b.t)) { miss = 0; y = lines[k].cy; } else miss++;
        }
      }));
      /* 약한 단서: 홀로 있는 67세, 67F (65세 이상·50세 때 같은 말은 제외) */
      const lone = /(?<![\d~\-.])(\d{1,3})\s*세(?!\s*(?:이상|미만|이하|초과|때|경|부터|까지|에|쯤|이후|이전|~|-|대))/g;
      if (!/(가족력|부친|모친|FHx?|이상|미만)/i.test(s)) while ((m = lone.exec(s))) putAge(Wk, m[1]);
      const mf = /(?<![A-Za-z\d.\/])(\d{2,3})\s?([MF])(?![A-Za-z\d\/])/g;
      while ((m = mf.exec(s))) { putAge(Wk, m[1], `${m[1]}${m[2]}`); put(Wk, 'sex', sexOf(m[2]), `${m[1]}${m[2]}`); }

      /* 상병: 코드 + 이름 */
      const clean = t => t.replace(/^[\s:：,.;)\]\-|]+|[\s:：,;(\[\-|]+$/g, '').replace(/(?:\s+|\s*[(\[])(주상병|부상병|주|부)\s*[)\]]?$/, '').trim();
      const nameOk = t => t.length >= 2 && t.length <= 80 && /[가-힣A-Za-z]{2}/.test(t) && !NOT_DX.test(t) && !STATUS.test(t) && !/^\d/.test(t) && !new RegExp(`^${SEX_RE}\\b|^(주상병|부상병|주|부|외래|입원)$`).test(t) && (DIS.test(t) || !/^[가-힣]{2,4}$/.test(t));
      const st = L.cells.map(c => c.t).find(t => STATUS.test(t.trim()));
      let coded = false;
      L.cells.forEach((c, ci) => {
        const re = /(?<![A-Za-z0-9.\-])([A-Z]\d{2}(?:\.\d{1,3}|\d{1,2})?)(?![A-Za-z0-9.\-])/g, hits = [...c.t.matchAll(re)];
        hits.forEach((h, hi) => {
          const code = h[1], after = clean(c.t.slice(h.index + code.length, hits[hi + 1] ? hits[hi + 1].index : undefined)), before = hi ? '' : clean(c.t.slice(0, h.index));
          const paren = /[(\[]\s*$/.test(c.t.slice(0, h.index));
          const nb = d => { const q = L.cells[ci + d]; return q && !/^[A-Z]\d{2}(\.?\d+)?$/.test(q.t) ? clean(q.t) : ''; };
          const own = paren ? [before.replace(DXL, '$2'), after] : [after, before.replace(DXL, '$2')];
          const alone = !after && !before;
          const cand = [...own, ...(alone ? [nb(1), nb(-1)] : [])].filter(Boolean);
          let nm = cand.find(nameOk) || '';
          if (cand[0] && NOT_DX.test(cand[0]) && !DIS.test(cand[0])) return;                 // 검사·약 코드 줄
          if (!nm && !/\./.test(code)) return;                                                // B12, 방 번호 등
          if (/^[A-Z]\d{4}$/.test(code) && !DIS.test(nm)) return;                             // 청구 코드(E6541 등)와 구별
          const v = code + (nm && ` ${nm}`) + (st && !nm.includes(st) ? ` (${st})` : '');
          coded = true;
          const i = dx.findIndex(q => q.split(' ')[0].replace('.', '') === code.replace('.', ''));
          if (i < 0) dx.push(v); else if (v.length > dx[i].length && !/ /.test(dx[i])) dx[i] = v;
        });
        const dl = DXL.exec(c.t);
        if (dl && !hits.length) { const v = clean(dl[2].replace(NEXT_LABEL, '')); if (v.length >= 2 && v.length <= 80 && !NOT_DX.test(v) && DIS.test(v) && !dx.includes(v)) dx.push(v); }

        /* 과거력 */
        const h = HX.exec(c.t);
        if (h) {
          let v = h[3]; const nx = L.cells[ci + 1];
          if (!h[2] && v) v = /^[()+\-]/.test(v) || DIS.test(v) || /\b(HTN|DM|CVA|CAD|CKD)\b/i.test(v) ? v : '';
          if (!v && nx && (h[2] || nx.f) && !LABELISH.test(nx.t)) v = nx.t;
          const parts = v ? [v.replace(NEXT_LABEL, '')] : [];
          if (h[2] || (nx && nx.f)) for (let k = li + 1; k < Math.min(lines.length, li + 9); k++) {   // 아래 줄에 이어 적은 목록
            const b = lines[k].cells.find(q => Math.abs(q.x - c.x) < 60 || (nx && Math.abs(q.x - nx.x) < 12));
            if (!b || lines[k].cy - lines[k - 1].cy > L.h * 2.6 || !(/^\s*([-•·*]|\d{1,2}[.)])\s*\S/.test(b.t) || (!parts.length && DIS.test(b.t) && !DXL.test(b.t) && !HX.test(b.t)))) break;
            parts.push(b.t.replace(/^\s*([-•·*]|\d{1,2}[.)])\s*/, '').replace(NEXT_LABEL, ''));
          }
          const t = parts.map(x => x.trim()).filter(Boolean).join(', ').slice(0, 300);
          if (t.length >= 2 && !LABELISH.test(t) && !hx.includes(t)) hx.push(t);
        }
      });

      /* 약: 식약처 약 이름표(dn)에 있는 이름만 */
      if (!coded && !/(알레르기|알러지|allerg|부작용|금기)/i.test(s)) for (const c of L.cells) {
        const words = c.t.split(/[\s,()\[\]\/+·|]+/).filter(Boolean);
        words.forEach((w, wi) => {
          const n = norm(w), hasDose = /^\d+(\.\d+)?(mg|mcg|g|ml|밀리|마이크로|정|캡슐|T|C)?/i.test(words[wi + 1] || '');
          let hit = null;
          for (let k = Math.min(n.length, 24); k >= 2 && !hit; k--) {
            const key = n.slice(0, k); if (!/^[가-힣]/.test(key) || !dn.has(key)) continue;
            const rest = n.slice(k), form = /^(염산염|황산염|칼슘|나트륨|이알|엑스알|엑스엘|에스알|씨알|오디)?(서방|장용|구강붕해|필름코팅|츄어블|속붕|분산)?(정|캡슐|캅셀|연질캡슐|시럽|현탁액|액|주사?|패취|패치|크림|연고|겔|점안액|흡입제|산|과립)\d*[a-z가-힣]*$/i.test(rest) || /^\d+(mg|mcg|g|ml|밀리그램|밀리그람)?$/i.test(rest);
            if (form || (!rest && (k >= 4 || (k === 3 && hasDose)))) hit = [key, dn.get(key)];
          }
          if (!hit && /^[a-z-]{6,}$/i.test(w) && enNames.has(w.toLowerCase())) hit = [w, w.toLowerCase()];
          if (!hit || /^(glucose|calcium|sodium|potassium|magnesium|albumin|creatinine|oxygen|water|thrombin|heparin|urea|ferritin|cortisol|iodine|protein|estradiol|progesterone|testosterone|insulin)$/i.test(hit[1])) return;
          meds.push({ t: c.t, ing: hit[1] });
          const v = /^[a-z]/i.test(hit[0]) ? hit[1] : `${hit[0]}(${hit[1]})`;
          if (!drugs.some(q => q === v || q.endsWith(`(${hit[1]})`) || q === hit[1])) drugs.push(v);
        });
      }
    });
  }
  const scrub = t => { t = mask(t); for (const n of names) t = t.replace(new RegExp(`(?<![가-힣])${n}(?![가-힣])`, 'g'), '[가림]'); return t.trim(); };
  return {
    ages: S.age.length ? S.age : Wk.age, sexes: S.sex.length ? S.sex : Wk.sex,
    dx: dx.map(scrub).slice(0, 12), hx: hx.map(scrub).slice(0, 3), drugs: drugs.slice(0, 20),
    years: S.yr.length ? S.yr : Wk.yr, meds,   // 정확한 나이와 약 줄은 급여 조건 체크(check.js)만 이 컴퓨터 안에서 씀. AI 칸에는 나이대만 들어감
  };
}

/* 지금 앞에 있는 탭의 글자를 읽음. AI 칸 채우기와 조건 체크가 함께 씀. say: 안내를 보여 줄 곳 */
async function grabScreen(say) {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab) throw new Error('열린 화면이 없습니다');
  if (tab.url && !/^https?:/.test(tab.url)) { say('이 화면은 브라우저가 읽지 못하게 막은 화면입니다. EMR 화면을 앞에 띄우고 다시 눌러 주세요.'); return null; }
  const go = () => chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, func: readScreen });
  try { return (await go()).map(r => r.result || []); }
  catch (e) {   // 이 사이트 권한이 아직 없을 때만 허용을 요청 (주소를 알면 그 사이트만)
    say('화면을 읽도록 허용해 주세요.');
    const ok = await chrome.permissions.request({ origins: tab.url ? [new URL(tab.url).origin + '/*'] : ['https://*/*', 'http://*/*'] });
    if (!ok) { say('허용하지 않아 화면을 읽지 않았습니다.'); return null; }
    return (await go()).map(r => r.result || []);
  }
}

/* ── 화면 ── */
if (typeof document !== 'undefined' && document.getElementById('scanGo')) {
  let gen = 0, st = null; const last = { pDx: '', pExtra: '' }, auto = { pAge: '', pSex: '' };
  const say = t => { $('scanMsg').textContent = t; };
  const REST = ['pNote', 'pSx', 'pPrior', 'pRes'];

  /* 이전에 채운 글만 바꿔 넣음. 의사가 직접 적거나 고친 글은 건드리지 않음 */
  const setAuto = (id, text) => {
    const el = $(id), old = last[id]; let v = el.value, max = el.maxLength > 0 ? el.maxLength : 9999;
    if (old && !v.includes(old)) { if (v.trim()) { say('직접 고친 칸은 바꾸지 않았습니다. 필요하면 칸에서 고쳐 주세요.'); return; } v = ''; }
    if (old && v.includes(old)) v = v.replace(old, () => text); else if (text) v = v.trim() ? `${v.trim()}; ${text}` : text;
    v = v.replace(/^(\s*;\s*)+|(\s*;\s*)+$/g, '').replace(/;\s*;/g, ';').slice(0, max);
    el.value = v; last[id] = text && v.includes(text) ? text : '';
    el.classList.toggle('filled', !!last[id]);
  };
  const setSel = (id, v) => { const el = $(id); if (v || el.value === auto[id]) el.value = v; auto[id] = v; el.classList.toggle('filled', !!v); };
  const on = a => a.filter(x => x.on).map(x => x.v);
  function apply() {
    setSel('pAge', st.age); setSel('pSex', st.sex);
    setAuto('pDx', on(st.dx).join('; '));
    setAuto('pExtra', [on(st.hx).length ? '과거력: ' + on(st.hx).join(', ') : '', on(st.drugs).length ? '화면에 보인 약: ' + on(st.drugs).join(', ') : ''].filter(Boolean).join('; '));
  }
  function draw() {
    const box = $('scanOut'); box.innerHTML = '';
    const row = (name, list, pressed, click, none) => {
      const d = document.createElement('div'); d.className = 'srow';
      d.innerHTML = `<b>${esc(name)}</b>`;
      const w = document.createElement('div'); w.className = 'row';
      if (!list.length) w.innerHTML = `<span class="hint">${esc(none)}</span>`;
      for (const x of list) {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.setAttribute('aria-pressed', !!pressed(x));
        b.textContent = x.why ? `${x.v} · ${x.why}` : x.v; b.onclick = () => { click(x); apply(); draw(); }; w.appendChild(b);
      }
      d.appendChild(w); box.appendChild(d);
    };
    const pick = (l, n) => l.length > 1 ? `${n} · 여러 개 보임, 고르세요` : n;
    row(pick(st.ages, '나이대'), st.ages, x => st.age === x.v, x => { st.age = st.age === x.v ? '' : x.v; }, '못 찾음 · 아래 칸에서 고르세요');
    row(pick(st.sexes, '성별'), st.sexes, x => st.sex === x.v, x => { st.sex = st.sex === x.v ? '' : x.v; }, '못 찾음 · 아래 칸에서 고르세요');
    const tg = x => { x.on = !x.on; };
    row('상병', st.dx, x => x.on, tg, '못 찾음');
    row('과거력', st.hx, x => x.on, tg, '못 찾음');
    row('약', st.drugs, x => x.on, tg, '못 찾음');
    box.hidden = false;
  }

  $('scanGo').addEventListener('click', async () => {
    const g = ++gen; $('scanGo').disabled = true; say('화면 읽는 중…');
    try {
      const frames = await grabScreen(say);
      if (!frames || g !== gen) return;
      if (frames.flat().reduce((n, x) => n + x.t.length, 0) < 20) { say('화면에서 글자를 읽지 못했습니다. 그림으로 된 화면일 수 있으니 아래 기록지 칸에 캡처 그림을 붙여넣어 주세요.'); return; }
      const r = extractPatient(frames, { dn: DN, mask: maskPII });
      const wrap = a => a.map(v => ({ v, on: true }));
      st = { ages: r.ages, sexes: r.sexes, age: r.ages.length === 1 ? r.ages[0].v : '', sex: r.sexes.length === 1 ? r.sexes[0].v : '', dx: wrap(r.dx), hx: wrap(r.hx), drugs: wrap(r.drugs) };
      const none = !(r.ages.length || r.sexes.length || r.dx.length || r.hx.length || r.drugs.length);
      say(none ? '글자는 읽었지만 환자 정보를 찾지 못했습니다. 아래 칸에 직접 적어 주세요.'
        : '아래 칸에 채웠습니다. 지금 환자가 맞는지 확인하고, 아닌 것은 눌러서 빼세요.' + (REST.some(id => $(id).value.trim()) ? ' 전에 적은 기록지·증상이 남아 있습니다. 다른 환자라면 「새 환자」를 누른 뒤 다시 읽으세요.' : ''));
      apply(); draw();
    } catch (e) { if (g === gen) say('화면을 읽지 못했습니다: ' + (e && e.message || e)); }
    finally { $('scanGo').disabled = false; }
  });
  $('aiClear').addEventListener('click', () => {   // 새 환자: 읽던 중이던 것도 버림
    gen++; st = null; last.pDx = last.pExtra = auto.pAge = auto.pSex = ''; $('scanOut').innerHTML = ''; $('scanOut').hidden = true; say('');
    document.querySelectorAll('.filled').forEach(e => e.classList.remove('filled'));
  });
  $('scanBox').hidden = !IS_EXT;
}
