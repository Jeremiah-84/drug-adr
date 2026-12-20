import { useState } from 'react';
import { ITEM, ITEMS, LV_OFFICIAL, LV_TXT, SOURCE, fmtV, level, segments, UP_TXT, type Checkup as CheckupT, type HcKey, type Item, type Lv, type Sex } from '../checkup';
import { dayKey, useApp, type Member } from '../state';
import { Back, Heading, Segment } from '../ui';
import { Camera, ChevronRight } from '../icons';

// 건강검진 tab: photograph the national screening result sheet, check the numbers the phone read,
// then see each one on the official judgement bands. No diagnosis: the bands and what each test
// measures, and a gentle pointer to talk it over with a doctor. Nothing leaves the phone.

const KO_DATE = (d: string) => d.replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$1.$2.$3');
const pct = (it: Item, x: number) => Math.max(2, Math.min(98, ((x - it.lo) / (it.hi - it.lo)) * 100));
const ORDER: Record<Lv, number> = { c: 0, b: 1, n: 2, a: 3 };
/** Heading for "what people often hear" depends on which way is the concern. */
const HEAR: Partial<Record<HcKey, string>> = { hdl: '낮게 나오면 흔히 듣는 말', egfr: '낮게 나오면 흔히 듣는 말', hb: '낮게 나오면 흔히 듣는 말', bmi: '높거나 낮게 나오면 흔히 듣는 말', up: '양성으로 나오면 흔히 듣는 말' };
const who = (m: Member) => m.name || m.rel;

/** Items of a result with a value, each with its level. */
const rows = (c: CheckupT) => ITEMS.filter(it => c.v[it.k] !== undefined).map(it => ({ it, v: c.v[it.k]!, lv: level(it, c.v[it.k]!, c.sex) }));

export function LvChip({ lv, official }: { lv: Lv; official?: boolean }) {
  const { L } = useApp();
  return <span className={'hc-chip hc-' + lv}>{official ? L('공단 기준') + ' ' + L(LV_OFFICIAL[lv]) : L(LV_TXT[lv])}</span>;
}

/** The official bands as a coloured bar, with the person's value as a dot. */
function Bar({ it, v, sex }: { it: Item; v: number; sex: Sex }) {
  if (it.k === 'up') {
    return (
      <div className="hc-cats">
        {UP_TXT.map((t, i) => <span key={t} className={v === i ? 'on hc-' + level(it, i, sex) : ''}>{t}</span>)}
      </div>
    );
  }
  const { segs, ticks } = segments(it, sex), w = it.hi - it.lo;
  return (
    <div aria-hidden="true">
      <div className="hc-track">
        {segs.map(([a, b, lv], i) => <i key={i} className={'hc-z' + lv} style={{ width: ((b - a) / w) * 100 + '%' }} />)}
        <span className="hc-dot" style={{ left: pct(it, v) + '%' }} />
      </div>
      <div className="hc-ticks">{ticks.map(x => <span key={x} style={{ left: pct(it, x) + '%' }}>{x}</span>)}</div>
    </div>
  );
}

function Intro() {
  const { me, s, set, go, L } = useApp();
  const scan = () => { set({ mode: 'hc' }); go('scan'); };
  const type = () => { set({ hcDraft: { date: dayKey(), sex: 'm', v: {}, unsure: [] } }); go('hcedit'); };
  return (
    <div className="page" style={{ paddingTop: 16 }}>
      <Heading me eyebrow="HEALTH CHECKUP" title={L('건강검진')} sub={s.members.length > 1 ? who(me) : undefined} />
      <div className="mcard col" style={{ gap: 12 }}>
        <span className="kicker">{L('검진표 보기')}</span>
        <span className="title" style={{ fontSize: 20 }}>{L('받은 결과표를 찍어 주세요.')}<br />{L('숫자를 읽어서 정리해 드려요.')}</span>
        <div className="hc-lock">{L('사진은 이 휴대폰 안에서만 읽고, 어디로도 보내지 않아요.')}</div>
        <button className="btn btn-primary cta" onClick={scan} style={{ gap: 8 }}><Camera size={20} />{L('검진표 찍기')}</button>
        <button className="btn btn-secondary cta" onClick={type}>{L('직접 입력하기')}</button>
      </div>
      <div className="mcard col" style={{ gap: 10 }}>
        <span className="kicker">{L('잘 읽히게 찍는 법')}</span>
        <ol className="hc-tips">
          {['밝은 곳에서, 종이를 평평하게 펴 주세요.', '「검사 결과」 표가 화면 틀 안에 다 들어오게 찍어 주세요.', '읽은 숫자는 다음 화면에서 확인하고 고칠 수 있어요.'].map((t, i) => <li key={t}><i>{i + 1}</i>{L(t)}</li>)}
        </ol>
      </div>
      <div className="mcard col" style={{ gap: 6 }}>
        <span className="kicker">{L('이렇게 보여 드려요')}</span>
        <span className="muted" style={{ fontSize: 13.5, lineHeight: 1.6 }}>{L('항목마다 국민건강보험공단 검진 판정 구간(정상A · 정상B(경계) · 질환의심) 위에 내 수치를 점으로 표시해요. 각 항목이 무엇을 재는지도 쉬운 말로 알려 드려요. 진단은 하지 않아요.')}</span>
      </div>
    </div>
  );
}

