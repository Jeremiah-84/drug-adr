// 건강검진표 (national health screening results): the items on the NHIS result sheet, the official
// judgement bands for each, plain-language notes, and a reader that pulls the numbers out of the
// text the on-device OCR found in a photo of the sheet.
//
// Bands: 건강검진 실시기준 [별표 4] 별첨 「검사항목별 판정기준」 (보건복지부고시 제2026-6호, 2026.1.7).
// The app only places the person's number on those bands and says what each test measures.
// It never draws a conclusion of its own.

export type Sex = 'm' | 'f';
/** a = 정상A, b = 정상B(경계), c = 질환의심, n = outside every band the standard defines. */
export type Lv = 'a' | 'b' | 'c' | 'n';
export type HcKey = 'sbp' | 'dbp' | 'fbs' | 'tc' | 'hdl' | 'tg' | 'ldl' | 'ast' | 'alt' | 'ggt' | 'cr' | 'egfr' | 'hb' | 'bmi' | 'waist' | 'up';

/** One saved screening result (per family member, on this device only). */
export type Checkup = {
  id: string;
  /** Day of the screening, YYYY-MM-DD. */
  date: string;
  sex: Sex;
  v: Partial<Record<HcKey, number>>;
};

/** Band edges: the value is in a band while it is below `to` (or equal to it when `le`). */
type Band = { to: number; lv: Lv; le?: boolean };
export type Item = {
  k: HcKey; n: string; full?: string; g: string; u: string;
  /** Range drawn on the bar. */
  lo: number; hi: number;
  bands: (sex: Sex) => Band[];
  /** Official band text, for the table on the detail page. */
  table: (sex: Sex) => [Lv, string][];
  /** Values a real sheet can carry; a read number outside this is flagged for checking. */
  ok: [number, number];
  what: string; high: string;
  /** Show the gentle "tell your doctor which medicines you take" note. */
  med?: boolean;
  note?: string;
  dec?: number;
};

const B = (to: number, lv: Lv, le?: boolean): Band => ({ to, lv, le });
const INF = Infinity;
const same = (b: Band[]) => () => b;

