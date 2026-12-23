/* 조건 체크: 화면 글자에서 필요한 값만 찾는 규칙 시험 (모두 지어낸 자료).  실행: node criteria/test/values_test.js */
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const { readValues } = require('../check/values.js');
const ctx = vm.createContext({ norm: s => s.toLowerCase().replace(/\s+/g, '') }); vm.runInContext(fs.readFileSync(path.join(__dirname, '../scan.js'), 'utf8') + ';this.toLines=toLines;this.extractPatient=extractPatient', ctx);
const now = new Date(2026, 11, 23); let n = 0, bad = 0;
/* 줄마다 칸 배열. 칸 너비 100, 줄 높이 20 */
const scr = rows => ctx.toLines(rows.flatMap((r, y) => r.map((t, x) => ({ t, x: x * 120, y: y * 24, w: 100, h: 16, f: true })).filter(c => c.t)));
const V = (id, rows, o) => readValues(id, [scr(rows)], { now, ...o });
const ok = (name, id, rows, want, o) => { n++; const r = V(id, rows, o), g = Object.fromEntries(Object.entries(r.got).map(([k, x]) => [k, x.v])); try { assert.deepEqual(g, want); } catch (e) { bad++; console.error('✗', name, JSON.stringify(g), '원함', JSON.stringify(want), r.notes); } };
// 인지검사
ok('한 줄 글', 'sna', [['K-MMSE 24/30, CDR 0.5, GDS 3']], { mm: 24, cdr: '0.5', gds: '3' });
ok('콜론·점', 'sna', [['MMSE-K : 21점', 'CDR(SB) 4.5', 'CDR: 1']], { mm: 21, cdr: '1' });
ok('옆 칸 결과와 참고치', 'sna', [['검사명', '결과', '참고치'], ['MMSE', '19', '0-30'], ['CDR', '1', '0-3']], { mm: 19, cdr: '1' });
ok('참고치가 먼저', 'sna', [['MMSE', '0-30', '19']], { mm: 19 });
ok('30점 만점에', 'sna', [['MMSE 30점 만점에 22점']], { mm: 22 });
ok('MMSE-2', 'sna', [['K-MMSE~2: 25']], { mm: 25 });
ok('날짜가 있으면 최근 값', 'dem', [['2025-01-10', 'MMSE 22', 'CDR 0.5'], ['2026-03-02', 'MMSE 19', 'CDR 1']], { mm: 19, cdr: '1', ev: '12' });
ok('날짜별 옆으로 늘어선 표', 'dem', [['검사', '2026-06-01', '2025-05-20', '2024-05-01'], ['MMSE', '17', '20', '23'], ['CDR', '1', '1', '0.5']], { mm: 17, cdr: '1', ev: '12' });
ok('평가가 1년 넘음', 'dem', [['2025.10.02', 'MMSE 18', 'GDS 4']], { mm: 18, gds: '4', ev: '36' });
ok('평가가 3년 넘음', 'dem', [['23.01.02', 'MMSE 18', 'GDS 4']], { mm: 18, gds: '4', ev: 'over' });
ok('MMSE 날짜만 있으면 평가 기간은 비움', 'dem', [['2026-03-02', 'MMSE 18']], { mm: 18 });
ok('날짜 없이 여러 값이면 비움', 'sna', [['MMSE 24'], ['MMSE 21']], {});
ok('변화 표시도 비움', 'sna', [['MMSE 24 → 21']], {});
ok('노인우울척도 GDS 는 아님', 'sna', [['GDS 5/15'], ['SGDS 6'], ['노인우울척도 GDS 4']], {});
ok('범위 밖 숫자', 'sna', [['MMSE 240', 'CDR 7', 'GDS 12']], {});
ok('이름표만', 'sna', [['MMSE'], ['가족력 MMSE 12']], {});
// 골밀도
const DX = [['Region', 'BMD', 'T-score', 'Z-score'], ['L1', '0.701', '-3.4', '-1.9'], ['L1-L4', '0.812', '-2.3', '-1.1'], ['Neck', '0.601', '-2.7', '-1.0'], ['Ward', '0.4', '-3.9', '-1.2'], ['Total', '0.71', '-2.0', '-0.8']];
ok('결과표: 낱개 요추·Ward 빼고 가장 낮은 값', 'binj', DX, { why: 't25', t: 'y' });
assert(/-2\.7/.test(V('binj', DX).got.t.why)); n++;
ok('먹는 약은 T-score -1 이하도', 'bpo', [['T-score: L-spine -2.8, femur neck -2.1']], { why: 't25', t: 'y', t1: 'y' });
ok('-2.5 보다 높으면 비움', 'binj', [['L1-4 T-score -2.3']], {});
ok('손목은 뺌', 'binj', [['손목 T-score -3.1']], {});
ok('기준을 설명하는 글은 아님', 'binj', [['T-score ≤ -2.5 이면 급여'], ['T-score -2.5 이하']].slice(0, 1), {});
ok('골절 상병이면 투여 근거는 그대로', 'binj', [['T-score -2.9']], { t: 'y' }, { dx: 'M80.0' });
ok('추적 검사', 'dxa', [['T-score -1.8']], { last: 'mid' }); ok('추적 정상', 'dxa', [['T score 0.3']], { last: 'nl' }); ok('추적 낮음', 'dxa', [['T-score', '-3.2']], { last: 'lo' });
ok('빼기 기호', 'dxa', [['T-score −3.2']], { last: 'lo' });
ok('검사일이 다르면 최근 것', 'binj', [['2024-05-01', 'T-score -2.9'], ['2026-05-01', 'T-score -2.2']], {});
// 수면
ok('Epworth·BMI·과거력', 'psg', [['ESS 14', 'BMI 31.2 kg/m2']], { ess: 14, risk: ['bmi', 'htn'] }, { hx: ['HTN (10년), DM(-)'] });
ok('BMI 30 미만, 없음', 'psg', [['BMI: 24.1']], {}, { hx: ['고혈압 없음, 당뇨(-)', 'HTN/DM/Tb (-/-/-)'] });
ok('Mallampati', 'psg', [['Mallampati class 3']], { mal: 'y' }); ok('Mallampati 낮으면 비움', 'psg', [['Mallampati 2']], {});
// 약
ok('치매약 23mg', 'dem', [['아리셉트정 23mg 1T']], { drug: 'don23' }); ok('치매약 10mg', 'dem', [['도네페질정10mg']], { drug: 'don' }); ok('패취', 'dem', [['엑셀론패취 10']], { drug: 'rivp' });
ok('성분을 이름표로 앎', 'dem', [['가나다정10mg']], { drug: 'mem' }, { meds: [{ t: '가나다정10mg', ing: 'memantine' }] });
ok('둘이면 비움', 'dem', [['아리셉트정5mg'], ['에빅사정10mg']], {});
ok('알레르기 줄은 뺌', 'fq', [['알레르기: 크라비트']], {});
ok('수면제 일수 (머리글)', 'psy', [['처방명', '용량', '횟수', '일수'], ['스틸녹스정10mg', '1', '1', '28']], { drug: 'zol', day: 28 });
ok('수면제 일수 (글)', 'psy', [['졸피뎀정 10mg 1T 1일 1회 30일분']], { drug: 'zol', day: 30 });
ok('일수 아님', 'psy', [['졸피뎀정 10mg', '3일 전 시작']], { drug: 'zol' });
ok('레보플록사신', 'fq', [['크라비트정500mg']], { drug: 'levo' }); ok('레보플록사신 주사', 'fq', [['레보플록사신주사 500mg']], { drug: 'inj' }); ok('오플록사신', 'fq', [['오플록사신정']], { drug: 'oflo' });
ok('프롤리아', 'binj', [['프롤리아프리필드시린지']], { drug: 'dmab' }); ok('졸레드론산 4mg 은 항암용', 'binj', [['졸레드론산주 4mg/5ml']], {});
ok('HBsAg', 'hbsag', [['HBsAg', '1.8']], { val: 1.8 });
ok('다른 검사에는 안 읽음', 'vitd', [['MMSE 24', 'T-score -3']], {});
const e = ctx.extractPatient([[{ t: '남/67', x: 0, y: 0, w: 50, h: 16 }]], { now }); n++; assert.deepEqual([...e.years.map(x => x.v)], [67]);
console.log(bad ? `${bad}개 실패 / ${n}` : `모두 통과 (${n})`); process.exitCode = bad ? 1 : 0;