export function Checkup() {
  const { s, me, set, go, edit, flash, L, F } = useApp();
  const list = me.checks || [];
  const c = list.find(x => x.id === s.hcView) || list[0];
  const [del, setDel] = useState(false);
  if (!c) return <Intro />;
  const r = rows(c);
  const prev = list[list.indexOf(c) + 1];
  const n = { a: 0, b: 0, c: 0 } as Record<Lv, number>;
  r.forEach(x => { if (x.lv !== 'n') n[x.lv]++; });
  const talk = r.filter(x => x.lv === 'c');
  const groups = [...new Set(r.map(x => x.it.g))];
  const open = (k: HcKey) => { set({ hcItem: k }); go('hcitem'); };
  const fix = () => { set({ hcDraft: { id: c.id, date: c.date, sex: c.sex, v: { ...c.v }, unsure: [] } }); go('hcedit'); };
  const remove = () => {
    if (!del) { setDel(true); return; }
    edit(m => ({ checks: (m.checks || []).filter(x => x.id !== c.id) }));
    set({ hcView: '' }); setDel(false); flash(L('검진 결과를 지웠어요'));
  };
  const diff = (k: HcKey, v: number) => {
    const p = prev?.v[k];
    if (p === undefined || p === v || k === 'up') return null;
    return <span className="hc-diff">{v > p ? '▲' : '▼'} {F('작년 {0}', fmtV(ITEM[k], p))}</span>;
  };
  return (
    <div className="page">
      <Heading eyebrow={KO_DATE(c.date) + ' · ' + L('일반건강검진')} title={L('검진 결과')} sub={s.members.length > 1 ? who(me) : undefined} />
      {list.length > 1 && (
        <div className="hc-years" role="radiogroup">
          {list.map(x => <button key={x.id} role="radio" aria-checked={x.id === c.id} className={'pick' + (x.id === c.id ? ' on' : '')} onClick={() => set({ hcView: x.id })}>{KO_DATE(x.date)}</button>)}
        </div>
      )}
      <div className="hc-sum">
        {(['a', 'b', 'c'] as Lv[]).map(k => <div key={k} className={'hc-' + k}><b className="tnum">{n[k]}</b><span>{L(LV_TXT[k])}</span></div>)}
      </div>
      {talk.length > 0 && (
        <div className="hc-talk">
          <span className="hc-talk-h">{L('진료 때 의사와 이야기해 볼 것')}</span>
          {talk.map(x => (
            <button key={x.it.k} className="tap hc-talk-row" onClick={() => open(x.it.k)}>
              <span>{L(x.it.n)}</span><b className="tnum">{fmtV(x.it, x.v)} {x.it.u}</b><ChevronRight size={16} />
            </button>
          ))}
          <span className="hc-fine">{L('공단 기준 「질환의심」 구간에 있는 항목이에요. 결과표의 의사 소견도 함께 봐 주세요.')}</span>
        </div>
      )}
      {groups.map(g => (
        <div key={g} className="col" style={{ gap: 8 }}>
          <span className="hc-grp">{L(g)}</span>
          <div className="mcard list">
            {r.filter(x => x.it.g === g).map(x => (
              <button key={x.it.k} className="tap hc-item" onClick={() => open(x.it.k)}>
                <span className="hc-ih">
                  <span className="hc-nm">{L(x.it.n)}</span><LvChip lv={x.lv} />
                  <span className="hc-v tnum">{fmtV(x.it, x.v)}<small>{x.it.u}</small></span>
                </span>
                <Bar it={x.it} v={x.v} sex={c.sex} />
                {diff(x.it.k, x.v)}
              </button>
            ))}
          </div>
        </div>
      ))}
      <button className="btn btn-primary cta" onClick={() => go('hcsum')}>{L('진료 때 보여 주기')}</button>
      <div className="hc-acts">
        <button className="btn btn-secondary" onClick={() => { set({ mode: 'hc' }); go('scan'); }}>{L('새 검진표 찍기')}</button>
        <button className="btn btn-secondary" onClick={fix}>{L('숫자 고치기')}</button>
        <button className="btn btn-secondary" onClick={remove} style={del ? { color: 'var(--ms-warn)' } : undefined}>{del ? L('한 번 더 누르면 지워요') : L('지우기')}</button>
      </div>
      <span className="hc-fine">{L('판정 구간')}: {SOURCE}. {L('이 화면은 공식 기준과 내 수치를 나란히 보여 줄 뿐, 진단이 아니에요. 정확한 해석은 의사와 상의하세요.')}</span>
    </div>
  );
}

