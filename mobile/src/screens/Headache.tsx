import { useState, type ReactNode } from 'react';
import { ALL_LIMIT, CLASSES, CLASS_KEYS, EMPTY, LEVELS, SYMS, addTake, classify, dayOf, hm, monthSum, putDay, shift, ym, type HClass, type HDay, type HDrug, type HLevel, type Headache as HeadacheT } from '../headache';
import { search } from '../real';
import { dayKey, useApp } from '../state';
import { Back, Heading, Sheet } from '../ui';
import { Camera, ChevronRight } from '../icons';

// 두통달력: one tap on the home page when a headache medicine is taken, a calendar that counts the
// days, and a page to show the doctor. It counts days only and never says what they mean for the
// person. Everything stays in this phone's storage; no ads on these screens.

const LOCALE = { ko: 'ko-KR', en: 'en-US', zh: 'zh-CN', ja: 'ja-JP' } as const;
const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
/** Level name. 「보통」 is also the app's word for normal text size, so other languages need their own entry here. */
const lvKey = (i: number, lang: string) => (i === 2 && lang !== 'ko' ? '두통이 보통' : LEVELS[i]);
/** The bars run from 0 to this many days. */
const BAR_MAX = 20;
const noon = (k: string) => new Date(k + 'T12:00:00');
const nowHm = () => { const d = new Date(); return hm(d.getHours() * 60 + d.getMinutes()); };

/** The current member's headache notes and the ways to change them. */
function useHeadache() {
  const { s, me, edit, set, flash, L, F } = useApp();
  const h = me.headache || EMPTY;
  const change = (f: (h: HeadacheT) => HeadacheT) => edit(m => ({ headache: f(m.headache || EMPTY) }));
  /** Change, then offer to put everything back as it was. */
  const withUndo = (msg: string, f: (h: HeadacheT) => HeadacheT) => {
    const id = me.id, old = me.headache;
    change(f);
    flash(msg, () => set(st => ({ members: st.members.map(m => (m.id === id ? { ...m, headache: old } : m)) })));
  };
  return {
    h, on: h.drugs.filter(d => d.on), change,
    day: (k: string, f: (d: HDay) => HDay) => change(x => putDay(x, k, f)),
    take: (k: string, d: HDrug, t: string) => withUndo(F('{0}, {1} 기록했어요', d.name, t), x => addTake(x, k, d.k, t)),
    drop: (k: string, i: number) => withUndo(L('약 기록을 지웠어요'), x => putDay(x, k, d => ({ ...d, meds: d.meds.filter((_, j) => j !== i) }))),
    nameOf: (k: string) => h.drugs.find(d => d.k === k)?.name || '',
    month: (y: number, m: number) => new Date(y, m, 1).toLocaleDateString(LOCALE[s.lang], { month: 'long' }),
    date: (k: string, o: Intl.DateTimeFormatOptions) => noon(k).toLocaleDateString(LOCALE[s.lang], o),
  };
}

function Pick({ on, onClick, children, className = '' }: { on: boolean; onClick: () => void; children: ReactNode; className?: string }) {
  return <button type="button" aria-pressed={on} className={'hd-pick ' + className + (on ? ' on' : '')} onClick={onClick}>{children}</button>;
}

function Levels({ k }: { k: string }) {
  const { s, L } = useApp(), { h, day } = useHeadache();
  const lv = dayOf(h, k).lv;
  return (
    <div className="hd-lv" role="group" aria-label={L('두통 정도')}>
      {LEVELS.map((t, i) => <Pick key={t} on={lv === i} onClick={() => day(k, d => ({ ...d, lv: d.lv === i ? null : i as HLevel }))}>{L(lvKey(i, s.lang))}</Pick>)}
    </div>
  );
}

