/* 급여 조건 체크 규칙 시험 (지어낸 환자).  실행: node criteria/check/check_test.js */
const { T, run } = require('./rules.js'), fs = require('fs'), path = require('path');
const D = JSON.parse(fs.readFileSync(path.join(__dirname, '../../docs/data/criteria.json'))), X = require('./src_extra.json');
const by = new Map(D.items.map(i => [i.k, i])), sq = s => s.replace(/\s+/g, '');
let n = 0, bad = 0; const ok = (name, c, got) => { n++; if (!c) { bad++; console.error('✗', name, got === undefined ? '' : got); } };
for (const t of T) {
  for (const k of t.src) { const i = by.get(k); ok(`${t.id} 원문 ${k} 있음·현행`, i && !i.old && !i.del); }
  for (const [k, q] of t.cite) ok(`${t.id} 인용 원문 일치: ${q}`, t.src.includes(k) && sq(X[k] || by.get(k).x).includes(sq(q)));
  ok(`${t.id} 답이 없으면 확인 필요`, run(t, {}, {}).r.v === 'check');
}
const E = (id, dx, age, a, want, why) => { const r = run(T.find(t => t.id === id), a, { dx, age }); ok(`${id} ${why} → ${want}`, r.r.v === want, r.r.v + ' ' + JSON.stringify(r.r.conds)); return r; };
E('vng', 'R42', 50, { ex: ['c1', 'b1'] }, 'ok', '감별 전 바·사·아');
E('vng', 'H81.1', 50, { ex: ['b1', 'b2', 'b3'] }, 'ok', '말초성 3종만');
E('vng', 'H81.1', 50, { ex: ['b1', 'c1'] }, 'check', '말초성 + 바, 이유 모름');
E('vng', 'H81.1', 50, { ex: ['b1', 'c1'], more: 'n' }, 'risk', '말초성 + 바, 이유 없음');
E('vng', 'H81.1', 50, { ex: ['c1'], more: 'y' }, 'ok', '말초성, 중추 감별 필요');
const s0 = { ph: 'first', n: 12, dup: 'n', rec: 'y' };
E('scale', '', 40, s0, 'ok', '최초 12종'); E('scale', '', 40, { ...s0, n: 13 }, 'check', '13종, 새 증상 모름'); E('scale', '', 40, { ...s0, n: 13, nw: 'n' }, 'risk', '13종'); E('scale', '', 40, { ...s0, ph: 'f6', n: 6, gap: 'y' }, 'ok', '경과 6종'); E('scale', '', 40, { ...s0, ph: 'f7', n: 6, gap: 'n', nw: 'n' }, 'risk', '3개월 안 됨'); E('scale', '', 18, { ...s0, adhd: 'y' }, 'risk', '18세 성인 ADHD'); E('scale', '', 40, { ...s0, dup: 'y', dupx: 'n' }, 'risk', '같은 영역 중복');
E('bnp', 'I50.9', 70, {}, 'ok', '심부전 상병 자동'); E('bnp', 'I10', 70, { why: 'none' }, 'check', '대상 밖은 소견서');
E('multi', '', 60, { set: 'out', n: 14 }, 'check', '14종'); E('multi', '', 60, { set: 'out', n: 15, uni: 'n', why: 'y' }, 'check', '15종 이유 있음'); E('multi', '', 60, { set: 'out', n: 18, uni: 'y', why: 'n' }, 'risk', '묶음');
E('oct', 'H40.1', 60, { aim: 'y', same: 'n' }, 'ok', '녹내장'); E('oct', 'H40.1', 60, { aim: 'y', same: 'y' }, 'risk', '섬유층 동시'); E('oct', '', 60, { dz: 'none' }, 'risk', '검진');
E('sti', '', 30, { sx: 'y', kit: 'y', first: 'y' }, 'ok', '진단 1회'); E('sti', '', 30, { sx: 'n', kit: 'y', first: 'y' }, 'risk', '무증상'); E('sti', '', 30, { sx: 'y', kit: 'y', first: 'n', chg: 'y' }, 'check', '재검 급변'); E('sti', '', 30, { sx: 'y', kit: 'y', first: 'n', chg: 'n' }, 'risk', '재검');
const h = { red: ['r1'], exam: 'y', cnt: 'first' };
E('bmri', 'R51', 40, h, 'ok', '벼락두통'); E('bmri', 'R51', 40, { ...h, exam: undefined }, 'check', '일반검사 모름'); E('bmri', 'R51', 40, { ...h, exam: 'n' }, 'risk', '일반검사 없음'); E('bmri', 'R51', 40, { ...h, red: ['none'] }, 'part', '6가지 아님'); E('bmri', 'R51', 40, { ...h, red: ['none'], cnt: 'over', chg: 'n' }, 'risk', '80% 두 번째');
E('bmri', 'G43.1', 40, { exam: 'y', cnt: 'first', sign: 'y' }, 'ok', '조짐 편두통 자동+이상'); E('bmri', 'G43.1', 40, { exam: 'y', cnt: 'first', sign: 'n' }, 'part', '조짐 편두통, 이상 없음'); E('bmri', 'G43.1', 40, { exam: 'y', cnt: 'first' }, 'check', '조짐 편두통, 이상 모름');
E('bmri', 'I63.9', 70, { cnt: 'first' }, 'ok', '뇌경색'); E('bmri', 'I63.9', 70, { cnt: 'in', fu: 'st' }, 'ok', '추적'); E('bmri', 'I63.9', 70, { cnt: 'over', fu: 'st', chg: 'n' }, 'part', '횟수 초과'); E('bmri', 'I63.9', 70, { cnt: 'over', fu: 'st', chg: 'y' }, 'ok', '새 병변');
E('bmri', 'F06.7', 65, { sd: 'y', cnt: 'first' }, 'ok', 'MCI 65'); E('bmri', 'F06.7', 55, { sd: 'y', cnt: 'first' }, 'part', 'MCI 55'); E('bmri', 'F06.7', 65, { sd: 'n', cnt: 'first' }, 'risk', 'MCI 1.5SD 아님'); E('bmri', 'F06.7', 65, { sd: 'y', cnt: 'in', chg: 'n' }, 'part', 'MCI 경과'); E('bmri', 'F06.7', 65, { sd: 'y', cnt: 'over', chg: 'n' }, 'risk', 'MCI 2년 안 됨');
E('us', 'I63.9', 70, {}, 'check', '산정특례는 자동으로 안 정함'); E('us', '', 70, { sp: 'sus', first: 'y', site: '1' }, 'ok', '의심 1회'); E('us', '', 70, { sp: 'sus', first: 'n', site: '1' }, 'risk', '의심 2회'); E('us', '', 70, { sp: 'none' }, 'risk', '검진');
const m = { ex: ['ncs'], sx: 'y', sign: 'y', side: '1' };
E('ncs', 'G56.0', 50, m, 'ok', '손목터널 신경전도'); E('ncs', 'G56.0', 50, { ...m, ex: ['ncs', 'f'] }, 'risk', '손목터널 F파'); E('ncs', 'E11.4', 60, { ...m, ex: ['ncs', 'f', 'h'], side: '2', bi: 'both' }, 'ok', '당뇨 다발'); E('ncs', '', 60, { ...m, side: '2', bi: 'cmp' }, 'risk', '비교용 양측'); E('ncs', '', 60, { ...m, side: '2', bi: 'etc' }, 'check', '그 밖 양측'); E('ncs', '', 60, { ...m, sign: 'n' }, 'risk', '소견 없음');
const c = { kind: 'gen', mm: 24, cdr: '0.5', cnt: 'first' };
E('sna', 'F06.7', 65, c, 'ok', 'MCI'); E('sna', 'F06.7', 59, c, 'part', '59세'); E('sna', 'F06.7', undefined, c, 'check', '나이 모름'); E('sna', 'G30.9', 75, { ...c, mm: 9 }, 'part', 'MMSE 9'); E('sna', 'F06.7', 65, { ...c, cdr: undefined, gds: '3' }, 'ok', 'GDS만'); E('sna', 'F06.7', 65, { ...c, cdr: '0', gds: undefined }, 'check', 'CDR 0, GDS 모름'); E('sna', 'F06.7', 65, { ...c, cnt: 'over', chg: 'n' }, 'part', '1년 안 됨'); E('sna', 'F06.7', 65, { ...c, cnt: 'over', chg: 'y' }, 'check', '급변'); E('sna', '', 80, { kind: 'sib', dz: 'sev', mm: 12, cdr: '2', cnt: 'first' }, 'ok', '중증 척도'); E('sna', 'F06.7', 65, { kind: 'sib' }, 'risk', 'MCI에 중증 척도'); E('sna', '', 30, { kind: 'gen', dz: 'epi', cnt: 'over' }, 'risk', '난치성 뇌전증 재검');
E('eeg', 'G40.9', 30, { kind: 'gen' }, 'check', '일반뇌파'); E('eeg', '', 30, { kind: 'amb', why: 'dx', pre: 'y' }, 'ok', '보행'); E('eeg', '', 30, { kind: 'amb', why: 'dx', pre: 'n' }, 'risk', '일반뇌파 안 함'); E('eeg', '', 30, { kind: 'vid', why2: 'op', el: 'i', d: 14 }, 'ok', '두개강내 14일'); E('eeg', '', 30, { kind: 'vid', why2: 'df', el: 's', d: 4 }, 'check', '감별 4일'); E('eeg', '', 30, { kind: 'vid', why2: 'df', el: 's', d: 3 }, 'ok', '감별 3일'); E('eeg', '', 30, { kind: 'vid', why2: 'df', el: 'i', d: 3 }, 'check', '감별 두개강내');
const g = { sx: 'y', cnt: 'first', fac: 'y' };
E('psg', 'G47.3, I10', 49, g, 'ok', '무호흡+고혈압'); E('psg', 'G47.3', 49, { ...g, risk: ['none'], mal: 'n' }, 'risk', '조건 없음'); E('psg', 'G47.3', 49, { ...g, risk: ['none'], mal: 'y' }, 'ok', 'Mallampati'); E('psg', 'G47.4', 25, { ess: 9, cat: 'y', cnt: 'first', fac: 'y' }, 'risk', 'ESS 9'); E('psg', 'G47.4', 25, { ess: 12, cat: 'n', m3: 'y', cnt: 'first', fac: 'y' }, 'ok', '3개월'); E('psg', 'G47.3, I10', 49, { ...g, cnt: 'chg' }, 'check', '급변 재검');
E('smri', 'M51.1', 50, { sign: 'y', rec: 'y', cnt: 'first' }, 'ok', '퇴행+이상'); E('smri', 'M51.1', 50, { sign: 'n', rec: 'y', cnt: 'first' }, 'risk', '통증만'); E('smri', 'M51.1', 50, { sign: 'y', rec: 'y', cnt: 'over', chg: 'n' }, 'risk', '퇴행 초과는 비급여'); E('smri', 'C79.5', 50, { need: 'y', cnt: 'over', chg: 'n' }, 'part', '악성 초과'); E('smri', 'M54.5', 50, {}, 'check', '요통만으로는 자동 안 됨');
const d = { cnt: 'pre', two: 'n', ms: 'n' };
E('vitd', 'M81.0', 70, d, 'ok', '골다공증'); E('vitd', '', 70, { ...d, dz: 'none' }, 'risk', '피로'); E('vitd', 'M81.0', 70, { ...d, cnt: 'over' }, 'risk', '횟수'); E('vitd', 'M81.0', 70, { ...d, two: 'y' }, 'risk', '2종'); E('vitd', 'M81.0', 70, { ...d, ms: 'y' }, 'check', '질량분석');
E('tft', 'E03.9', 50, { n: 3 }, 'ok', '3종'); E('tft', 'E03.9', 50, { n: 4 }, 'part', '4종'); E('tft', 'F32.9', 50, { n: 2, ab: 'yes' }, 'risk', '정신과 항체'); E('tft', '', 50, { why: 'none' }, 'risk', '검진');
ok('숨은 옛 답은 안 씀', !('sign' in run(T.find(t => t.id === 'bmri'), { why: 'dz', sign: 'n', cnt: 'first' }, {}).use));
/* 아무렇게나 답해도 멈추지 않고, 「맞음」이면 모르거나 어긋난 조건이 없어야 함 */
let seed = 7; const rnd = k => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % k;
for (const t of T) for (let i = 0; i < 4000; i++) {
  const p = { age: rnd(4) ? rnd(95) : undefined }, a = {};
  for (let s = 0; s < 4; s++) for (const q of t.q(a, p)) { if (q.k in a || !rnd(6)) continue; a[q.k] = q.type === 'num' ? rnd(32) : q.type === 'yn' ? 'yn'[rnd(2)] : q.type === 'one' ? q.o[rnd(q.o.length)][0] : [q.o[rnd(q.o.length)][0]]; }
  const { r } = run(t, a, p); n++;
  if (!['ok', 'part', 'check', 'risk'].includes(r.v) || !r.say || !r.conds.length || (r.v === 'ok') !== r.conds.every(x => x.s === true) || (r.v === 'risk' && !r.conds.some(x => x.s === false)) || r.conds.some(x => ![true, false, null].includes(x.s))) { bad++; console.error('✗ 무작위', t.id, JSON.stringify(a), JSON.stringify(p), JSON.stringify(r)); break; }
}
console.log(bad ? `${bad}개 실패 / ${n}` : `모두 통과 (${n})`); process.exit(bad ? 1 : 0);
