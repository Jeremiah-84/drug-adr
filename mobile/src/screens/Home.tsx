import type React from 'react';
import { bpSt, gluSt } from '../data';
import { slotViews, stampMonth, trBadge, adherence } from '../derive';
import { quizOf, storyOf, pageNo } from '../daily';
import { dayKey, useApp } from '../state';
import type { Screen } from '../config';
import { Badge } from '../ui';
import { BookOpen, ChevronRight, Clock, ScanLine, Stethoscope, MapPin, Pill } from '../icons';
import { AdSlot } from './Chrome';
import { XPUZZLES, layout, xwRestore } from '../xword';
import { mmss, ranks, type Board } from '../ranks';
import { LangButton } from './People';

const LOCALE = { ko: 'ko-KR', en: 'en-US', zh: 'zh-CN', ja: 'ja-JP' } as const;

const QUICK: { t: string; en: string; Icon: typeof ScanLine; go: Screen }[] = [
  { t: '처방약 스캔', en: 'SCAN', Icon: ScanLine, go: 'scan' },
  { t: '증상 체크', en: 'SYMPTOM', Icon: Stethoscope, go: 'symptom' },
  { t: '복약 일정', en: 'SCHEDULE', Icon: Clock, go: 'schedule' },
  { t: '병원·약국 찾기', en: 'NEARBY', Icon: MapPin, go: 'pharmacy' },
];