/** Home page: log a medicine with one tap, rate today, open the calendar. A small line until it is set up. */
export function HeadacheHome() {
  const { set, go, L, F } = useApp(), { h, on, take, drop, nameOf, month } = useHeadache();
  const now = new Date(), y = now.getFullYear(), m = now.getMonth(), k = dayKey(now);
  const open = () => { set({ hdYM: [y, m] }); go('headache'); };
  if (!h.drugs.length && !Object.keys(h.days).length) {
    return (
      <button className="tap mcard hd-row" onClick={open}>
        <span className="col" style={{ gap: 3, alignItems: 'flex-start' }}>
          <span className="serif" style={{ fontSize: 16 }}>{L('두통달력')}</span>
          <span className="muted" style={{ fontSize: 13, lineHeight: 1.5 }}>{L('두통이 있던 날과 약 먹은 날을 세어 드려요')}</span>
        </span>
        <ChevronRight size={18} stroke="var(--ms-line2)" />
      </button>
    );
  }
  const sum = monthSum(h, y, m), today = dayOf(h, k);
  return (
    <>
      <section className="mcard hd-card">
        <div className="hd-row"><h2 className="hd-h">{L('두통약 먹었어요')}</h2><button className="tap hd-link" onClick={() => set({ hdPick: true })}>{L('약 고르기')}</button></div>
        {on.map(d => (
          <button key={d.k} className="hd-take" onClick={() => take(dayKey(), d, nowHm())}>
            <span className="col" style={{ alignItems: 'flex-start', minWidth: 0 }}><b>{d.name}</b><span style={{ fontSize: 13 }}>{L(CLASSES[d.cls].t)}</span></span>
            <span className="hd-now">{L('지금 먹음')}</span>
          </button>
        ))}
        <span className="muted" style={{ fontSize: 13.5 }}>{L(on.length ? '누른 시각이 바로 기록돼요.' : '약을 고르면 여기에 버튼이 생겨요.')}</span>
      </section>
      <section className="mcard hd-card">
        <h2 className="hd-h">{L('오늘 얼마나 아팠나요?')}</h2>
        <Levels k={k} />
        {today.meds.map((t, i) => (
          <div key={i} className="hd-row hd-line"><span style={{ minWidth: 0 }}><b className="tnum">{t.t}</b> {nameOf(t.k)}</span><button className="tap hd-del" onClick={() => drop(k, i)}>{L('지우기')}</button></div>
        ))}
      </section>
      <button className="tap mcard hd-card" onClick={open}>
        <span className="hd-row"><span className="hd-h">{F('{0} 두통달력', month(y, m))}</span><span className="hd-link">{L('달력 보기')} ›</span></span>
        <span className="hd-two">
          <span className="muted">{L('두통 있던 날')}<b className="hd-num">{F('{0}일', sum.ache)}</b></span>
          <span className="muted">{L('약 먹은 날')}<b className="hd-num">{F('{0}일', sum.med)}</b></span>
        </span>
      </button>
    </>
  );
}

/** 기록 tab: the way into the calendar. */
export function HeadacheLink() {
  const { set, go, L, F } = useApp(), { h } = useHeadache();
  const d = new Date(), sum = monthSum(h, d.getFullYear(), d.getMonth());
  return (
    <button className="tap mcard hd-row" onClick={() => { set({ hdYM: [d.getFullYear(), d.getMonth()] }); go('headache'); }}>
      <span className="col" style={{ gap: 2, alignItems: 'flex-start' }}>
        <span className="serif" style={{ fontSize: 15, fontWeight: 600 }}>{L('두통달력')}</span>
        <span className="sub" style={{ fontSize: 12 }}>{sum.noted ? F('이번 달 두통 {0}일 · 약 {1}일', sum.ache, sum.med) : L('두통이 있던 날과 약 먹은 날을 세어 드려요')}</span>
      </span>
      <ChevronRight />
    </button>
  );
}

function Bar({ t, n, lim }: { t: string; n: number; lim: number | null }) {
  const { L, F } = useApp();
  return (
    <div className="col" style={{ gap: 6 }}>
      <div className="hd-row" style={{ fontSize: 15 }}><span>{L(t)}</span><b className="tnum">{F('{0}일', n)}</b></div>
      <div className="hd-bar" aria-hidden="true">
        <i style={{ width: Math.min(100, (n / BAR_MAX) * 100) + '%' }} />
        {lim !== null && <s style={{ left: (lim / BAR_MAX) * 100 + '%' }} />}
      </div>
      <span className="muted" style={{ fontSize: 13 }}>{lim !== null ? F('세로선은 월 {0}일', lim) : L('기준 날수가 정해지지 않은 약')}</span>
    </div>
  );
}