/** Check (and fix) the numbers the phone read, or type them in. */
export function HcEdit() {
  const { s, set, edit, flash, go, L, F } = useApp();
  const d = s.hcDraft;
  const [txt, setTxt] = useState<Partial<Record<HcKey, string>>>(() => Object.fromEntries(Object.entries(d?.v || {}).map(([k, v]) => [k, String(v)])));
  const [unsure, setUnsure] = useState<HcKey[]>(d?.unsure || []);
  const [date, setDate] = useState(d?.date || dayKey());
  const [sex, setSex] = useState<Sex>(d?.sex || 'm');
  if (!d) return <div className="page"><Back /></div>;
  const found = Object.keys(d.v).length;
  const put = (k: HcKey, x: string) => { setTxt(t => ({ ...t, [k]: x.replace(/[^\d.]/g, '') })); setUnsure(u => u.filter(y => y !== k)); };
  const save = () => {
    const v: Partial<Record<HcKey, number>> = {};
    for (const it of ITEMS) {
      const raw = txt[it.k];
      if (raw === undefined || raw === '') continue;
      const x = Number(raw);
      if (Number.isFinite(x)) v[it.k] = x;
    }
    if (!Object.keys(v).length) { flash(L('숫자를 한 개 이상 넣어 주세요')); return; }
    const id = d.id || String(Date.now());
    const rec: CheckupT = { id, date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : dayKey(), sex, v };
    edit(m => ({ checks: [rec, ...(m.checks || []).filter(x => x.id !== id)].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)) }));
    set({ hcDraft: null, hcView: id, stack: ['checkup'] });
    flash(L('검진 결과를 저장했어요'));
  };
  const retake = () => { set(x => ({ mode: 'hc', stack: [...x.stack.slice(0, -1), 'scan'] })); };
  const inp = (k: HcKey, w = 76) => (
    <input className={'inp hc-inp tnum' + (unsure.includes(k) ? ' hc-unsure' : '')} inputMode="decimal" aria-label={L(ITEM[k].n)}
      value={txt[k] ?? ''} placeholder="-" onChange={e => put(k, e.target.value)} style={{ width: w }} />
  );
  return (
    <div className="page">
      <Back />
      <Heading eyebrow="CHECK THE NUMBERS" title={d.read ? L('읽은 내용 확인') : d.id ? L('숫자 고치기') : L('검진 결과 입력')} />
      {d.read && (found ? (
        <div className="hc-note">
          {unsure.length > 0 && <span className="hc-chip hc-b">{F('{0}칸 확인 필요', unsure.length)}</span>}
          <span>{F('{0}개 항목을 읽었어요. 결과표와 맞는지 보고, 틀린 숫자는 눌러서 고쳐 주세요.', found)}</span>
        </div>
      ) : (
        <div className="hc-note"><span>{L('숫자를 찾지 못했어요. 다시 찍거나 아래 칸에 직접 넣어 주세요.')}</span></div>
      ))}
      <div className="mcard col" style={{ gap: 12 }}>
        <label className="hc-field"><span>{L('검진일')}</span><input type="date" className="inp hc-inp" value={date} onChange={e => setDate(e.target.value)} style={{ width: 160 }} /></label>
        <div className="hc-field"><span>{L('성별')}</span><Segment<Sex> items={[['m', L('남')], ['f', L('여')]]} value={sex} onPick={setSex} style={{ width: 132 }} itemStyle={{ flex: 1, height: 36 }} /></div>
        <span className="hc-fine" style={{ marginTop: -4 }}>{L('혈색소·감마지티피·허리둘레는 남녀 기준이 달라요.')}</span>
      </div>
      <div className="mcard list">
        <div className="hc-erow">
          <span>{L('혈압')}<small>{L('수축기 / 이완기')}</small></span>
          <span className="hc-bp">{inp('sbp', 64)}<b>/</b>{inp('dbp', 64)}</span><em>mmHg</em>
        </div>
        {ITEMS.filter(it => it.k !== 'sbp' && it.k !== 'dbp' && it.k !== 'up').map(it => (
          <div key={it.k} className="hc-erow">
            <span>{L(it.n)}{unsure.includes(it.k) && <small className="hc-q">{L('맞는지 봐 주세요')}</small>}</span>
            {inp(it.k)}<em>{it.u}</em>
          </div>
        ))}
        <div className="hc-erow">
          <span>{L('요단백')}</span>
          <span className="hc-cats" style={{ flex: 'none' }}>
            {UP_TXT.map((t, i) => <button key={t} type="button" aria-pressed={txt.up === String(i)} className={txt.up === String(i) ? 'on hc-a' : ''} onClick={() => put('up', txt.up === String(i) ? '' : String(i))}>{L(t)}</button>)}
          </span>
        </div>
      </div>
      <button className="btn btn-primary cta" onClick={save}>{d.read ? L('모두 맞아요, 저장') : L('저장')}</button>
      {d.read && <button className="btn btn-secondary cta" onClick={retake}>{L('다시 찍기')}</button>}
      {!d.read && !d.id && <button className="btn btn-ghost" onClick={() => { set({ mode: 'hc', hcDraft: null }); go('scan'); }}>{L('사진으로 찍을래요')}</button>}
    </div>
  );
}

