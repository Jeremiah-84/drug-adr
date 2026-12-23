import { useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { config, type Screen } from './config';
import { QUOTES } from './data';
import { Splash } from './Splash';
import { AppProvider, useApp } from './state';
import { BottomNav, ScanOverlay } from './screens/Chrome';
import { Detail, Results, Symptom } from './screens/Drugs';
import { Home } from './screens/Home';
import { Family, My, Pharmacy } from './screens/People';
import { Pill, Search } from './screens/Find';
import { DoseLog, History, Report } from './screens/Records';
import { Schedule, TimeSheet } from './screens/Schedule';
import { Vitals, VitalsSheet } from './screens/Vitals';
import { DiarySheet } from './screens/Diary';
import { Onboarding } from './screens/Onboarding';
import { Today } from './screens/Today';
import { Puzzle } from './screens/Puzzle';
import { Crossword } from './screens/Crossword';
import { Checkup, HcEdit, HcItem, HcSum } from './screens/Checkup';
import { Headache, HeadacheDay, HeadachePick, HeadacheSum } from './screens/Headache';
import { fmtMin } from './derive';
import { Diag } from './Diag';
import { loadDaily } from './daily';

const SCREENS: Partial<Record<Screen, () => ReactNode>> = {
  onboarding: Onboarding, today: Today, puzzle: Puzzle, xword: Crossword,
  home: Home, results: Results, detail: Detail, symptom: Symptom, schedule: Schedule, vitals: Vitals,
  history: History, report: Report, doselog: DoseLog, search: Search, pill: Pill, my: My, family: Family, pharmacy: Pharmacy,
  checkup: Checkup, hcedit: HcEdit, hcitem: HcItem, hcsum: HcSum,
  headache: Headache, headday: HeadacheDay, headsum: HeadacheSum,
};

/** Body face per language (the modern design is sans-serif; the variable keeps its old name). */
const SANS = "'Pretendard','Noto Sans KR',system-ui,sans-serif";
const SERIF = { ko: SANS, en: "'Pretendard',system-ui,'Noto Sans KR',sans-serif", ja: "'Noto Sans JP'," + SANS, zh: "'Noto Sans SC'," + SANS } as const;
const SPLASH_FONT = { ko: 'Noto Serif KR', en: 'Lora', ja: 'Noto Serif JP', zh: 'Noto Serif SC' } as const;

/** Quote of the day: one per local calendar day, cycling through the ten philosophers. */
const quoteOfDay = () => {
  if (config.quoteIndex >= 0) return QUOTES[config.quoteIndex % QUOTES.length];
  const day = Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000);
  return QUOTES[day % QUOTES.length];
};

function Shell() {
  const { s, screen, set, L } = useApp();
  const scrollRef = useRef<HTMLDivElement>(null);
  const scanLike = screen === 'scan' || screen === 'scanning';
  const isOnb = screen === 'onboarding';

  useLayoutEffect(() => {
    document.documentElement.style.setProperty('--ms-sans', SERIF[s.lang]);
  }, [s.lang]);

  // Newer daily stories and quizzes (docs/data/daily.json); redraw if they changed.
  useEffect(() => { loadDaily().then(changed => { if (changed) set({}); }); }, [set]);

  // The app keeps its own scroll positions; the browser must not restore any on back/forward.
  useEffect(() => { try { history.scrollRestoration = 'manual'; } catch { /* ignore */ } }, []);
  // Android back button / browser back walks the in-app stack instead of leaving the app.
  const depth = s.stack.length;
  const depthRef = useRef(depth);
  useEffect(() => {
    if (depth > depthRef.current) history.pushState({ d: depth }, '');
    depthRef.current = depth;
  }, [depth]);
  useEffect(() => {
    const onPop = () => set(st => {
      if (st.timeEdit) return { timeEdit: null };
      if (st.hdPick) return { hdPick: false };
      if (st.sheet) return { sheet: false };
      return { stack: st.stack.length > 1 ? st.stack.slice(0, -1).filter(k => k !== 'scanning') : [st.stack[0] === 'onboarding' ? 'onboarding' : 'home'] };
    });
    addEventListener('popstate', onPop);
    return () => removeEventListener('popstate', onPop);
  }, [set]);

  const q = useMemo(quoteOfDay, []);
  const quote = useMemo(() => ({ t: L(q.t), a: L(q.a), en: q.en }), [q, L]);
  const dateStr = useMemo(() => { const d = new Date(); return `${d.getMonth() + 1}.${d.getDate()}`; }, []);

  const View = SCREENS[screen];
  // Direction of the page change, for the page-turn animation in app.css.
  const prev = useRef({ screen, depth: s.stack.length, n: 0, dir: '' });
  if (prev.current.screen !== screen || prev.current.depth !== s.stack.length) {
    // Prefixed names: a bare 'back' class also matched the back button's style (.back in app.css),
    // which turned the page into a centred flex box and cut off the top of a tall page.
    const d = s.stack.length > prev.current.depth ? 'v-fwd' : s.stack.length < prev.current.depth ? 'v-back' : 'v-fade';
    prev.current = { screen, depth: s.stack.length, n: prev.current.n + 1, dir: d };
  }
  // Back to the top before the new page is painted (a layout effect, not a normal one), so the
  // page-turn animation never starts on a scrolled position that is then reset underneath it.
  // Also put every box around it, and the page itself, back to the top in case the browser
  // scrolled one of them (that cut off the top of every screen on the user's phone).
  useLayoutEffect(() => {
    for (let el = scrollRef.current as HTMLElement | null; el; el = el.parentElement) if (el.scrollTop) el.scrollTop = 0;
    if (scrollX || scrollY) scrollTo(0, 0);
  }, [screen, prev.current.n]);
  const showNav = !scanLike && !isOnb && screen !== 'pharmacy';

  return (
    <div className="ms-stage">
      <div className="ms-device">
        <div className="ms-phone">
          <div className="ms-statusbar" style={{ color: scanLike ? '#f8f4f4' : 'var(--color-text)' }} aria-hidden="true">
            <span className="tnum">{fmtMin(s.now)}</span><span className="notch" /><span>87%</span>
          </div>

          <main ref={scrollRef} className="ms-scroll" style={{ bottom: showNav ? 'var(--ms-nav-h)' : 0 }}>
            {View && <div key={prev.current.n} className={'ms-view ' + prev.current.dir}><View /></div>}
          </main>

          {scanLike && <ScanOverlay />}
          {showNav && <BottomNav />}
          <TimeSheet />
          <VitalsSheet />
          <DiarySheet />
          <HeadachePick />
          {s.splash && (
            <Splash key={`${s.splashKey}-${s.lang}`} quote={quote} dateStr={dateStr} font={SPLASH_FONT[s.lang]} cjk={s.lang === 'zh' || s.lang === 'ja'}
              skip={L('화면을 누르면 건너뜁니다')} sub={s.lang === 'en' ? '' : L('내약노트')} onDone={() => set({ splash: false })} />
          )}
          {s.toast && (
            <div className={'toast' + (s.undo ? ' has-undo' : '')} role="status">
              <span>{s.toast}</span>
              {s.undo && <button className="hd-undo" onClick={() => { const f = s.undo!; set({ toast: '', undo: null }); f(); }}>{L('되돌리기')}</button>}
            </div>
          )}
          <Diag />
          <div className="ms-homebar" style={{ background: scanLike ? 'rgba(255,255,255,.5)' : 'var(--color-neutral-800)' }} />
        </div>
      </div>
    </div>
  );
}

export default function App() {
  return <AppProvider><Shell /></AppProvider>;
}