export function Headache() {
  const { s, me, set, go, L, F } = useApp(), { h, on, month, date } = useHeadache();
  const [y, m] = s.hdYM, now = new Date(), today = dayKey(now);
  const last = y > now.getFullYear() || (y === now.getFullYear() && m >= now.getMonth());
  const move = (n: number) => { const d = new Date(y, m + n, 1); set({ hdYM: [d.getFullYear(), d.getMonth()] }); };
  const lead = new Date(y, m, 1).getDay(), len = new Date(y, m + 1, 0).getDate(), sum = monthSum(h, y, m);
  return (
    <div className="page">
      <Back />
      <Heading title={L('두통달력')} sub={s.members.length > 1 ? me.name || L(me.rel) : undefined} />
      <div>
        <div className="hd-row">
          <button className="tap hd-arrow" onClick={() => move(-1)} aria-label={L('이전 달')}>‹</button>
          <h2 className="hd-h" style={{ fontSize: 20 }}>{new Date(y, m, 1).toLocaleDateString(LOCALE[s.lang], { year: 'numeric', month: 'long' })}</h2>
          <button className="tap hd-arrow" onClick={() => move(1)} disabled={last} aria-label={L('다음 달')}>›</button>
        </div>
        <div className="hd-grid hd-week" aria-hidden="true">{WEEK.map((w, i) => <span key={i}>{L(w)}</span>)}</div>
        <div className="hd-grid">
          {Array.from({ length: lead }, (_, i) => <span key={'b' + i} />)}
          {Array.from({ length: len }, (_, i) => {
            const k = ym(y, m) + '-' + String(i + 1).padStart(2, '0'), d = h.days[k];
            const label = [date(k, { month: 'long', day: 'numeric' }), d ? L('두통') + ' ' + L(d.lv === null ? '정도 기록 없음' : lvKey(d.lv, s.lang)) : L('기록 없음'), d?.meds.length ? L('약 먹은 날') : ''].filter(Boolean).join(', ');
            return (
              <button key={k} className={'hd-day' + (d?.lv ? ' l' + d.lv : '') + (k === today ? ' now' : '')} disabled={k > today} aria-label={label}
                onClick={() => { set({ hdDay: k }); go('headday'); }}>
                <span className="tnum">{i + 1}</span>{d && d.meds.length > 0 && <i className="hd-mark" />}
              </button>
            );
          })}
        </div>
        <div className="hd-key" aria-hidden="true">
          {LEVELS.slice(1).map((t, i) => <span key={t}><i className={'hd-sw l' + (i + 1)} />{L(lvKey(i + 1, s.lang))}</span>)}
          <span><i className="hd-mark" />{L('약 먹은 날')}</span>
        </div>
        <p className="muted" style={{ fontSize: 13.5, margin: '10px 0 0' }}>{L('날짜를 누르면 그날 기록을 적거나 고칠 수 있어요.')}</p>
      </div>
      {!on.length && <button className="btn btn-secondary cta" onClick={() => set({ hdPick: true })}>{L('두통 때 먹는 약 고르기')}</button>}
      <section className="mcard hd-card">
        <div className="hd-row"><h2 className="hd-h">{F('{0}에 약 먹은 날', month(y, m))}</h2><b className="hd-num">{F('{0}일', sum.med)}</b></div>
        {sum.mixed !== null && <Bar t="모두 합쳐서" n={sum.mixed} lim={ALL_LIMIT} />}
        {sum.classes.map(x => <Bar key={x.c} t={CLASSES[x.c].t} n={x.n} lim={CLASSES[x.c].lim} />)}
        <p className="muted hd-note">{L('세로선은 국제두통질환분류의 약물과용두통 기준에 나오는 날수예요. 석 달 넘게 이어지는지도 함께 봐요. 이 달력은 날수만 세고 진단하지 않아요.')}</p>
      </section>
      <button className="btn btn-primary cta" onClick={() => go('headsum')}>{L('진료 때 보여 주기')}</button>
      {on.length > 0 && <button className="tap hd-link" style={{ alignSelf: 'center' }} onClick={() => set({ hdPick: true })}>{L('약 고르기')}</button>}
    </div>
  );
}