export function Home() {
  const { s, me, go, tab, flash, t, L, F, showFound, takeSlot } = useApp();
  const slots = slotViews(s, me).filter(x => x.meds.length);
  const next = slots.find(x => x.ss === 'open' || x.ss === 'early');
  const doneCount = slots.filter(x => x.taken).length;
  const allDone = slots.length > 0 && doneCount === slots.length;
  const nOpen = next?.ss === 'open';
  const bp = me.bp[0], glu = me.glu[0];
  const now = new Date();
  const h = now.getHours();
  const greet = L(h < 12 ? '좋은 아침이에요,' : h < 18 ? '좋은 오후예요,' : '편안한 저녁이에요,');
  const who = me.name ? L(me.name) + t.nim : L('오늘도 건강하세요');
  const dateStr = now.toLocaleDateString(LOCALE[s.lang], { month: 'long', day: 'numeric', weekday: 'long' });
  const initial = (me.name || L(me.rel)).slice(0, 1);
  const lastScan = me.scans[0];
  const story = storyOf(me, s.lang).item, quiz = quizOf(me, s.lang).item;
  const qDone = s.quiz?.d === dayKey() && (!s.quiz.q || s.quiz.q === quiz.q);
  const quizState = !qDone ? '아직 풀지 않음' : s.quiz!.pick === quiz.a ? '정답' : '풀이 완료';
  const stamps = stampMonth(me);
  const z = s.sdk;
  const left = z.cells.filter(v => !v).length;
  // crossword progress (saved by the crossword screen; read fresh each time Home renders)
  const xz = xwRestore(), xl = layout(XPUZZLES[xz.idx]);
  const xLeft = xl.entries.filter(x => x.cells.some(c => xz.cells[c] !== xl.sol[c])).length;
  // best on-device record, shown on each game card
  const best = (b: Board) => {
    const r = ranks(b)[0];
    if (!r) return null;
    return <div className="tnum" style={{ fontSize: 12, marginTop: 2, color: 'var(--color-accent-700)', fontWeight: 600 }}>{F('🏆 1위 {0} · {1}', mmss(r.t), r.h ? F('힌트 {0}번', r.h) : L('힌트 없이'))}</div>;
  };

  const takeNext = () => {
    if (!next) return;
    if (!nOpen) { flash(F('{0}부터 기록할 수 있습니다', next.from)); return; }
    takeSlot(next.k);
    flash(F('{0} {1} 복용을 기록했어요', next.time, L(next.label)));
  };

  const ring = (n: number, of: number, sz = 64, w = 8) => {
    const r = (sz - w) / 2, c = 2 * Math.PI * r;
    return (
      <svg width={sz} height={sz} aria-hidden="true">
        <circle cx={sz / 2} cy={sz / 2} r={r} fill="none" stroke="var(--ms-line2)" strokeOpacity={0.55} strokeWidth={w} />
        {n > 0 && <circle cx={sz / 2} cy={sz / 2} r={r} fill="none" stroke="var(--color-accent)" strokeWidth={w} strokeLinecap="round"
          strokeDasharray={`${(c * n) / of} ${c}`} transform={`rotate(-90 ${sz / 2} ${sz / 2})`} />}
      </svg>
    );
  };
  const check = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;
  const bang = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" aria-hidden="true"><path d="M12 6v8M12 18.5v.5" /></svg>;
  const lbl: React.CSSProperties = { fontSize: 13, fontWeight: 600, color: 'var(--ms-mute)' };
  const pillTag: React.CSSProperties = { fontSize: 12, fontWeight: 700, padding: '4px 10px', borderRadius: 99, background: 'var(--ms-soft)', color: 'var(--color-accent-700)', whiteSpace: 'nowrap' };

  return (
    <div style={{ padding: '14px 20px 30px', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 4 }}>
        <span style={{ fontSize: 20, fontWeight: 800, letterSpacing: '-.03em' }}>
          {s.lang === 'en' ? <>My Meds <span style={{ color: 'var(--color-accent)' }}>Note</span></> : s.lang === 'ko' ? <>내약<span style={{ color: 'var(--color-accent)' }}>노트</span></> : L('내약노트')}
        </span>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <LangButton />
          <button className="tap avatar" aria-label="My" onClick={() => tab('my')} style={{ width: 38, height: 38, fontSize: 15 }}>{initial}</button>
        </div>
      </div>

      <div className="head-block" style={{ gap: 4, marginBottom: 4 }}>
        <span style={{ fontSize: 14, color: 'var(--ms-mute)', fontWeight: 500 }}>{dateStr}{s.role === 'pro' ? ' · ' + L('의료진용') : ''}</span>
        <span style={{ fontSize: 25, fontWeight: 800, lineHeight: 1.32, letterSpacing: '-.03em' }}>{greet}<br />{who}</span>
      </div>

      {!me.meds.length ? (
        <div className="mcard" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <span style={lbl}>GET STARTED</span>
          <span style={{ fontSize: 20, fontWeight: 800, lineHeight: 1.4, letterSpacing: '-.02em' }}>{L('먹고 있는 약을 등록해 보세요')}</span>
          <span className="muted" style={{ fontSize: 14, lineHeight: 1.65 }}>{L('처방전·약봉투를 찍거나, 약 상자 바코드를 비추거나, 이름으로 찾을 수 있어요.')}</span>
          <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
            <button className="btn btn-primary cta" style={{ flex: 1 }} onClick={() => go('scan')}>{L('스캔하기')}</button>
            <button className="btn btn-secondary cta" style={{ flex: 1 }} onClick={() => tab('search')}>{L('이름으로 찾기')}</button>
          </div>
        </div>
      ) : next ? (
        <div className="mcard" style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ ...lbl, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>NEXT DOSE</span><span style={pillTag}>{L(next.label)}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', margin: '4px 0 10px' }}>
            <span className="tnum" style={{ fontSize: 46, fontWeight: 800, letterSpacing: '-.04em', lineHeight: 1.1 }}>{next.time}</span>
            <div style={{ position: 'relative', width: 64, height: 64 }} aria-label={`${doneCount} / ${slots.length}`}>
              {ring(doneCount, slots.length)}<span className="ring-num tnum">{doneCount}/{slots.length}</span>
            </div>
          </div>
          <div style={{ borderTop: '1px solid var(--color-divider)', padding: '6px 0 12px' }}>
            {next.meds.map(dr => (
              <div key={dr.key} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 16, fontWeight: 600, padding: '8px 0' }}>
                <span className="pill-swatch" style={{ background: dr.color }} />
                <span className="ellip" style={{ flex: 1, minWidth: 0 }}>{dr.name}</span>
              </div>
            ))}
          </div>
          <button className="btn btn-primary cta" aria-disabled={!nOpen} onClick={takeNext} style={{ height: 54, borderRadius: 16, fontSize: 16.5, gap: 8 }}>
            {nOpen ? <>{check}{L('복용 완료로 기록')}</> : F('{0}부터 기록할 수 있습니다', next.from)}
          </button>
          <span style={{ fontSize: 12.5, color: 'var(--ms-mute)', textAlign: 'center', marginTop: 9 }}>
            {nOpen ? F('{0}까지 기록할 수 있습니다', next.until) : F('설정 시간 {0} 전후 {1}시간 안에만 누를 수 있습니다', next.time, 2)}
          </span>
        </div>
      ) : (
        <div className="mcard" style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <div style={{ position: 'relative', width: 64, height: 64, flex: 'none' }}>
            {ring(doneCount, Math.max(slots.length, 1))}<span className="ring-num tnum">{doneCount}/{slots.length}</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
            <span style={{ fontSize: 17, fontWeight: 800, letterSpacing: '-.02em' }}>{L(allDone ? '오늘 복용을 모두 마쳤습니다' : '오늘 남은 복약이 없습니다')}</span>
            {allDone && <button className="tap" onClick={() => go('today')} style={{ fontSize: 13, color: 'var(--color-accent-700)', fontWeight: 600 }}>{F('오늘의 장서표가 찍혔습니다 · {0}월 {1}일째', stamps.month, stamps.count)}</button>}
          </div>
        </div>
      )}

      {slots.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0 2px' }}>
            <span style={{ fontSize: 17, fontWeight: 700, letterSpacing: '-.02em' }}>{t.today}</span>
            <button className="tap" onClick={() => go('doselog')} style={{ fontSize: 13, color: 'var(--ms-mute)', fontWeight: 500 }}>{L('기록 고치기')} ›</button>
          </div>
          <div className="mcard list">
            {slots.map(sl => {
              const st = sl.taken ? 'ok' : sl.ss === 'missed' ? 'miss' : sl === next && nOpen ? 'soon' : 'wait';
              return (
                <div key={sl.k} className="tl-row">
                  <span className="tnum" style={{ width: 48, fontWeight: 700, fontSize: 14.5 }}>{sl.time}</span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: 15, fontWeight: 600 }}>{L(sl.label)}</span>
                    <span className="ellip" style={{ display: 'block', fontSize: 12.5, color: st === 'miss' ? 'var(--ms-warn)' : 'var(--ms-mute)', marginTop: 2 }}>
                      {sl.meds.map(m => m.name).join(' · ')}{st === 'miss' ? ' · ' + L('기록 시간 지남') : ''}
                    </span>
                  </span>
                  <span className={'tl-st ' + st}>{st === 'ok' ? check : st === 'miss' ? bang : null}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <button className="tap mcard" onClick={() => go('today')} style={{ display: 'flex', gap: 14, alignItems: 'center', marginTop: 4, textAlign: 'left' }}>
        <span className="ico-tile" style={{ width: 52, height: 52, borderRadius: 16 }}><BookOpen size={24} stroke="currentColor" /></span>
        <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
          <span style={{ fontSize: 12.5, color: 'var(--ms-mute)' }}>{L('오늘의 페이지')} · No.{pageNo()}</span>
          <span className="ellip" style={{ fontSize: 15.5, fontWeight: 700 }}>{L(story.title)}</span>
          <span style={{ fontSize: 12.5, color: 'var(--ms-mute)' }}>{L('오늘의 문제')} · {L(quizState)}{me.meds.length > 0 ? ' · ' + F('장서표 · {0}일', stamps.count) : ''}</span>
        </span>
        <ChevronRight size={18} stroke="var(--ms-line2)" />
      </button>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 10, marginTop: 4 }}>
        {QUICK.map(({ t: label, en, Icon, go: to }) => (
          <button key={en} className="tap mcard" onClick={() => go(to)}
            style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12, textAlign: 'left' }}>
            <span className="ico-tile" style={{ width: 40, height: 40, borderRadius: 12 }}><Icon size={21} stroke="currentColor" /></span>
            <span style={{ fontSize: 15, fontWeight: 700 }}>{L(label)}</span>
          </button>
        ))}
        <button className="tap mcard" onClick={() => go('pill')} style={{ gridColumn: '1 / -1', padding: 16, display: 'flex', alignItems: 'center', gap: 14, textAlign: 'left' }}>
          <span className="ico-tile" style={{ width: 40, height: 40, borderRadius: 12 }}><Pill size={21} stroke="currentColor" /></span>
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: 'block', fontSize: 15, fontWeight: 700 }}>{L('알약 모양으로 찾기')}</span>
            <span style={{ display: 'block', fontSize: 12.5, color: 'var(--ms-mute)', marginTop: 2 }}>{L('새겨진 글자·모양·색으로 무슨 약인지 찾아요')}</span>
          </span>
          <ChevronRight size={18} stroke="var(--ms-line2)" />
        </button>
      </div>

      <button className="tap col" onClick={() => go('vitals')} style={{ gap: 8, marginTop: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0 2px', width: '100%' }}>
          <span style={{ fontSize: 17, fontWeight: 700, letterSpacing: '-.02em' }}>{L('혈압 · 당뇨 수첩')}</span>
          <span style={{ fontSize: 13, color: 'var(--ms-mute)' }}>{L('기록하기')} ›</span>
        </div>
        <div className="mcard" style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', width: '100%' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingRight: 14 }}>
            <span style={{ fontSize: 12.5, color: 'var(--ms-mute)', fontWeight: 600 }}>{t.bp}{bp ? ' · ' + bp.time : ''}</span>
            {bp ? <>
              <span className="tnum" style={{ fontSize: 28, fontWeight: 800, letterSpacing: '-.03em', lineHeight: 1.1 }}>{bp.s}<span style={{ color: 'var(--color-neutral-400)' }}>/</span>{bp.di}</span>
              <Badge b={trBadge(bpSt(bp.s, bp.di), L)} style={{ fontSize: 11, padding: '2px 9px' }} />
            </> : <span className="muted" style={{ fontSize: 13.5, padding: '8px 0' }}>{L('기록 없음')}</span>}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingLeft: 16, borderLeft: '1px solid var(--color-divider)' }}>
            <span style={{ fontSize: 12.5, color: 'var(--ms-mute)', fontWeight: 600 }}>{t.glu}{glu ? ' · ' + L(glu.when) : ''}</span>
            {glu ? <>
              <span className="tnum" style={{ fontSize: 28, fontWeight: 800, letterSpacing: '-.03em', lineHeight: 1.1 }}>{glu.v}<span className="muted" style={{ fontSize: 12.5, fontWeight: 500, letterSpacing: 0 }}> mg/dL</span></span>
              <Badge b={trBadge(gluSt(glu.v, glu.when), L)} style={{ fontSize: 11, padding: '2px 9px' }} />
            </> : <span className="muted" style={{ fontSize: 13.5, padding: '8px 0' }}>{L('기록 없음')}</span>}
          </div>
        </div>
      </button>

      {s.members.length > 1 && (
        <div className="col" style={{ gap: 8, marginTop: 8 }}>
          <button className="tap" onClick={() => go('family')} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0 2px' }}>
            <span style={{ fontSize: 17, fontWeight: 700, letterSpacing: '-.02em' }}>{L('가족 복약 확인')}</span>
            <span style={{ fontSize: 13, color: 'var(--ms-mute)' }}>{L('관리')} ›</span>
          </button>
          <div className="mcard list">
            {s.members.map(m => {
              const sv = slotViews(s, m).filter(x => x.meds.length);
              const miss = sv.find(x => x.ss === 'missed');
              const done = sv.filter(x => x.taken).length;
              const rate = adherence(m, 7).pct;
              return (
                <button key={m.id} className="tap tl-row" onClick={() => go('family')}>
                  <span className="avatar" style={{ width: 36, height: 36, fontSize: 14 }}>{(m.name || L(m.rel)).slice(0, 1)}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 15, fontWeight: 600 }}>{m.name || L(m.rel)} {m.name && <span className="muted" style={{ fontSize: 12.5, fontWeight: 400 }}>· {L(m.rel)}</span>}</div>
                    <div style={{ fontSize: 12.5, color: miss ? 'var(--ms-warn)' : 'var(--ms-mute)', marginTop: 2 }}>
                      {!sv.length ? L('등록한 약 없음') : miss ? F('오늘 {0} 복용 누락', L(miss.label)) : done === sv.length ? L('오늘 복용 완료') : F('오늘 {0}/{1} 복용', done, sv.length)}
                    </div>
                  </div>
                  <span className="tnum" style={{ fontSize: 18, fontWeight: 800 }}>{rate === null ? '—' : rate + '%'}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="col" style={{ gap: 8, marginTop: 8 }}>
        <span style={{ fontSize: 17, fontWeight: 700, letterSpacing: '-.02em', padding: '0 2px' }}>{L('두뇌 쉼터 · 매일 새 퍼즐')}</span>
        <div className="mcard list">
          <button className="tap tl-row" onClick={() => go('puzzle')} style={{ gap: 14 }}>
            <div aria-hidden="true" style={{ width: 46, height: 46, flex: 'none', display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gridTemplateRows: 'repeat(3,1fr)', borderRadius: 12, overflow: 'hidden', background: 'var(--ms-soft)', padding: 5, gap: 2 }}>
              {[5, '', 3, '', 1, '', 7, '', 9].map((v, i) => (
                <span key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 9, lineHeight: 1, fontWeight: 700, borderRadius: 3, background: 'var(--ms-card)', color: 'var(--color-accent-700)' }}>{v}</span>
              ))}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 15, fontWeight: 700 }}>{L('오늘의 스도쿠')}</div>
              <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>{z.end ? F('오늘 완성 · 힌트 {0}번', z.hints) : F('{0}칸 남았습니다', left)}</div>
              {best(z.n === 6 ? 'sdk6' : 'sdk9')}
            </div>
            <ChevronRight size={18} stroke="var(--ms-line2)" />
          </button>
          <button className="tap tl-row" onClick={() => go('xword')} style={{ gap: 14 }}>
            <div aria-hidden="true" style={{ width: 46, height: 46, flex: 'none', display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gridTemplateRows: 'repeat(3,1fr)', borderRadius: 12, overflow: 'hidden', background: 'var(--ms-soft)', padding: 5, gap: 2 }}>
              {['약', '', '', '국', '화', '', '', '분', ''].map((v, i) => (
                <span key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 8.5, lineHeight: 1, fontWeight: 700, borderRadius: 3, background: v ? 'var(--ms-card)' : 'transparent', color: 'var(--color-accent-700)' }}>{v}</span>
              ))}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 15, fontWeight: 700 }}>{L('오늘의 십자말 퀴즈')}</div>
              <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>{xz.end ? F('오늘 완성 · 힌트 {0}번', xz.hints) : F('낱말 {0}개 남았습니다', xLeft)}</div>
              {best('xw')}
            </div>
            <ChevronRight size={18} stroke="var(--ms-line2)" />
          </button>
        </div>
      </div>

      {lastScan && (
        <button className="tap mcard" onClick={() => showFound(lastScan)} style={{ display: 'flex', alignItems: 'center', gap: 14, textAlign: 'left', marginTop: 4 }}>
          <span className="ico-tile"><ScanLine size={22} stroke="currentColor" /></span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 12.5, color: 'var(--ms-mute)' }}>{L('최근 스캔')} · {new Date(lastScan.at).toLocaleDateString(LOCALE[s.lang], { month: 'short', day: 'numeric' })}</div>
            <div className="ellip" style={{ fontSize: 15, fontWeight: 700, marginTop: 2 }}>{lastScan.found.map(f => f.name).join(', ')}</div>
            <div className="muted" style={{ fontSize: 12.5 }}>{F('{0}개 약', lastScan.found.length)}</div>
          </div>
          <ChevronRight size={18} stroke="var(--ms-line2)" />
        </button>
      )}
      <AdSlot />
      <div className="fine" style={{ paddingTop: 10, padding: '10px 2px 0' }}>{t.disclaimer}</div>
    </div>
  );
}
