import type { CapacitorConfig } from '@capacitor/cli';

// Android app (Capacitor) for 내약노트. The same React screens as the web app at /drug-adr/m/,
// bundled into the app with the OCR/barcode engines, so the app opens without internet.
// Drug data, daily stories and the ad page still come from GitHub Pages (see src/native.ts).
// Build: npm run build:native  →  npx cap sync android  →  Gradle (GitHub Actions, android-native.yml).
const config: CapacitorConfig = {
  appId: 'kr.naeyaknote.app',
  appName: '내약노트',
  webDir: 'native-www',
  android: { path: '../android-native' },
  plugins: {
    SystemBars: { insetsHandling: 'native', initialViewportFitValueHint: 'cover' },
    LocalNotifications: { smallIcon: 'ic_stat_notify', iconColor: '#B47A2E' },
  },
};

export default config;