export function HeadacheDay() {
  const { s, set, L } = useApp(), { h, on, day, take, drop, nameOf, date } = useHeadache();
  const k = s.hdDay || dayKey(), d = dayOf(h, k), isToday = k === dayKey();
  const upd = (i: number, f: (t: HDay['meds'][number]) => HDay['meds'][number]) => day(k, x => ({ ...x, meds: x.meds.map((t, j) => (j === i ? f(t) : t)) }));
  // A time later than now cannot be logged for today.
  const max = isToday ? s.now : 1439;
  return (
    <div className="page">
      <Back />
      <Heading title={date(k, { month: 'long', day: 'numeric', weekday: 'long' })} />
      <section className="mcard hd-card"><h2 className="hd-h">{L('두통')}</h2><Levels k={k} /></section>
      <section className="mcard hd-card">
        <h2 className="hd-h">{L('먹은 약')}</h2>
        {!d.meds.length && <p className="muted" style={{ margin: 0, fontSize: 14 }}>{L('이날 먹은 두통약이 없어요.')}</p>}
        {d.meds.map((t, i) => (
          <div key={i} className="hd-dose">
            <div className="hd-row"><b style={{ minWidth: 0 }}>{nameOf(t.k)}</b><button className="tap hd-del" onClick={() => drop(k, i)}>{L('지우기')}</button></div>
            <div className="row" style={{ gap: 8 }}>
              <button className="hd-step" onClick={() => upd(i, x => ({ ...x, t: shift(x.t, -30) }))} aria-label={L('30분 앞으로')}>−</button>
              <b className="tnum" style={{ minWidth: 64, textAlign: 'center', fontSize: 18 }}>{t.t}</b>
              <button className="hd-step" onClick={() => upd(i, x => ({ ...x, t: shift(x.t, 30, max) }))} aria-label={L('30분 뒤로')}>+</button>
            </div>
            <span className="muted" style={{ fontSize: 14 }}>{L('2시간 뒤에는 어땠나요?')}</span>
            <div className="hd-eff">
              {([['나아졌어요', 1], ['비슷했어요', 0]] as const).map(([w, v]) => (
                <Pick key={w} on={t.e === v} onClick={() => upd(i, ({ e, ...x }) => (e === v ? x : { ...x, e: v }))}>{L(w)}</Pick>
              ))}
            </div>
          </div>
        ))}
        {on.map(x => <button key={x.k} className="btn btn-secondary hd-add" onClick={() => take(k, x, isToday ? nowHm() : '12:00')}>+ {x.name}</button>)}
        <button className="tap hd-link" onClick={() => set({ hdPick: true })}>{L('약 고르기')}</button>
      </section>
      <section className="mcard hd-card">
        <h2 className="hd-h">{L('함께 있던 증상')}</h2>
        <div className="hd-syms">
          {SYMS.map(([c, t]) => <Pick key={c} className="round" on={d.sym.includes(c)} onClick={() => day(k, x => ({ ...x, sym: x.sym.includes(c) ? x.sym.filter(q => q !== c) : [...x.sym, c] }))}>{L(t)}</Pick>)}
        </div>
      </section>
      <p className="muted" style={{ margin: 0, fontSize: 14 }}>{L('누르면 바로 저장돼요. 기록은 이 휴대폰 안에만 있어요.')}</p>
    </div>
  );
}