export const ITEMS: Item[] = [
  {
    k: 'sbp', n: '혈압 (수축기)', full: '수축기 혈압', g: '혈압·혈당', u: 'mmHg', lo: 90, hi: 170, ok: [70, 250],
    bands: same([B(120, 'a'), B(140, 'b'), B(INF, 'c')]),
    table: () => [['a', '120 미만'], ['b', '120 ~ 139'], ['c', '140 이상']],
    what: '심장이 피를 내보낼 때 혈관에 걸리는 압력이에요. 두 숫자 중 앞(위) 숫자예요.',
    high: '집에서 같은 시간에 여러 번 재 보자는 말을 들을 수 있어요. 긴장하거나 서두르면 잠깐 높게 나오기도 해요.',
  },
  {
    k: 'dbp', n: '혈압 (이완기)', full: '이완기 혈압', g: '혈압·혈당', u: 'mmHg', lo: 50, hi: 110, ok: [40, 150],
    bands: same([B(80, 'a'), B(90, 'b'), B(INF, 'c')]),
    table: () => [['a', '80 미만'], ['b', '80 ~ 89'], ['c', '90 이상']],
    what: '심장이 쉬는 사이 혈관에 남아 있는 압력이에요. 두 숫자 중 뒤(아래) 숫자예요.',
    high: '수축기 혈압과 함께 보고, 집에서 잰 기록을 진료 때 보여 달라는 말을 들을 수 있어요.',
  },
  {
    k: 'fbs', n: '공복혈당', g: '혈압·혈당', u: 'mg/dL', lo: 60, hi: 150, ok: [40, 600],
    bands: same([B(100, 'a'), B(126, 'b'), B(INF, 'c')]),
    table: () => [['a', '100 미만'], ['b', '100 ~ 125'], ['c', '126 이상']],
    what: '8시간 넘게 아무것도 먹지 않은 뒤 피 속에 있는 포도당(당)의 양이에요.',
    high: '다시 재 보거나 당화혈색소 같은 검사를 더 해 보자는 말을 들을 수 있어요. 검사 전에 무언가 먹었다면 높게 나올 수 있어요.',
  },
  {
    k: 'tc', n: '총콜레스테롤', g: '혈액 속 지방', u: 'mg/dL', lo: 140, hi: 280, ok: [50, 600],
    bands: same([B(200, 'a'), B(240, 'b'), B(INF, 'c')]),
    table: () => [['a', '200 미만'], ['b', '200 ~ 239'], ['c', '240 이상']],
    what: '피 속 콜레스테롤을 모두 더한 양이에요. HDL·LDL·중성지방과 함께 봐요.',
    high: '식사와 운동을 살펴보고, LDL 수치를 함께 보자는 말을 들을 수 있어요.',
  },
  {
    k: 'hdl', n: 'HDL 콜레스테롤', full: '고밀도 콜레스테롤', g: '혈액 속 지방', u: 'mg/dL', lo: 20, hi: 90, ok: [10, 150],
    bands: same([B(40, 'c'), B(60, 'b'), B(INF, 'a')]),
    table: () => [['a', '60 이상'], ['b', '40 ~ 59'], ['c', '40 미만']],
    what: '혈관 벽의 콜레스테롤을 거둬 가는 쪽이라 흔히 「좋은 콜레스테롤」이라고 불러요. 다른 항목과 달리 높을수록 좋은 쪽이에요.',
    high: '낮게 나오면 운동, 금연 같은 생활 습관 이야기를 들을 수 있어요.',
  },
  {
    k: 'tg', n: '중성지방', g: '혈액 속 지방', u: 'mg/dL', lo: 50, hi: 300, ok: [10, 3000],
    bands: same([B(150, 'a'), B(200, 'b'), B(INF, 'c')]),
    table: () => [['a', '150 미만'], ['b', '150 ~ 199'], ['c', '200 이상']],
    what: '몸이 쓰고 남은 에너지를 저장해 둔 지방이에요. 전날 먹은 음식과 술의 영향을 많이 받아요.',
    high: '단 음식, 술, 체중을 함께 살펴보자는 말을 들을 수 있어요. 공복이 아니었다면 높게 나올 수 있어요.',
  },
  {
    k: 'ldl', n: 'LDL 콜레스테롤', full: '저밀도 콜레스테롤', g: '혈액 속 지방', u: 'mg/dL', lo: 60, hi: 200, ok: [10, 500],
    bands: same([B(130, 'a'), B(160, 'b'), B(INF, 'c')]),
    table: () => [['a', '130 미만'], ['b', '130 ~ 159'], ['c', '160 이상']],
    what: '혈관 벽에 쌓일 수 있는 쪽이라 흔히 「나쁜 콜레스테롤」이라고 불러요.',
    high: '혈압·혈당 같은 다른 항목과 함께 보고, 목표 수치를 정하자는 말을 들을 수 있어요.',
    note: '당뇨병이 있으면 공단 기준은 100 미만을 따로 적용해요(의사 판단에 따라 바뀔 수 있어요).',
  },
  {
    k: 'ast', n: 'AST', full: 'AST (SGOT)', g: '간', u: 'U/L', lo: 0, hi: 80, ok: [1, 2000],
    bands: same([B(40, 'a', true), B(50, 'b', true), B(INF, 'c')]),
    table: () => [['a', '40 이하'], ['b', '41 ~ 50'], ['c', '51 이상']],
    what: '간과 근육, 심장 등에 들어 있는 효소예요. 이 세포들이 다치면 피 속으로 나와 수치가 올라갈 수 있어요.',
    high: '다시 검사해 보거나, 술·체중·복용 약을 함께 살펴보자는 말을 들을 수 있어요. 검사 전 심한 운동으로 잠깐 오르기도 해요.',
    med: true,
  },
  {
    k: 'alt', n: 'ALT', full: 'ALT (SGPT)', g: '간', u: 'U/L', lo: 0, hi: 80, ok: [1, 2000],
    bands: same([B(35, 'a', true), B(45, 'b', true), B(INF, 'c')]),
    table: () => [['a', '35 이하'], ['b', '36 ~ 45'], ['c', '46 이상']],
    what: '주로 간세포 안에 있는 효소예요. 간세포가 다치면 피 속으로 나와서 수치가 올라갈 수 있어요.',
    high: '다시 검사해 보거나, 술·체중·복용 약을 함께 살펴보자는 말을 들을 수 있어요.',
    med: true,
  },
  {
    k: 'ggt', n: '감마지티피', full: '감마지티피 (γ-GTP)', g: '간', u: 'U/L', lo: 0, hi: 120, ok: [1, 3000],
    bands: sx => (sx === 'm' ? [B(63, 'a', true), B(77, 'b', true), B(INF, 'c')] : [B(35, 'a', true), B(45, 'b', true), B(INF, 'c')]),
    table: sx => (sx === 'm' ? [['a', '11 ~ 63'], ['b', '64 ~ 77'], ['c', '78 이상']] : [['a', '8 ~ 35'], ['b', '36 ~ 45'], ['c', '46 이상']]),
    what: '간과 쓸개즙이 지나는 길(담도)에 있는 효소예요. 술과 일부 약의 영향을 받을 수 있어요.',
    high: '술을 줄이거나, 복용 중인 약을 함께 살펴보자는 말을 들을 수 있어요.',
    med: true,
  },
  {
    k: 'cr', n: '혈청 크레아티닌', g: '콩팥', u: 'mg/dL', lo: 0.3, hi: 2.5, ok: [0.1, 15], dec: 2,
    bands: same([B(1.5, 'a', true), B(INF, 'c')]),
    table: () => [['a', '1.5 이하'], ['c', '1.5 초과']],
    what: '근육이 움직이고 남는 찌꺼기예요. 콩팥이 걸러 내기 때문에 콩팥이 일을 덜 하면 피 속에 많아져요.',
    high: 'eGFR과 함께 보고, 다시 검사하자는 말을 들을 수 있어요. 근육이 많은 사람은 조금 높게 나오기도 해요.',
    med: true,
  },
  {
    k: 'egfr', n: 'eGFR', full: '신사구체여과율 (eGFR)', g: '콩팥', u: 'mL/min', lo: 30, hi: 120, ok: [2, 200],
    bands: same([B(60, 'c'), B(INF, 'a')]),
    table: () => [['a', '60 이상'], ['c', '60 미만']],
    what: '크레아티닌과 나이·성별로 계산한, 콩팥이 피를 걸러 내는 힘이에요. 높을수록 잘 걸러 내요.',
    high: '낮게 나오면 다시 검사하거나 소변 검사를 함께 해 보자는 말을 들을 수 있어요.',
    med: true,
  },
  {
    k: 'hb', n: '혈색소', full: '혈색소 (헤모글로빈)', g: '빈혈', u: 'g/dL', lo: 9, hi: 18, ok: [3, 25], dec: 1,
    bands: sx => (sx === 'm' ? [B(12, 'c'), B(13, 'b'), B(16.5, 'a', true), B(INF, 'n')] : [B(10, 'c'), B(12, 'b'), B(15.5, 'a', true), B(INF, 'n')]),
    table: sx => (sx === 'm' ? [['a', '13.0 ~ 16.5'], ['b', '12.0 ~ 12.9'], ['c', '12.0 미만']] : [['a', '12.0 ~ 15.5'], ['b', '10.0 ~ 11.9'], ['c', '10.0 미만']]),
    what: '적혈구 안에서 산소를 나르는 단백질이에요. 낮으면 빈혈이 있는지 살펴봐요.',
    high: '낮게 나오면 철분이나 다른 원인을 알아보는 검사를 더 해 보자는 말을 들을 수 있어요.',
  },
  {
    k: 'bmi', n: '체질량지수', full: '체질량지수 (BMI)', g: '몸', u: 'kg/㎡', lo: 15, hi: 35, ok: [10, 60], dec: 1,
    bands: same([B(18.5, 'c'), B(25, 'a'), B(30, 'b'), B(INF, 'c')]),
    table: () => [['a', '18.5 ~ 24.9'], ['b', '25 ~ 29.9'], ['c', '18.5 미만, 30 이상']],
    what: '몸무게(kg)를 키(m)의 제곱으로 나눈 값이에요. 키에 비해 몸무게가 어느 정도인지 봐요.',
    high: '허리둘레와 함께 보고, 식사와 운동 이야기를 들을 수 있어요.',
  },
  {
    k: 'waist', n: '허리둘레', g: '몸', u: 'cm', lo: 60, hi: 110, ok: [40, 200], dec: 1,
    bands: sx => [B(sx === 'm' ? 90 : 85, 'a'), B(INF, 'b')],
    table: sx => [['a', sx === 'm' ? '90 미만' : '85 미만'], ['b', sx === 'm' ? '90 이상' : '85 이상']],
    what: '배 둘레예요. 배 안쪽에 쌓인 지방을 어림하는 데 써요.',
    high: '혈압·혈당·콜레스테롤과 함께 보자는 말을 들을 수 있어요.',
  },
  {
    k: 'up', n: '요단백', g: '소변', u: '', lo: 0, hi: 2, ok: [0, 2],
    bands: same([B(0, 'a', true), B(1, 'b', true), B(INF, 'c')]),
    table: () => [['a', '음성 (-)'], ['b', '약양성 (±)'], ['c', '양성 (+1) 이상']],
    what: '소변에 단백질이 섞여 나오는지 봐요. 콩팥이 거르는 상태를 짐작하는 데 써요.',
    high: '양성이면 다시 검사해 보자는 말을 들을 수 있어요. 열이 나거나 심한 운동 뒤에는 잠깐 나오기도 해요.',
  },
];
export const ITEM: Record<HcKey, Item> = Object.fromEntries(ITEMS.map(i => [i.k, i])) as Record<HcKey, Item>;
export const UP_TXT = ['음성', '약양성 ±', '양성 +'];

