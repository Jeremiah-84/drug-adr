// Render HTML slides to 1080x1350 JPEG. Usage: node render.js jobs.json
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const jobs = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1080, height: 1350 } });
  for (const j of jobs) {
    await p.goto('file://' + j.html, { waitUntil: 'networkidle' });
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(100);
    const over = await p.evaluate(() => {
      const w = document.querySelector('.wrap');
      const bad = [...document.querySelectorAll('.wrap *')].some(e => e.getBoundingClientRect().bottom > 1290);
      return w.scrollHeight > w.clientHeight + 2 || bad;
    });
    if (over) console.log('OVERFLOW', j.name);
    await p.screenshot({ path: j.out, type: 'jpeg', quality: 92 });
  }
  await b.close();
  console.log('rendered', jobs.length);
})();