/** One test: what it measures, the official bands, and (for liver and kidney tests) the medicines note. */
export function HcItem() {
  const { s, me, tab, L } = useApp();
  const list = me.checks || [];
  const c = list.find(x => x.id === s.hcView) || list[0];
  const it = ITEM[s.hcItem];
  if (!c || !it || c.v[it.k] === undefined) return <div className="page"><Back /></div>;
  const v = c.v[it.k]!, lv = level(it, v, c.sex);
  const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const speak = () => {
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(`${it.full || it.n}. ${fmtV(it, v)}. ${LV_TXT[lv]}. ${it.what} ${it.high}`);
      u.lang = 'ko-KR'; u.rate = 0.95; speechSynthesis.speak(u);
    } catch { /* not available */ }
  };
  const meds = me.meds.length;
  return (
    <div className="page">
      <Back />
      <Heading eyebrow={L(it.g) + (it.full ? ' · ' + it.full : '')} title={L(it.n)} />
      <div className="mcard col" style={{ gap: 12 }}>
        <div className="hc-ih">
          {lv !== 'n' ? <LvChip lv={lv} official /> : <LvChip lv="n" />}
          <span className="hc-v tnum" style={{ fontSize: 30 }}>{fmtV(it, v)}<small>{it.u}</small></span>
        </div>
        <Bar it={it} v={v} sex={c.sex} />
        {canSpeak && s.lang === 'ko' && <button className="hc-speak" onClick={speak}>{L('읽어 주기')}</button>}
      </div>
      <div className="mcard col hc-text" style={{ gap: 6 }}>
        <span className="hc-h">{L('무엇을 재나요?')}</span>
        <p>{L(it.what)}</p>
        <span className="hc-h" style={{ marginTop: 8 }}>{L(HEAR[it.k] || '높게 나오면 흔히 듣는 말')}</span>
        <p>{L(it.high)}</p>
        <span className="hc-h" style={{ marginTop: 8 }}>{L('공식 판정 구간')}{['hb', 'ggt', 'waist'].includes(it.k) ? ` (${c.sex === 'm' ? L('남') : L('여')})` : ''}</span>
        <table className="hc-tbl">
          <tbody>
            {it.table(c.sex).map(([l, t]) => (
              <tr key={l} className={l === lv ? 'me' : ''}><td><LvChip lv={l} official />{l === lv && <span className="hc-me">{L('← 내 수치')}</span>}</td><td className="tnum">{t}</td></tr>
            ))}
          </tbody>
        </table>
        {it.note && <span className="hc-fine">{L(it.note)}</span>}
        {lv === 'n' && <span className="hc-fine">{L('공단 판정 기준표에는 이 수치에 해당하는 구간이 없어요. 결과표의 의사 소견을 함께 봐 주세요.')}</span>}
      </div>
      {it.med && (
        <button className="tap hc-med" onClick={() => tab('search')}>
          <b>{meds ? L('지금 먹는 약') + ' ' + meds + L('개') : L('먹는 약이 있다면')}</b>
          <span>{L('약 중에는 이 수치에 영향을 줄 수 있는 것도 있어요. 진료 때 「내 약」 목록을 보여 주세요.')}</span>
        </button>
      )}
      <span className="hc-fine">{L('설명 참고')}: {L('질병관리청 국가건강정보포털')} · {L('판정 구간')}: {SOURCE}. {L('정확한 해석은 의사와 상의하세요.')}</span>
    </div>
  );
}