export const LV_TXT: Record<Lv, string> = { a: '정상 범위', b: '경계', c: '확인 권장', n: '기준 없음' };
export const LV_OFFICIAL: Record<Lv, string> = { a: '정상A', b: '정상B(경계)', c: '질환의심', n: '' };
export const SOURCE = '건강검진 실시기준 [별표 4] 별첨 「검사항목별 판정기준」 (보건복지부고시 제2026-6호)';

export function level(it: Item, v: number, sex: Sex): Lv {
  for (const b of it.bands(sex)) if (v < b.to || (b.le && v === b.to)) return b.lv;
  return 'n';
}

/** Bar segments [from, to, level] across the item's drawn range, and the labelled edges. */
export function segments(it: Item, sex: Sex): { segs: [number, number, Lv][]; ticks: number[] } {
  const segs: [number, number, Lv][] = [], ticks: number[] = [];
  let p = it.lo;
  for (const b of it.bands(sex)) {
    const to = Math.min(b.to, it.hi);
    if (to > p) segs.push([p, to, b.lv]);
    if (b.to < it.hi && b.to > it.lo) ticks.push(b.to);
    p = Math.max(p, to);
    if (p >= it.hi) break;
  }
  return { segs, ticks };
}

export const fmtV = (it: Item, v: number) => (it.k === 'up' ? UP_TXT[v] ?? String(v) : it.dec ? String(+v.toFixed(it.dec)) : String(Math.round(v * 10) / 10));

