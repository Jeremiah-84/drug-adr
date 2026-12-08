// Builds the web files that go inside the Android app (Capacitor):
//   native-www/m/          the app (vite build, same code as docs/m, with VITE_NATIVE=1)
//   native-www/vendor/     OCR + barcode engines (copied from docs/vendor, so scanning works offline)
//   native-www/index.html  opens m/
// Then `npx cap sync android` copies native-www into android-native/.
import { execSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';

rmSync('native-www', { recursive: true, force: true });
mkdirSync('native-www', { recursive: true });
execSync('npx vite build --outDir native-www/m --emptyOutDir', { stdio: 'inherit', env: { ...process.env, VITE_NATIVE: '1' } });
rmSync('native-www/m/sw.js', { force: true });
cpSync('../docs/vendor', 'native-www/vendor', { recursive: true });
writeFileSync('native-www/index.html', '<!doctype html><meta charset="utf-8"><script>location.replace("m/index.html")</script>');
console.log('native-www ready');