/** One page to show at the clinic: every number with its band, and the medicines being taken. */
export function HcSum() {
  const { s, me, flash, L } = useApp();
  const list = me.checks || [];
  const c = list.find(x => x.id === s.hcView) || list[0];
  if (!c) return <div className="page"><Back /></div>;
  const r = rows(c).sort((a, b) => ORDER[a.lv] - ORDER[b.lv]);
  const meds = me.meds.map(m => m.name);
  const text = [
    `${who(me)} · ${c.sex === 'm' ? '남' : '여'} · ${KO_DATE(c.date)} 건강검진`,
    ...r.map(x => `${x.it.n}: ${fmtV(x.it, x.v)} ${x.it.u} (${LV_OFFICIAL[x.lv] || LV_TXT[x.lv]})`.replace(/\s+\(/, ' (')),
    meds.length ? '복용 중인 약: ' + meds.join(', ') : '',
  ].filter(Boolean).join('\n');
  const share = async () => {
    const nav = navigator as Navigator & { share?: (d: { text: string }) => Promise<void> };
    try { if (nav.share) { await nav.share({ text }); return; } } catch { return; }
    try { await navigator.clipboard.writeText(text); flash(L('글로 복사했어요')); } catch { flash(L('복사하지 못했어요')); }
  };
  return (
    <div className="page">
      <Back />
      <Heading eyebrow="FOR YOUR DOCTOR" title={L('진료 때 보여 주기')} />
      <div className="mcard col" style={{ gap: 8 }}>
        <b style={{ fontSize: 15 }}>{who(me)} · {c.sex === 'm' ? L('남') : L('여')} · {KO_DATE(c.date)} {L('검진')}</b>
        <table className="hc-tbl hc-paper">
          <tbody>
            {r.map(x => <tr key={x.it.k}><td>{L(x.it.n)}</td><td className="tnum" style={{ fontWeight: 700 }}>{fmtV(x.it, x.v)}</td><td><LvChip lv={x.lv} /></td></tr>)}
          </tbody>
        </table>
        <span className="muted" style={{ fontSize: 13.5 }}><b style={{ color: 'var(--color-text)' }}>{L('복용 중인 약')}:</b> {meds.length ? meds.join(', ') : L('없음')}</span>
      </div>
      <button className="btn btn-primary cta" onClick={share}>{L('글로 보내기')}</button>
      <span className="hc-fine">{L('판정 구간')}: {SOURCE}.</span>
    </div>
  );
}