// ── reading the sheet ──────────────────────────────────────────────────────

/** Labels as they appear on result sheets (spaces removed, lower case). Order matters: most specific first. */
const LABELS: [HcKey | 'bp' | 'liver', RegExp][] = [
  ['bp', /혈압|최고\/?최저|수축기/],
  ['liver', /(ast|sgot).*(alt|sgpt)/],
  ['egfr', /gfr|사구체|여과율/],
  ['cr', /크레아티닌|크레아틴|creat/],
  ['ggt', /감마|지티피|gtp|ggt|r-gt|γ/],
  ['ast', /ast|sgot|에이에스티/],
  ['alt', /alt|sgpt|에이엘티/],
  ['hdl', /hdl|고밀도/],
  ['ldl', /ldl|저밀도/],
  ['tc', /총콜레|총콜|t\.?chol|totalchol/],
  ['tg', /중성지방|트리글|triglycer|^tg(?![a-z])/],
  ['fbs', /공복혈당|식전혈당|혈당|glucose|fbs/],
  ['hb', /혈색소|헤모글로빈|hemoglobin|^hb/],
  ['bmi', /체질량|bmi/],
  ['waist', /허리/],
  ['up', /요단백|단백뇨/],
];

/** Fix the usual OCR slips inside numbers: O/o → 0, l/I/| → 1, comma decimal → point. */
const isD = (c: string | undefined) => !!c && c >= '0' && c <= '9';
const digits = (s: string) => s
  .replace(/[Oo]/g, (c, i: number, str: string) => (isD(str[i - 1]) || isD(str[i + 1]) ? '0' : c))
  // l/I/| only next to a digit and not as the end of a unit such as "U/l" or "mg/dl".
  .replace(/[lI|]/g, (c, i: number, str: string) => (isD(str[i - 1]) || (isD(str[i + 1]) && !/[a-z/]/i.test(str[i - 1] || '')) ? '1' : c))
  .replace(/(\d),(\d)/g, '$1.$2');
