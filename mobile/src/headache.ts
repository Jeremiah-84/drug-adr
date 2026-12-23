// 두통달력: counting the days with headache and the days a headache medicine was taken.
// It only counts what the person wrote down. The monthly numbers are the medicine-day limits in the
// medication-overuse headache criteria of the International Classification of Headache Disorders
// (ICHD-3, 8.2); nothing here says that a person has that condition.

/** none / mild / moderate / severe; null = a medicine or symptom was logged but not how bad it was. */
export type HLevel = 0 | 1 | 2 | 3;
export type HClass = 'sim' | 'com' | 'tri' | 'erg' | 'opi' | 'oth';
/** A medicine the person takes for headache. `on` = shown as a button (kept when off, past days still name it). */
export type HDrug = { k: string; name: string; ids: string[]; cls: HClass; on: boolean };
/** One time a medicine was taken. `e` = two hours later: 1 better, 0 about the same. */
export type HTake = { k: string; t: string; e?: 0 | 1 };
export type HDay = { lv: HLevel | null; meds: HTake[]; sym: HSym[] };
export type HSym = 'nau' | 'pho' | 'son' | 'one' | 'aur';
export type Headache = { drugs: HDrug[]; days: Record<string, HDay> };

export const LEVELS = ['없음', '약함', '보통', '심함'];
export const SYMS: [HSym, string][] = [['nau', '메스꺼움'], ['pho', '빛이 불편함'], ['son', '소리가 불편함'], ['one', '한쪽만 아픔'], ['aur', '번쩍이는 조짐']];
/** Name and medicine days a month in the ICHD-3 criteria (`oth`: no number in the criteria). */
export const CLASSES: Record<HClass, { t: string; lim: number | null }> = {
  sim: { t: '단순 진통제', lim: 15 }, com: { t: '복합진통제', lim: 10 }, tri: { t: '트립탄', lim: 10 },
  erg: { t: '에르고타민', lim: 10 }, opi: { t: '오피오이드 진통제', lim: 10 }, oth: { t: '그 밖의 약', lim: null },
};
export const CLASS_KEYS = Object.keys(CLASSES) as HClass[];
/** Two or more classes together. */
export const ALL_LIMIT = 10;

const NSAID = new Set(['aspirin', 'celecoxib', 'aceclofenac', 'ibuprofen', 'dexibuprofen', 'naproxen', 'meloxicam', 'diclofenac', 'loxoprofen', 'zaltoprofen', 'pelubiprofen', 'polmacoxib', 'ketoprofen', 'dexketoprofen', 'ketorolac tromethamine', 'etoricoxib']);
const OPIOID = new Set(['tramadol', 'oxycodone', 'codeine', 'dihydrocodeine']);
const OTHER = new Set(['rimegepant', 'lasmiditan hemisuccinate']);

/** Class of a headache medicine from its ingredients; null = not a medicine taken for a headache. */
export function classify(ids: string[]): HClass | null {
  if (ids.some(i => i.endsWith('triptan'))) return 'tri';
  if (ids.some(i => i.startsWith('ergotamine'))) return 'erg';
  const n = ids.filter(i => NSAID.has(i)).length, a = ids.includes('acetaminophen'), o = ids.some(i => OPIOID.has(i));
  // Two anti-inflammatories in one entry is a brand family in the data (이지엔, 탁센), not one mixed pill.
  if (n > 1) return 'sim';
  const kinds = +(n > 0) + +a + +o;
  if (kinds > 1 || (kinds && ids.includes('caffeine'))) return 'com';
  if (o) return 'opi';
  if (kinds) return 'sim';
  return ids.some(i => OTHER.has(i)) ? 'oth' : null;
}

export const EMPTY: Headache = { drugs: [], days: {} };
export const blankDay = (): HDay => ({ lv: null, meds: [], sym: [] });
export const dayOf = (h: Headache, k: string): HDay => h.days[k] || blankDay();
/** A headache day: a level was picked, or a headache medicine was taken and no level was picked. */
export const ached = (d: HDay) => (d.lv === null ? d.meds.length > 0 : d.lv > 0);

/** Change one day; a day left with nothing in it is removed. */
export function putDay(h: Headache, k: string, f: (d: HDay) => HDay): Headache {
  const days = { ...h.days }, d = f(dayOf(h, k));
  if (d.lv === null && !d.meds.length && !d.sym.length) delete days[k]; else days[k] = d;
  return { ...h, days };
}

/** Log a medicine. "없음" picked earlier that day no longer holds, so the level goes back to not recorded. */
export const addTake = (h: Headache, k: string, drug: string, t: string): Headache =>
  putDay(h, k, d => ({ ...d, lv: d.lv || null, meds: [...d.meds, { k: drug, t }].sort((a, b) => a.t.localeCompare(b.t)) }));

export const hm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
/** Move a time by n minutes, staying inside the day (and not past `max` minutes). */
export const shift = (t: string, n: number, max = 1439) => {
  const [a, b] = t.split(':').map(Number);
  return hm(Math.max(0, Math.min(max, a * 60 + b + n)));
};

export const ym = (y: number, m: number) => `${y}-${String(m + 1).padStart(2, '0')}`;

export type MonthSum = {
  /** Days with anything written down. */
  noted: number;
  ache: number; med: number;
  /** Medicine days per class, and over all classes that have a number when two or more were used. */
  classes: { c: HClass; n: number }[]; mixed: number | null;
  drugs: { d: HDrug; n: number; asked: number; better: number }[];
  syms: { t: string; n: number }[];
};

/** Everything the calendar and the summary show for one month. All medicine numbers are days, not pills. */
export function monthSum(h: Headache, y: number, m: number): MonthSum {
  const p = ym(y, m) + '-', list = Object.entries(h.days).filter(([k]) => k.startsWith(p)).map(([, d]) => d);
  const cls = new Map(h.drugs.map(d => [d.k, d.cls]));
  const of = (d: HDay) => new Set(d.meds.map(x => cls.get(x.k) || 'oth'));
  const classes = CLASS_KEYS.map(c => ({ c, n: list.filter(d => of(d).has(c)).length })).filter(x => x.n);
  const limited = classes.filter(x => CLASSES[x.c].lim !== null);
  return {
    noted: list.length,
    ache: list.filter(ached).length,
    med: list.filter(d => d.meds.length).length,
    classes,
    mixed: limited.length > 1 ? list.filter(d => [...of(d)].some(c => CLASSES[c].lim !== null)).length : null,
    drugs: h.drugs.map(d => {
      const e = list.flatMap(x => x.meds.filter(t => t.k === d.k && t.e !== undefined));
      return { d, n: list.filter(x => x.meds.some(t => t.k === d.k)).length, asked: e.length, better: e.filter(t => t.e === 1).length };
    }).filter(x => x.n).sort((a, b) => b.n - a.n),
    syms: SYMS.map(([k, t]) => ({ t, n: list.filter(d => d.sym.includes(k)).length })).filter(x => x.n).sort((a, b) => b.n - a.n),
  };
}
