// Differences between the web app (/drug-adr/m/ on GitHub Pages) and the Android app (Capacitor).
// The Android app carries its own copy of the screens and the OCR/barcode engines, but drug data,
// the daily page, the ad page and the info pages still come from the website.
import { Capacitor, SystemBars, SystemBarsStyle, registerPlugin } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { SlotKey } from './data';

export const IS_NATIVE = Capacitor.isNativePlatform();
/** Root of the website: relative on the web, absolute inside the app. */
export const SITE = IS_NATIVE ? 'https://jeremiah-84.github.io/drug-adr/' : '../';

/* ── Text reader for the camera ──────────────────────────────────────────────────────────────
   In the app, photos are read by Android's own on-device text reader (ML Kit, Korean model inside
   the app): a second or so, and much better with Korean than the web reader. Nothing is uploaded.
   On the web, or in an older app without it, the web reader (Tesseract) is used instead. */
export type TextLine = { t: string; x?: number; y?: number; w?: number; h?: number };
const TextReader = registerPlugin<{ read(o: { image: string }): Promise<{ text: string; lines: TextLine[] }> }>('TextReader');
let readerMissing = false;
export const hasNativeReader = () => IS_NATIVE && !readerMissing;
/** Read a picture with the phone's text reader. Null when there is none (web, older app) or it failed. */
export async function nativeReadText(c: HTMLCanvasElement): Promise<{ text: string; lines: TextLine[] } | null> {
  if (!hasNativeReader()) return null;
  try {
    const r = await Promise.race([
      TextReader.read({ image: c.toDataURL('image/jpeg', 0.92) }),
      new Promise<never>((_, no) => setTimeout(() => no(new Error('timeout')), 30000)),
    ]);
    return { text: r.text || '', lines: Array.isArray(r.lines) ? r.lines : [] };
  } catch (e) {
    if (/not implemented|unimplemented/i.test(String((e as { code?: string; message?: string })?.code || (e as Error)?.message || ''))) readerMissing = true;
    return null;
  }
}

/** Status bar icons dark on the light theme, light on the dark theme. */
export function nativeBars(dark: boolean) {
  if (!IS_NATIVE) return;
  SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => {});
}

/* ── Dose reminders through Android's own alarm service ───────────────────────────────────────
   Web reminders only ring while the app is open. In the app, every planned dose of the next
   DAYS days is handed to Android, so it rings even when the app is closed (and after a reboot).
   The list is rebuilt whenever times, medicines, reminders or the taken log change, which also
   drops today's reminder for a dose that was already recorded. */
const DAYS = 14;
const SLOTS: SlotKey[] = ['m', 'l', 'e', 'n'];
const CHANNEL = 'dose';

export type DosePlan = {
  times: Record<SlotKey, string>;
  remind: Record<SlotKey, boolean>;
  /** Medicine names per slot for a day (YYYY-MM-DD); empty = nothing to take. */
  medsFor: (day: string, k: SlotKey) => string[];
  taken: (day: string, k: SlotKey) => boolean;
  title: (time: string) => string;
};

let channelReady: Promise<void> | null = null;
const ensureChannel = () => (channelReady ??= LocalNotifications.createChannel({
  id: CHANNEL, name: '복약 알림', description: '복용 시간 알림', importance: 5, visibility: 1, vibration: true,
}).catch(() => {}));

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export async function nativeAllowed(): Promise<boolean> {
  try { return (await LocalNotifications.checkPermissions()).display === 'granted'; } catch { return false; }
}

/** Ask Android for permission to show notifications (Android 13+). Resolves true when allowed. */
export async function nativeAskNotify(): Promise<boolean> {
  if (!IS_NATIVE) return false;
  try {
    let p = await LocalNotifications.checkPermissions();
    if (p.display !== 'granted') {
      p = await LocalNotifications.requestPermissions();
      if (p.display === 'granted' && lastPlan) { lastKey = ''; void nativeSchedule(lastPlan); }
    }
    return p.display === 'granted';
  } catch { return false; }
}

let lastKey = '';
let lastPlan: DosePlan | null = null;
export async function nativeSchedule(plan: DosePlan) {
  if (!IS_NATIVE) return;
  lastPlan = plan;
  const list: { id: number; title: string; body: string; at: Date }[] = [];
  const now = Date.now();
  for (let i = 0; i < DAYS; i++) {
    const d = new Date(); d.setDate(d.getDate() + i); d.setSeconds(0, 0);
    const day = ymd(d);
    SLOTS.forEach((k, j) => {
      if (!plan.remind[k]) return;
      const meds = plan.medsFor(day, k);
      if (!meds.length || plan.taken(day, k)) return;
      const [h, m] = plan.times[k].split(':').map(Number);
      const at = new Date(d); at.setHours(h, m, 0, 0);
      if (at.getTime() <= now) return;
      list.push({ id: 1000 + i * 10 + j, title: plan.title(plan.times[k]), body: meds.join(', '), at });
    });
  }
  const key = JSON.stringify(list.map(x => [x.id, x.at.getTime(), x.body]));
  if (key === lastKey) return;
  try {
    const pending = await LocalNotifications.getPending();
    const old = pending.notifications.filter(n => n.id >= 1000 && n.id < 2000).map(n => ({ id: n.id }));
    if (old.length) await LocalNotifications.cancel({ notifications: old });
    if (list.length) {
      if ((await LocalNotifications.checkPermissions()).display !== 'granted') return;
      await ensureChannel();
      await LocalNotifications.schedule({
        notifications: list.map(x => ({ id: x.id, title: x.title, body: x.body, channelId: CHANNEL, schedule: { at: x.at, allowWhileIdle: true } })),
      });
    }
    lastKey = key;
  } catch { /* keep the web reminders as the fallback */ }
}

/** A test notification, a second from now. */
export async function nativeTest(title: string, body: string): Promise<boolean> {
  if (!(await nativeAskNotify())) return false;
  try {
    await ensureChannel();
    await LocalNotifications.schedule({ notifications: [{ id: 1, title, body, channelId: CHANNEL, schedule: { at: new Date(Date.now() + 1500), allowWhileIdle: true } }] });
    return true;
  } catch { return false; }
}