/** Three months ending with the month on show in the calendar, to show or send to the doctor. */
export function HeadacheSum() {
  const { s, me, flash, L, F } = useApp(), { h, month, date } = useHeadache();
  const [y, m] = s.hdYM, today = dayKey();
  const months = [-2, -1, 0].map(n => { const d = new Date(y, m + n, 1); return { y: d.getFullYear(), m: d.getMonth(), sum: monthSum(h, d.getFullYear(), d.getMonth()) }; });
  const from = ym(months[0].y, months[0].m) + '-01', end = ym(y, m) + '-' + String(new Date(y, m + 1, 0).getDate()).padStart(2, '0'), to = end < today ? end : today;
  const cur = months[2].sum, name = month(y, m), full = { year: 'numeric', month: 'long', day: 'numeric' } as const;
  const eff = (x: { asked: number; better: number }) => (x.asked ? F('2시간 뒤 나아짐 {0}번 중 {1}번', x.asked, x.better) : L('2시간 뒤 기록 없음'));
  const text = [
    [me.name, F('두통 기록 {0} ~ {1}', date(from, full), date(to, full))].filter(Boolean).join(' · '),
    ...months.map(x => month(x.y, x.m) + ': ' + (x.sum.noted ? F('두통 {0}일 · 약 {1}일', x.sum.ache, x.sum.med) : L('기록 없음'))),
    ...(cur.drugs.length ? ['', F('{0}에 먹은 약', name), ...cur.drugs.map(x => `- ${x.d.name} (${L(CLASSES[x.d.cls].t)}): ${F('{0}일', x.n)}, ${eff(x)}`)] : []),
    ...(cur.syms.length ? ['', F('{0}에 함께 있던 증상', name), ...cur.syms.map(x => `- ${L(x.t)}: ${F('{0}일', x.n)}`)] : []),
    '', L('본인이 적은 기록이며 진단이 아니에요.'),
  ].join('\n');
  const share = async () => {
    const nav = navigator as Navigator & { share?: (d: { text: string }) => Promise<void> };
    try { if (nav.share) { await nav.share({ text }); return; } } catch { return; }
    try { await navigator.clipboard.writeText(text); flash(L('글로 복사했어요')); } catch { flash(L('복사하지 못했어요')); }
  };
  return (
    <div className="page">
      <Back />
      <Heading title={L('석 달 두통 기록')} sub={[s.members.length > 1 ? me.name || L(me.rel) : '', F('{0}부터 {1}까지', date(from, full), date(to, full))].filter(Boolean).join(' · ')} />
      <section className="mcard hd-card" style={{ gap: 12 }}>
        <div className="hd-key" style={{ paddingTop: 0 }}><span><i className="hd-sw l2" />{L('두통 있던 날')}</span><span><i className="hd-sw med" />{L('약 먹은 날')}</span></div>
        {months.map(x => (
          <div key={x.m} className="hd-mon">
            <b>{new Date(x.y, x.m, 1).toLocaleDateString(LOCALE[s.lang], { month: 'short' })}</b>
            {x.sum.noted ? (
              <div className="col" style={{ gap: 4, minWidth: 0 }}>
                {([['l2', x.sum.ache], ['med', x.sum.med]] as const).map(([c, n]) => <div key={c} className="hd-mbar"><i className={'hd-sw ' + c} style={{ width: `calc((100% - 56px) * ${n / 31})` }} /><span className="tnum">{F('{0}일', n)}</span></div>)}
              </div>
            ) : <span className="muted" style={{ fontSize: 14 }}>{L('기록 없음')}</span>}
          </div>
        ))}
      </section>
      <section className="mcard hd-card" style={{ gap: 10 }}>
        <h2 className="hd-h">{F('{0}에 먹은 약', name)}</h2>
        {!cur.drugs.length && <span className="muted" style={{ fontSize: 14 }}>{L('기록 없음')}</span>}
        {cur.drugs.map(x => (
          <div key={x.d.k} className="hd-line"><div className="hd-row"><b style={{ minWidth: 0 }}>{x.d.name}</b><b className="tnum">{F('{0}일', x.n)}</b></div>
            <span className="muted" style={{ fontSize: 14 }}>{L(CLASSES[x.d.cls].t)} · {eff(x)}</span></div>
        ))}
      </section>
      <section className="mcard hd-card" style={{ gap: 10 }}>
        <h2 className="hd-h">{F('{0}에 함께 있던 증상', name)}</h2>
        {!cur.syms.length && <span className="muted" style={{ fontSize: 14 }}>{L('기록 없음')}</span>}
        {cur.syms.map(x => <div key={x.t} className="hd-row"><span>{L(x.t)}</span><b className="tnum">{F('{0}일', x.n)}</b></div>)}
      </section>
      <button className="btn btn-primary cta" onClick={share}>{L('글로 보내기')}</button>
      <p className="muted" style={{ margin: 0, fontSize: 14 }}>{L('본인이 적은 기록이며 진단이 아니에요.')}</p>
    </div>
  );
}

/** Choose which medicines are for headaches: from the person's own list and scans, by name, or typed in. */
export function HeadachePick() {
  const { s } = useApp();
  return s.hdPick ? <PickBody /> : null;
}

