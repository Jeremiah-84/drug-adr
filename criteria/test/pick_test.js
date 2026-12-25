/* AI 삭감 판정에 쓸 기준 고르기 시험 (웹 화면). 먼저: python3 build_criteria.py   실행: node criteria/test/pick_test.js [화면 저장 폴더]
   docs/ 를 이 컴퓨터에서 띄우고 AI 서버는 가짜로 답하게 함. 환자 자료는 지어낸 것. */
const { chromium } = require('playwright'), fs = require('fs'), path = require('path'), http = require('http'), assert = require('assert');
const docs = path.join(__dirname, '..', '..', 'docs'), shots = process.argv[2], P = 'https://jeremiah-84.github.io/drug-adr/';
const TYPE = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json' };
(async () => {
  const srv = http.createServer((q, r) => {
    const f = path.join(docs, q.url === '/' ? 'lamplit-criteria.html' : q.url.split('?')[0]);
    if (!fs.existsSync(f)) { r.statusCode = 404; return r.end(); }
    r.setHeader('content-type', TYPE[path.extname(f)] || 'application/octet-stream');
    const b = fs.readFileSync(f); r.end(f.endsWith('.html') ? b.toString().split(P).join('/') : b);
  }).listen(0, '127.0.0.1');
  await new Promise(r => srv.on('listening', r));
  const b = await chromium.launch(); let n = 0;
  const ok = async (name, f) => { try { await f(); n++; console.log('✓', name); } catch (e) { console.error('✗', name, '\n ', e.message); process.exitCode = 1; } };
  for (const [w, h] of [[1280, 800], [420, 900]]) {
    console.log(`— 너비 ${w}`);
    const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: shots ? 2 : 1 }), errs = []; let judged = null;
    p.on('pageerror', e => errs.push(e.message));
    await p.route(u => u.hostname !== '127.0.0.1', r => {
      if (!r.request().url().endsWith('/judge')) return r.abort();
      const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
      if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H });
      judged = JSON.parse(r.request().postData()); return r.fulfill({ headers: H, json: { verdict: 'high', summary: 'x' } });
    });
    await p.goto(`http://127.0.0.1:${srv.address().port}/`); await p.locator('#msg', { hasText: '입력하세요' }).waitFor();
    const sel = p.locator('#aiSel'), on = p.locator('#aiSel li.on'), type = async t => { await p.fill('#pTest', t); await p.waitForTimeout(300); };
    await p.click('#ai > summary');
    await ok('열면 무엇을 할지 알려 줌', async () => assert(/위 칸에 검사나 약 이름/.test(await sel.innerText())));
    await type('뇌 MRI');
    await ok('AI 칸에 적으면 바로 아래에 3건이 자동으로 들어가고 다른 기준도 보임', async () => { assert.equal(await on.count(), 3); assert(/자동/.test(await on.first().innerText())); assert(await p.getByRole('button', { name: '판정에 쓰기' }).count() >= 5); });
    await ok('적는 칸과 첫 버튼이 한 화면에 보임', async () => { const a = await p.locator('#pTest').boundingBox(), c = await on.first().boundingBox(); assert(c.y + c.height - a.y < 300, JSON.stringify([a, c])); });
    if (shots) { await p.locator('#ai').evaluate(e => scrollTo(0, e.getBoundingClientRect().top + scrollY - 80)); await p.screenshot({ path: path.join(shots, `pick-${w}.png`) }); }
    await on.nth(1).getByRole('button').click();
    await ok('자동 가운데 하나를 빼면 둘만 남음', async () => { assert.equal(await on.count(), 2); assert(!/자동/.test(await on.first().innerText())); });
    await sel.locator('li:not(.on) button[data-k]').first().click(); await ok('「＋ 쓰기」로 더함', async () => assert.equal(await on.count(), 3));
    for (let i = 0; i < 2; i++) await sel.locator('li:not(.on) button[data-k]').first().click();
    await sel.locator('li:not(.on) button[data-k]').first().click();
    await ok('5개가 넘으면 칸 안에서 알려 줌', async () => { assert.equal(await on.count(), 5); assert(/5개까지/.test(await sel.innerText())); });
    await sel.locator('[data-more]').click(); await ok('더 보기', async () => assert(await sel.locator('li').count() > 11));
    await p.fill('#pSx', '지어낸 두통'); const want = await on.locator('button').evaluateAll(a => a.map(x => x.dataset.k)); await p.click('#aiGo'); await p.locator('.verdict').waitFor();
    await ok('화면에 보이는 기준 그대로 보냄', async () => { assert.deepEqual(judged.keys, want); assert.equal(judged.patient.test, '뇌 MRI'); });
    await p.click('#aiClear'); await ok('새 환자를 누르면 고른 기준도 비움', async () => assert.equal(await on.count(), 0));
    for (const [q, re] of [['로수바스타틴 20mg', /statin|고지혈|이상지질/i], ['신경전도검사', /신경전도/], ['경동맥초음파', /초음파/], ['뇌 MRI, 신경전도검사', /MRI[^]*신경전도/]]) { await type(q); await ok(`찾음: ${q}`, async () => { assert(await on.count() > 0); assert(re.test(await on.allInnerTexts().then(a => a.join('\n'))), await sel.innerText()); }); }
    await type('뇌 MRI 가나다라'); await ok('비슷한 것만 있으면 자동으로 쓰지 않음', async () => { assert.equal(await on.count(), 0); assert(/비슷한 기준/.test(await sel.innerText())); });
    await type('가나다라'); await ok('없으면 없다고 알려 줌', async () => assert(/찾은 기준이 없습니다/.test(await sel.innerText())));
    await p.click('#aiGo'); await ok('기준 없이 판정하면 어디에 적을지 알려 줌', async () => assert(/하려는 검사/.test(await p.locator('#aiOut').innerText())));
    await type(''); await p.fill('#q', '두통 MRI'); await p.waitForTimeout(400);
    await ok('맨 위에서 검색해도 AI 칸에 이어짐', async () => { assert.equal(await p.inputValue('#pTest'), '두통 MRI'); assert.equal(await on.count(), 1); });
    await p.fill('#q', '근전도'); await p.waitForTimeout(400); await ok('다시 검색하면 따라 바뀜', async () => assert.equal(await p.inputValue('#pTest'), '근전도'));
    const it = p.locator('.item').nth(1), pick = it.locator('summary .pick');
    await ok('검색 결과는 펼치지 않아도 버튼이 보임', async () => assert(await pick.isVisible()));
    await pick.click(); await ok('누르면 펼쳐지지 않고 그것만 고름', async () => { assert.equal(await it.getAttribute('open'), null); assert.equal(await on.count(), 1); assert.equal(await pick.getAttribute('aria-pressed'), 'true'); });
    if (shots) await it.screenshot({ path: path.join(shots, `result-${w}.png`) });
    await ok('비밀번호 칸이 없음 (있으면 크롬이 저장된 로그인을 채우거나 기타 칸에 권함), 키는 점으로 가림', async () => {
      assert.equal(await p.locator('input[type=password]').count(), 0);
      assert.equal(await p.locator('#aiKey').evaluate(e => { e.value = 'sk-ant-x'; const v = getComputedStyle(e).webkitTextSecurity; e.value = ''; return v; }), 'disc');
    });
    await ok('가로로 넘치지 않음', async () => assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)));
    for (const [v, want] of [['my-login-pw', ''], ['sk-ant-x', 'sk-ant-x']]) {
      await p.evaluate(v => { for (const k of Object.keys(localStorage)) if (k.includes('key')) localStorage.removeItem(k); localStorage.setItem(KEY_LS, v); }, v);
      await p.reload(); await p.locator('#msg', { hasText: '입력하세요' }).waitFor();
      await ok(`기억해 둔 키: ${want ? '진짜 키는 그대로' : '키가 아닌 값은 지움'}`, async () => { assert.equal(await p.inputValue('#aiKey'), want); assert.equal(await p.evaluate(() => localStorage.getItem(KEY_LS) || ''), want); });
    }
    await ok('화면 오류 없음', async () => assert.deepEqual(errs, []));
  }
  await b.close(); srv.close(); console.log(n, '개 통과');
})();