const nums = (s: string) => (digits(s).match(/\d+(?:\.\d+)?/g) || []).map(Number);

export type Read = { date: string | null; v: Partial<Record<HcKey, number>>; unsure: HcKey[] };

/** Pull the screening date and every result number found in the OCR text. */
export function readSheet(text: string): Read {
  const v: Partial<Record<HcKey, number>> = {}, unsure = new Set<HcKey>();
  let date: string | null = null;
  const dm = text.replace(/\s+/g, ' ').match(/(20\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/);
  if (dm) {
    const [y, m, d] = [+dm[1], +dm[2], +dm[3]];
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) date = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  const put = (k: HcKey, x: number | undefined, sure = true) => {
    if (x === undefined || v[k] !== undefined) return;
    const it = ITEM[k];
    v[k] = x;
    if (!sure || x < it.ok[0] || x > it.ok[1]) unsure.add(k);
  };
  for (const raw of text.split(/\n/)) {
    // Spaces go, except between two numbers: the phone's reader puts a row's cells on one line
    // ("혈색소 15 153"), and joining them would make 15153.
    const line = raw.toLowerCase().replace(/\s+/g, (m: string, i: number, str: string) => (isD(str[i - 1]) && isD(str[i + m.length]) ? ' ' : ''));
    if (!line) continue;
    for (const [k, re] of LABELS) {
      const m = line.match(re);
      if (!m) continue;
      const rest = line.slice((m.index || 0) + m[0].length);
      if (k === 'bp') {
        const p = digits(rest).match(/(\d{2,3})\/(\d{2,3})/);
        if (p) { put('sbp', +p[1]); put('dbp', +p[2]); }
        else { const n = nums(rest); put('sbp', n[0], false); put('dbp', n[1], false); }
      } else if (k === 'liver') {
        const n = nums(rest); put('ast', n[0]); put('alt', n[1]);
      } else if (k === 'up') {
        const r = rest.match(/약양성|양성|음성|±|\+|-/);
        if (r) put('up', r[0] === '음성' || r[0] === '-' ? 0 : r[0] === '약양성' || r[0] === '±' ? 1 : 2);
      } else {
        const it = ITEM[k];
        // Reference columns ("< 38", "0.51 ~ 0.95", "정상치 200") are not results: drop them.
        const res = rest.replace(/\d+(?:\.\d+)?\s*[~∼～–]\s*\d+(?:\.\d+)?/g, ' ').replace(/[<>≤≥]=?\s*\d+(?:\.\d+)?/g, ' ').replace(/(정상|참고|기준).*$/, '');
        const n = nums(res);
        // First number that a real sheet could hold; reference columns come after the result.
        const fits = (x: number) => x >= it.ok[0] && x <= it.ok[1];
        const good = n.find(fits);
        // A number the reader split in two ("1 85" for 185): join neighbours when no single number fits.
        const ws = good === undefined ? (digits(res).match(/\d+(?:\.\d+)?/g) || []) : [];
        const joined = ws.slice(1).map((w, i) => ws[i] + w).filter(x => !ws[0].includes('.') && /^\d+(\.\d+)?$/.test(x)).map(Number).find(fits);
        if (good === undefined && joined !== undefined) put(k, joined, false);
        else put(k, good ?? n[0], good !== undefined && good === n[0]);
      }
      break;
    }
  }
  return { date, v, unsure: [...unsure] };
}

/** How many items a reading found: used to choose the best of several OCR passes. */
export const readScore = (text: string) => Object.keys(readSheet(text).v).length;