function PickBody() {
  const { s, me, set, go, L, F } = useApp(), { h, change } = useHeadache();
  const [q, setQ] = useState('');
  // While searching the sheet fills the screen, so the results are not behind the phone's keyboard.
  const [tall, setTall] = useState(false);
  const close = () => set({ hdPick: false });
  const have = new Set(h.drugs.map(d => d.name));
  // Candidates: headache-type medicines in 내 약 and in recent scans that are not on the list yet.
  const seen = new Set<string>();
  const cand = [...me.meds, ...me.scans.flatMap(x => x.found)].filter(x => !have.has(x.name) && !seen.has(x.name) && classify(x.ids) && !!seen.add(x.name)).slice(0, 8);
  const word = q.trim();
  const hits = word ? search(word, s.lang).filter(x => classify(x.ids) && !have.has(x.label)).slice(0, 6) : [];
  const add = (name: string, ids: string[], cls: HClass) => { change(x => ({ ...x, drugs: [...x.drugs, { k: Date.now().toString(36) + x.drugs.length, name, ids, cls, on: true }] })); setQ(''); };
  const upd = (k: string, p: Partial<HDrug>) => change(x => ({ ...x, drugs: x.drugs.map(d => (d.k === k ? { ...d, ...p } : d)) }));
  const kind = (c: HClass) => L(CLASSES[c].t) + (CLASSES[c].lim ? ' · ' + F('월 {0}일 기준', CLASSES[c].lim!) : '');
  const fresh = (x: { name: string; ids: string[] }) => {
    const c = classify(x.ids)!;
    return <button key={x.name} className="hd-opt" onClick={() => add(x.name, x.ids, c)}><span className="col" style={{ alignItems: 'flex-start', minWidth: 0 }}><b>{x.name}</b><span className="muted" style={{ fontSize: 13 }}>{kind(c)}</span></span><b className="hd-now">{L('고르기')}</b></button>;
  };
  return (
    <Sheet onClose={close} gap={14} className={'hd-sheet' + (tall ? ' tall' : '')} label={L('두통 때 먹는 약')}>
      <div className="col" style={{ gap: 2 }}><h2 className="hd-h" style={{ fontSize: 21 }}>{L('두통 때 먹는 약')}</h2><span className="muted" style={{ fontSize: 14 }}>{L('고른 약이 홈에 버튼으로 나와요.')}</span></div>
      <div className="hd-list">
        <input className="hd-in" type="search" value={q} maxLength={40} onFocus={() => setTall(true)} onChange={e => setQ(e.target.value)} placeholder={L('약 이름으로 찾기')} aria-label={L('약 이름으로 찾기')} />
        {hits.map(x => fresh({ name: x.label, ids: x.ids }))}
        {word.length > 1 && !have.has(word) && !hits.some(x => x.label === word) && (
          <button className="hd-opt" onClick={() => add(word, [], 'oth')}><span className="col" style={{ alignItems: 'flex-start', minWidth: 0 }}><b>{F('「{0}」 그대로 넣기', word)}</b><span className="muted" style={{ fontSize: 13 }}>{L('넣은 다음 종류를 골라 주세요')}</span></span><b className="hd-now">+</b></button>
        )}
        {h.drugs.map(d => (
          <div key={d.k} className={'hd-opt col' + (d.on ? ' on' : '')}>
            <button className="tap hd-row" aria-pressed={d.on} onClick={() => upd(d.k, { on: !d.on })}><b style={{ minWidth: 0 }}>{d.name}</b><b className="hd-now">{d.on ? '✓ ' + L('고름') : L('고르기')}</b></button>
            {d.on && (
              <label className="hd-kind"><span className="muted">{L('종류')}</span>
                <select value={d.cls} onChange={e => upd(d.k, { cls: e.target.value as HClass })}>{CLASS_KEYS.map(c => <option key={c} value={c}>{kind(c)}</option>)}</select>
              </label>
            )}
          </div>
        ))}
        {cand.map(fresh)}
      </div>
      <button className="btn btn-secondary" style={{ minHeight: 48, gap: 8 }} onClick={() => { set({ hdPick: false, mode: 'rx' }); go('scan'); }}><Camera size={18} />{L('약봉투 찍어서 찾기')}</button>
      <button className="btn btn-primary cta" onClick={close}>{L('다 골랐어요')}</button>
    </Sheet>
  );
}
