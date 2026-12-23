/* 급여 조건 체크 화면 (AI 없음). 규칙은 rules.js, 원문은 criteria.js 가 받은 자료(BYK)를 씀.
   criteria.js 다음에 불러옴. 확장에서는 scan.js(grabScreen, toLines, extractPatient)와 values.js 로 화면에서 필요한 값만 읽어 채움.
   누른 답과 화면에서 읽은 값은 이 화면의 메모리에만 있고, 저장하거나 보내지 않음. */
'use strict';
if (window.CHECK && document.getElementById('ck')) {
  const { T, run: judgeRule, codes } = window.CHECK;
  const LAB = { ok: '조건 맞음', check: '확인 필요', part: '선별급여', risk: '삭감 위험' };
  const GROUPS = [['focus', '올해 집중심사 대상'], ['neuro', '신경과에서 자주 내는 검사'], ['lab', '자주 내는 혈액검사'], ['bone', '골밀도검사와 골다공증 약'], ['hos', '병원 심사과가 삭감이 잦다고 한 항목']];
  /* 검색창에 친 말 → 조건 체크가 있는 검사 */
  const ALIAS = { vng: '평형기능 전기안진 안진 어지럼 vng eng', scale: '척도 우울 불안 phq gad bdi 증상행동', bnp: 'bnp nt-probnp', multi: '다종 15종', oct: 'oct 안구광학 망막', sti: 'sti std 성매개 pcr', bmri: 'mri mra 뇌 두통 자기공명', us: '초음파 경동맥 tcd 도플러', ncs: '신경전도 근전도 ncs emg f파 h반사', sna: '신경인지 snsb cerad 인지', eeg: '뇌파 eeg 비디오뇌파', psg: '수면다원 psg', smri: 'mri 척추 요추 경추 자기공명', vitd: '비타민d 비타민 d', tft: '갑상선 tsh free t4', ddimer: 'd-dimer ddimer 디다이머', ferr: '페리틴 훼리틴 ferritin 철', a1c: 'hba1c a1c 당화혈색소', hbsag: 'hbsag b형간염 표면항원', ena: 'ena 항ena sm rnp', dxa: '골밀도 dxa bmd', bpo: '골다공증 알렌드로네이트 포사맥스 라록시펜 에비스타 리세드로네이트 alendronate risedronate', binj: '골다공증 프롤리아 이베니티 포스테오 테리본 졸레드론산 denosumab', dem: '치매 도네페질 아리셉트 메만틴 에빅사 갈란타민 리바스티그민 donepezil memantine', psy: '향정 졸피뎀 수면제 벤조디아제핀 알프라졸람 로라제팜 디아제팜 zolpidem 스틸녹스 자낙스 아티반', fq: '퀴놀론 레보플록사신 크라비트 시프로플록사신 항생제 levofloxacin', cct: '흉부 ct chest 3d' };
  const box = $('ck'), S = { id: '', p: {}, a: {}, scan: {}, from: {}, msg: '', notes: [], pick: null };
  let sig = '', gen = 0;
  const test = () => T.find(t => t.id === S.id);
  const ans = () => S.a[S.id] || (S.a[S.id] = {});

  /* 화면에서 읽은 값 + 상병 자동 체크 + 직접 누른 답. 직접 누른 답이 늘 이김 */
  function judged() {
    const t = test(), a = ans(), sc = S.scan[S.id] || {}, merged = {};
    const plain = judgeRule(t, a, S.p);
    for (const [k, x] of Object.entries(sc)) if (!(k in a)) merged[k] = Array.isArray(x.v) ? [...new Set([...(plain.use[k] || []), ...x.v])] : x.v;
    const r = judgeRule(t, { ...merged, ...a }, S.p);
    r.scan = Object.keys(merged).filter(k => k in r.use);
    return r;
  }
  const link = k => { const [a, b, c] = k.split('_'); return `${HIRA}mtgHmeDd=${a}&sno=${b}&mtgMtrRegSno=${c}`; };

  function qhtml(q, r) {
    const v = r.use[q.k], sc = r.scan.includes(q.k) && S.scan[S.id][q.k];
    const tag = sc ? `<span class="au sc">화면에서 읽음 · ${esc(sc.why)}</span>` : r.auto.includes(q.k) ? '<span class="au">상병으로 자동 체크</span>' : '';
    const btn = (val, t) => `<button type="button" id="ck-${q.k}-${esc(val)}" data-k="${q.k}" data-v="${esc(val)}" aria-pressed="${Array.isArray(v) ? v.includes(val) : v === val}">${esc(t)}</button>`;
    const body = q.type === 'num' ? `<div class="nu"><input type="number" inputmode="decimal" id="ckn-${q.k}" data-n="${q.k}" value="${v ?? ''}" aria-label="${esc(q.t)}"><span>${esc(q.unit)}</span></div>`
      : q.type === 'yn' ? `<div class="o s">${btn('y', '예')}${btn('n', '아니오')}</div>`
      : `<div class="o${q.o.every(o => o[1].length < 8) ? ' s' : ''}">${q.o.map(o => btn(o[0], o[1])).join('')}</div>`;
    return `<fieldset class="q"><legend>${esc(q.t)}${q.type === 'many' ? ' <span class="hint">(여러 개 가능)</span>' : ''}</legend>${tag}${q.h ? `<span class="h">${esc(q.h)}</span>` : ''}${body}</fieldset>`;
  }

  function draw(skipQ) {
    const t = test();
    box.querySelectorAll('[data-t]').forEach(b => b.setAttribute('aria-pressed', b.dataset.t === S.id));
    $('ckWork').hidden = !t; if (!t) return;
    $('ckName').innerHTML = `${esc(t.n)} <span class="hint">${esc(t.sub)}</span>`;
    box.querySelectorAll('#ckSex button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === S.p.sex));
    const pf = ['age', 'sex', 'dx'].filter(k => S.from[k]).map(k => ({ age: '나이', sex: '성별', dx: '상병' }[k]));
    $('ckFrom').textContent = pf.length ? `화면에서 읽음: ${pf.join(', ')}` : '';
    if ($('ckScan')) {
      $('ckMsg').textContent = S.msg;
      $('ckNotes').innerHTML = S.notes.map(n => `<li>${esc(n)}</li>`).join('');
      $('ckPick').innerHTML = S.pick ? S.pick.map(g => `<div class="row"><b>${esc(g.n)}</b>${g.o.map((o, i) => `<button type="button" class="chip" data-p="${g.k}" data-i="${i}" aria-pressed="${S.p[g.k] === o.v}">${esc(o.v)}${o.why ? ' · ' + esc(o.why) : ''}</button>`).join('')}</div>`).join('') : '';
    }
    const x = judged(), { qs, r, hos } = x;
    const now = JSON.stringify([S.id, x.scan, x.auto, qs.map(q => [q.k, q.t, q.h, q.o && q.o.length])]);
    if (!(skipQ && now === sig)) {
      const f = document.activeElement && document.activeElement.id;
      $('ckQs').innerHTML = (t.warn ? `<div class="wn">${esc(t.warn)}</div>` : '') + qs.map(q => qhtml(q, x)).join('');
      if (f && $(f) && document.activeElement !== $(f)) $(f).focus({ preventScroll: true });
    }
    sig = now;
    const lab = r.label || LAB[r.v], ord = { false: 0, null: 1, true: 2 }, st = { false: ['x', '✕ 안 맞음'], null: ['u', '? 확인'], true: ['t', '✓ 맞음'] };
    const cs = [...r.conds].sort((a, b) => ord[a.s] - ord[b.s]);
    const keys = (t.only && t.only(x.use)) || t.src, cite = t.cite.filter(c => keys.includes(c[0]));
    const open = new Set([...$('ckOut').querySelectorAll('details[open]')].map(d => d.dataset.s));
    $('ckOut').innerHTML = `<div class="v ${r.v}"><b>${esc(lab)}</b><p>${esc(r.say)}</p>${r.note ? `<p>${esc(r.note)}</p>` : ''}</div>
${hos ? `<div class="hos${hos.hit ? ' hit' : ''}"><b>병원 심사과 경험 <span>고시 아님</span></b>${hos.hit && r.v === 'ok' ? '<p><strong>고시 조건은 맞지만, 이렇게 처방했다가 삭감된 사례가 있습니다.</strong></p>' : ''}<p>${esc(hos.t)}</p><p class="hint">${esc(hos.x)}</p></div>` : ''}
<ul class="cs">${cs.map(c => `<li class="${st[c.s][0]}"><i>${st[c.s][1]}</i><span>${esc(c.t)}${c.s !== true && c.fix ? `<small>${esc(c.fix)}</small>` : ''}</span></li>`).join('')}</ul>
${cite.length ? `<h3>근거 원문</h3>${cite.map(c => `<blockquote>${esc(c[1])}</blockquote>`).join('')}` : ''}
${keys.map(k => { const it = BYK.get(k); return it ? `<details data-s="${esc(k)}"${open.has(k) ? ' open' : ''}><summary>${esc(it.t)} <span class="hint">${esc(it.b || '')}</span></summary><pre>${esc(it.x)}

<a href="${link(k)}" target="_blank" rel="noopener">심평원에서 보기 ↗</a></pre></details>` : `<div class="hint"><a href="${link(k)}" target="_blank" rel="noopener">심평원 원문 보기 ↗</a></div>`; }).join('')}
${(t.web || []).map(w => `<div class="hint"><a href="${esc(w[1])}" target="_blank" rel="noopener">${esc(w[0])}</a></div>`).join('')}`;
    $('ckBar').className = 'v ' + r.v; $('ckBar').innerHTML = `<b>${esc(lab)}${hos && hos.hit ? ' <small>병원 삭감 사례</small>' : ''}</b><span>이유 보기</span>`;
  }
  const fill = () => { $('ckAge').value = S.p.age ?? ''; $('ckDx').value = S.p.dx || ''; };
  function pick(id) {
    S.id = id; S.msg = ''; S.notes = []; box.open = true; $('ckList').open = false; draw();
    $('ckWork').scrollIntoView({ block: 'start' });
  }
  function reset() { gen++; Object.assign(S, { p: {}, a: {}, scan: {}, from: {}, msg: '', notes: [], pick: null }); fill(); draw(); }

  $('ckGroups').innerHTML = GROUPS.map(([g, n]) => `<h3>${n}</h3><div class="row">${T.filter(t => t.g === g).map(t => `<button type="button" class="qs" data-t="${t.id}">${esc(t.n)}</button>`).join('')}</div>`).join('');
  $('ckGroups').onclick = e => { const b = e.target.closest('[data-t]'); if (b) pick(b.dataset.t); };
  $('ckSex').onclick = e => { const b = e.target.closest('button'); if (b) { S.p.sex = S.p.sex === b.dataset.v ? undefined : b.dataset.v; delete S.from.sex; draw(); } };
  $('ckAge').oninput = e => { const n = parseFloat(e.target.value); S.p.age = isNaN(n) ? undefined : n; delete S.from.age; draw(); };
  $('ckDx').oninput = e => { S.p.dx = e.target.value; delete S.from.dx; draw(); };
  $('ckBar').onclick = () => $('ckOut').scrollIntoView({ block: 'start' });
  $('ckQs').onclick = e => {
    const b = e.target.closest('[data-k]'); if (!b) return;
    const a = ans(), { qs, use } = judged(), k = b.dataset.k, v = b.dataset.v;
    if (qs.find(q => q.k === k).type === 'many') { let c = [...(use[k] || [])]; c = c.includes(v) ? c.filter(x => x !== v) : v === 'none' ? ['none'] : [...c.filter(x => x !== 'none'), v]; a[k] = c.length ? c : undefined; }
    else a[k] = use[k] === v ? undefined : v;
    draw();
  };
  $('ckQs').oninput = e => { const k = e.target.dataset.n; if (!k) return; const n = parseFloat(e.target.value); ans()[k] = isNaN(n) ? undefined : n; draw(true); };
  $('ckNew').onclick = () => { reset(); $('aiClear').click(); };
  $('aiClear').addEventListener('click', reset);   // 약 부작용 탭의 「새 환자」도 이 버튼을 누름

  /* 검색어에 맞는 조건 체크 바로 가기 */
  const hit = () => {
    const ws = $('q').value.trim().split(/\s+/).map(norm).filter(w => w.length > 1);
    const m = ws.length ? T.map(t => { const h = norm(t.n + t.sub), al = (ALIAS[t.id] || '').split(' ').map(norm); return [ws.filter(w => h.includes(w) || al.some(a => a.length > 1 && (a === w || w.length > 2 && a.startsWith(w) || a.length > 2 && w.startsWith(a)))).length, t]; }).filter(x => x[0]) : [];
    const top = Math.max(0, ...m.map(x => x[0])), l = m.filter(x => x[0] === top).slice(0, 4);
    $('ckHit').hidden = !l.length;
    $('ckHit').innerHTML = l.length ? '<span class="hint">조건 체크로 보기</span>' + l.map(x => `<button type="button" class="qs" data-t="${x[1].id}">${esc(x[1].n)}</button>`).join('') : '';
  };
  $('q').addEventListener('input', hit);
  $('quick').addEventListener('click', () => setTimeout(hit, 0));
  $('ckHit').onclick = e => { const b = e.target.closest('[data-t]'); if (b) pick(b.dataset.t); };

  /* ── 확장: 열린 화면에서 이 검사에 필요한 값만 읽기 ── */
  if ($('ckScan') && IS_EXT && window.CHECKVAL) {
    $('ckScan').hidden = false;
    $('ckPick').onclick = e => { const b = e.target.closest('[data-p]'); if (!b) return; const g = S.pick.find(x => x.k === b.dataset.p); S.p[g.k] = g.o[b.dataset.i].v; S.from[g.k] = 1; fill(); draw(); };
    $('ckGo').onclick = async () => {
      const g = ++gen, id = S.id, say = t => { S.msg = t; $('ckMsg').textContent = t; };
      $('ckGo').disabled = true; S.notes = []; S.pick = null; draw(); say('화면 읽는 중…');
      try {
        const frames = await grabScreen(say); if (!frames || g !== gen) return;
        if (frames.flat().reduce((n, x) => n + x.t.length, 0) < 20) { say('화면에서 글자를 읽지 못했습니다. 그림으로 된 화면이면 값을 직접 넣어 주세요.'); return; }
        const r = extractPatient(frames, { dn: DN, mask: maskPII }), age = r.years.length === 1 ? r.years[0].v : undefined, sex = r.sexes.length === 1 ? r.sexes[0].v : undefined;
        const dx = r.dx.filter(d => !/\(배제\)$/.test(d)).join(', ');
        /* 다른 환자로 보이면 전에 누른 답과 읽은 값을 모두 버림 */
        const c0 = codes(S.p.dx), c1 = codes(dx), had = Object.values(S.a).some(a => Object.keys(a).length) || Object.keys(S.scan).length || Object.values(S.p).some(Boolean);
        const other = had && ((age !== undefined && S.p.age !== undefined && age !== S.p.age) || (sex && S.p.sex && sex !== S.p.sex) || (c0.length && c1.length && !c0.some(c => c1.includes(c))));
        if (other) { S.p = {}; S.a = {}; S.scan = {}; S.from = {}; }
        for (const [k, v] of [['age', age], ['sex', sex], ['dx', dx || undefined]]) if (v !== undefined) { S.p[k] = v; S.from[k] = 1; }
        const many = [];
        if (r.years.length > 1) many.push({ k: 'age', n: '나이가 여러 개 보여요', o: r.years.slice(0, 6) });
        if (r.sexes.length > 1) many.push({ k: 'sex', n: '성별이 여러 개 보여요', o: r.sexes });
        S.pick = many.length ? many : null;
        const v = CHECKVAL.readValues(id, frames.map(f => toLines(f)), { hx: r.hx, dx: S.p.dx, meds: r.meds });
        S.scan[id] = v.got; S.notes = v.notes;
        const found = [age !== undefined && `나이 ${age}`, sex, r.dx.length && `상병 ${r.dx.length}개`, ...new Set(Object.values(v.got).map(x => x.why))].filter(Boolean);
        const miss = [!r.years.length && '나이', !r.sexes.length && '성별', !r.dx.length && '상병', ...v.miss].filter(Boolean);
        fill();
        say((other ? '환자가 바뀐 것으로 보여 전에 넣은 답을 지웠습니다. ' : '') + (found.length ? `찾음: ${found.join(', ')}. ` : '이 검사에 쓸 값을 찾지 못했습니다. ') + (miss.length ? `못 찾음: ${miss.join(', ')}. ` : '') + '지금 환자가 맞는지, 값이 맞는지 확인하세요.' + (!other && had ? ' 다른 환자라면 「새 환자」를 누른 뒤 다시 읽으세요.' : ''));
        draw();
      } catch (e) { if (g === gen) say('화면을 읽지 못했습니다: ' + (e && e.message || e)); }
      finally { $('ckGo').disabled = false; }
    };
  }
  document.addEventListener('crit-data', () => { hit(); if (S.id) draw(); });   // 원문 자료를 다 받으면 근거를 채움
  hit(); draw();
}
