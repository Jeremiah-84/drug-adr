/* 급여체크 탭(로그인·화면 읽기) 시험. 모두 지어낸 환자 자료.
   먼저: python3 build_extension.py   실행: node criteria/test/scan_test.js [화면 저장 폴더]
   로그인 서버와 AI 서버는 가짜로 답하게 하므로 실제 서버로 아무것도 보내지 않음. */
const { chromium } = require('playwright'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), assert = require('assert');
const root = path.join(__dirname, '..', '..'), shots = process.argv[2];
const T0 = 'a'.repeat(64);
let n = 0; const ok = (name, f) => { try { f(); n++; console.log('✓', name); } catch (e) { console.error('✗', name, '\n ', e.message); process.exitCode = 1; } };
const cell = (t, x, y, w = 60) => ({ t, x, y, w, h: 16 });
(async () => {
  const ext = fs.mkdtempSync(path.join(os.tmpdir(), 'ext-')); fs.cpSync(path.join(root, 'dist', 'drug-adr-extension'), ext, { recursive: true });
  const mf = path.join(ext, 'manifest.json'), m = JSON.parse(fs.readFileSync(mf)); m.host_permissions = ['http://127.0.0.1/*']; fs.writeFileSync(mf, JSON.stringify(m));   // 허용 창은 자동 시험에서 누를 수 없어 미리 허용
  const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(fs.readFileSync(path.join(__dirname, 'emr.html'))); }).listen(0, '127.0.0.1');
  await new Promise(r => srv.on('listening', r));
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'pw-')), { channel: 'chromium', headless: true, locale: 'ko-KR', viewport: { width: 1200, height: 800 }, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
  let status = 'pending', sent = [], judged = null;
  await ctx.route(u => u.protocol.startsWith('http') && u.hostname !== '127.0.0.1', async r => {
    const q = r.request(), u = new URL(q.url()), H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H });
    sent.push([u.hostname + u.pathname, q.postData() || '']);
    const J = (s, b) => r.fulfill({ status: s, headers: H, contentType: 'application/json', body: JSON.stringify(b) });
    if (u.hostname.startsWith('lamplit-pro')) {
      if (u.pathname === '/login') return JSON.parse(q.postData()).password === 'right-pass' ? J(200, { token: T0 }) : J(401, { error: '이메일 또는 비밀번호가 맞지 않습니다.' });
      if (u.pathname === '/me') return q.headers().authorization === 'Bearer ' + T0 ? J(200, { user: { nick: '시험의사', status } }) : J(401, { error: 'x' });
      return J(200, { ok: true });
    }
    if (u.pathname === '/judge') { judged = JSON.parse(q.postData()); return J(200, { verdict: 'unclear', summary: '3주 된 새 두통이지만 신경학적 이상 여부가 적혀 있지 않습니다.', reasons: ['원문은 신경학적 이상이나 갑작스러운 심한 두통을 요구하는데, 입력에는 두통 기간만 있습니다.'], ways: ['환자에게 실제로 신경학적 검진 이상이 있고 그 내용이 차트에 적혀 있다면'], conditions: [{ text: '두통 양상의 변화', status: 'met', now: '3주 전 새로 시작' }, { text: '신경학적 검진 이상 (다음 중 하나)', status: 'unknown', now: '검진 결과를 확인하세요' }], basis: [], missing: ['중복이면 안 보임'], chart_note: '', cautions: [] }); }
    return r.abort();
  });
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker'), id = new URL(sw.url()).host;
  const emr = await ctx.newPage(); await emr.goto(`http://127.0.0.1:${srv.address().port}/`);
  const p = await ctx.newPage(); await p.setViewportSize({ width: 420, height: 900 }); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(`chrome-extension://${id}/panel.html`); await p.click('#introOk');
  const shot = async f => { if (shots) await p.screenshot({ path: path.join(shots, f) }); };
  await shot('1-tab.png');
  ok('약 부작용 탭은 로그인 없이 열리고 로그인 서버를 부르지 않음', () => assert(!sent.some(s => s[0].startsWith('lamplit-pro'))));
  ok('위쪽 급여 체크 버튼은 숨김', () => {}); assert(await p.locator('#critbtn').isHidden());
  await p.click('#tabCrit'); const f = p.frameLocator('#critframe');
  await f.locator('#gateForm').waitFor(); await shot('2-login.png');
  assert(await f.locator('#scanGo').isHidden());
  await f.locator('#gateMail').fill('a@b.kr'); await f.locator('#gatePw').fill('wrong'); await f.locator('#gateGo').click();
  await f.getByText('맞지 않습니다').waitFor(); ok('틀린 비밀번호는 못 들어감', () => {});
  await f.locator('#gatePw').fill('right-pass'); await f.locator('#gateGo').click();
  await f.getByText('승인을 기다리고 있습니다').waitFor(); assert(await f.locator('#q').isHidden()); ok('승인 전 계정은 못 들어감', () => {});
  status = 'approved'; await f.locator('[data-g=pending] [data-retry]').click();
  await f.locator('#q').waitFor(); await f.locator('#msg', { hasText: '입력하세요' }).waitFor(); ok('승인된 계정은 들어감', () => {});
  await f.locator('#q').fill('두통 MRI'); await f.locator('#ai > summary').click();
  const fr = p.frames().find(x => x.url().endsWith('crit.html'));
  const scan = async () => { await emr.bringToFront(); await fr.evaluate(() => document.getElementById('scanGo').click()); await fr.waitForFunction(() => !document.getElementById('scanGo').disabled && !/읽는 중/.test(document.getElementById('scanMsg').textContent)); };
  sent = []; await scan();
  const v = () => fr.evaluate(() => Object.fromEntries(['pAge', 'pSex', 'pDx', 'pExtra', 'pNote'].map(i => [i, document.getElementById(i).value]).concat([['msg', document.getElementById('scanMsg').textContent]])));
  let r = await v(); console.log(r);
  ok('나이대·성별', () => { assert.equal(r.pAge, '65세 이상'); assert.equal(r.pSex, '남'); });
  ok('상병 3개, 의증 표시', () => assert.equal(r.pDx, 'G439 상세불명의 편두통; I10 본태성(원발성) 고혈압; I63.9 상세불명의 뇌경색증 (의증)'));
  ok('과거력은 적힌 그대로(DM(-)), 가족력은 빠짐', () => { assert(r.pExtra.includes('과거력: HTN (10년), DM(-)')); assert(!/뇌졸중/.test(JSON.stringify(r))); });
  ok('약', () => { assert(/노바스크\(amlodipine\)/.test(r.pExtra)); assert(/atorvastatin/.test(r.pExtra)); });
  ok('이름·번호·숨은 글자·팝업에 가린 글자는 안 들어감', () => assert(!/홍길동|12345678|590312|1234|천식|우울|역류/.test(JSON.stringify(r))));
  ok('읽기만으로는 아무 데도 보내지 않음', () => assert.deepEqual(sent.filter(s => !/drug-adr/.test(s[0])), []));
  await p.bringToFront(); await fr.evaluate(() => document.getElementById('scanBox').scrollIntoView()); await shot('3-scan.png');
  await f.locator('#scanOut .chip', { hasText: '뇌경색증' }).click(); r = await v();
  ok('눌러서 빼기', () => assert(!/뇌경색/.test(r.pDx) && /편두통/.test(r.pDx)));
  await fr.evaluate(() => { document.getElementById('pDx').value += '; 직접 적음'; }); await scan(); r = await v();
  ok('다시 읽어도 겹치지 않고 직접 적은 글은 남음', () => { assert.equal(r.pDx.split('편두통').length, 2); assert(r.pDx.includes('직접 적음')); });
  await p.bringToFront(); await f.locator('#aiGo').click(); await f.locator('.verdict').waitFor();
  await fr.evaluate(() => document.querySelector('.verdict').scrollIntoView()); await shot('4-verdict.png');
  const vt = await f.locator('.verdict').innerText();
  ok('애매하면 이유·가능한 경우·조건 표가 보이고 확인할 것이 먼저', () => { for (const s of ['왜 애매한가요', '이런 경우라면 급여가 가능해요', '조건 하나씩 보기']) assert(vt.includes(s), s); assert(vt.indexOf('확인 필요') < vt.indexOf('✓ 맞음')); assert(!vt.includes('중복이면')); });
  await fr.evaluate(() => renderVerdict({ verdict: 'high', summary: 'x', missing: ['예전 서버 답'] }, ['k'])); const old = await f.locator('.verdict').innerText();
  ok('예전 서버 답도 그대로 보임', () => assert(old.includes('예전 서버 답') && !old.includes('왜 ')));
  ok('판정에는 칸 내용만 감', () => { assert.equal(judged.patient.age, '65세 이상'); assert(!/홍길동|590312|독감/.test(JSON.stringify(judged))); });
  const ex = (items) => fr.evaluate(i => extractPatient([i], { dn: DN, mask: maskPII, now: new Date(2026, 11, 22) }), items);
  let e = await ex([cell('이름', 0, 0), cell('성별', 80, 0), cell('나이', 160, 0), cell('김영희', 0, 20), cell('F', 80, 20), cell('45', 160, 20), cell('이철수', 0, 40), cell('M', 80, 40), cell('70', 160, 40)]);
  ok('여러 환자 목록이면 고르게 함', () => { assert.equal(e.ages.length, 2); assert.equal(e.sexes.length, 2); });
  for (const [t, a, s] of [['F/45', '40~64세', '여'], ['(M, 7Y)', '소아·청소년(6~18세)', '남'], ['67세 / 여', '65세 이상', '여'], ['나이: 만 38세  성별: 남', '19~39세', '남'], ['나이 8개월', '소아(만 6세 미만)', null], ['200115-4******', '소아·청소년(6~18세)', '여'], ['생년월일 1961-12-23', '40~64세', null], ['50세 때 수술, 65세 이상', null, null], ['BP 120/80 F/U 3개월', null, null], ['2026/12/22 M', null, null]]) {
    e = await ex([cell(t, 0, 0, 200)]); ok('나이·성별: ' + t, () => { assert.deepEqual(e.ages.map(x => x.v), a ? [a] : []); assert.deepEqual(e.sexes.map(x => x.v), s ? [s] : []); });
  }
  for (const [c, want] of [[['R51', '두통'], ['R51 두통']], [['편두통 (G43.9)'], ['G43.9 편두통']], [['R51', '홍길동'], []], [['E6541', '뇌파검사'], []], [['진단: 파킨슨병 의증'], ['파킨슨병 의증']], [['M5456', '요통, 요추부'], ['M5456 요통, 요추부']], [['A305 호실'], []], [['가족력: 당뇨'], []]]) {
    e = await ex(c.map((t, i) => cell(t, i * 100, 0))); ok('상병: ' + c.join(' | '), () => assert.deepEqual(e.dx, want));
  }
  /* 급여 조건 체크: 고른 검사에 필요한 값만 읽기 */
  const base = emr.url(), ck = async (q, id) => {
    await emr.goto(base + q); await emr.bringToFront();
    await fr.evaluate(id => { document.getElementById('ck').open = true; document.querySelector(`#ckGroups [data-t=${id}]`).click(); document.getElementById('ckGo').click(); }, id);
    await fr.waitForFunction(() => !document.getElementById('ckGo').disabled && /찾음|못했/.test(document.getElementById('ckMsg').textContent));
    return fr.evaluate(() => ({ age: document.getElementById('ckAge').value, sex: (document.querySelector('#ckSex [aria-pressed=true]') || {}).textContent, dx: document.getElementById('ckDx').value, msg: document.getElementById('ckMsg').textContent, on: [...document.querySelectorAll('#ckQs [aria-pressed=true]')].map(b => b.dataset.k + '=' + b.dataset.v).concat([...document.querySelectorAll('#ckQs input')].map(i => i.dataset.n + '=' + i.value)), v: document.querySelector('#ckOut .v b').textContent, out: document.getElementById('ckOut').innerText }));
  };
  sent = [];
  let c = await ck('?lab', 'dem'); console.log(c.msg, c.on);
  ok('조건 체크: 정확한 나이·성별·상병', () => { assert.equal(c.age, '67'); assert.equal(c.sex, '남'); assert(/G439/.test(c.dx) && !/홍길동/.test(c.dx)); });
  ok('조건 체크: 치매약은 가장 최근 MMSE·CDR 과 약', () => { for (const x of ['drug=don', 'mm=18', 'cdr=1']) assert(c.on.includes(x), x + ' ' + c.on); });
  await fr.evaluate(() => { document.getElementById('ck-dz-ad').click(); document.getElementById('ck-ph-cont').click(); });
  c = await fr.evaluate(() => ({ ev: document.getElementById('ck-ev-12').getAttribute('aria-pressed'), v: document.querySelector('#ckOut .v b').textContent, src: document.querySelectorAll('#ckOut details').length, tag: document.querySelectorAll('#ckQs .au.sc').length }));
  ok('조건 체크: 답에 따라 나온 질문도 읽은 값으로 채우고 표시함', () => { assert.equal(c.ev, 'true'); assert(c.tag >= 4); assert(c.src > 0); });
  await p.bringToFront(); await fr.evaluate(() => document.getElementById('ckWork').scrollIntoView()); await shot('5-check.png');
  await fr.evaluate(() => { const i = document.getElementById('ckn-mm'); i.value = '25'; i.dispatchEvent(new Event('input', { bubbles: true })); });
  c = await ck('?lab', 'dem'); ok('조건 체크: 직접 고친 값은 다시 읽어도 남음', () => assert(c.on.includes('mm=25')));
  c = await ck('?lab', 'vitd'); ok('조건 체크: 관계없는 값은 안 읽음', () => assert(!/MMSE|아리셉트/.test(c.msg)));
  c = await ck('?other', 'binj'); console.log(c.msg, c.on);
  ok('조건 체크: 다른 환자면 전에 넣은 답을 버림', () => { assert.equal(c.age, '72'); assert.equal(c.sex, '여'); assert(/M81/.test(c.dx) && !/G439/.test(c.dx)); assert(/환자가 바뀐/.test(c.msg)); });
  ok('조건 체크: 주사제는 T-score 와 약', () => { for (const x of ['drug=dmab', 'why=t25']) assert(c.on.includes(x), x); });
  c = await ck('?other', 'dem'); ok('조건 체크: 앞 환자의 MMSE 가 남지 않음', () => assert(c.on.includes('mm=') && c.on.includes('mm=') && !c.on.includes('mm=25')));
  ok('조건 체크는 아무 데도 보내지 않음', () => assert.deepEqual(sent, []));
  await fr.evaluate(() => { const q = document.getElementById('q'); q.value = '두통 MRI'; q.dispatchEvent(new Event('input')); });
  ok('검색어로 조건 체크 바로 가기', () => {}); assert.equal(await f.locator('#ckHit button').first().innerText(), '뇌 MRI · MRA');
  await p.bringToFront();
  await p.click('#tabAdr'); await p.click('#clearAll'); r = await v();
  ok('약 탭의 새 환자가 급여체크 칸도 지움', () => assert.deepEqual([r.pAge, r.pSex, r.pDx, r.pExtra], ['', '', '', '']));
  assert.deepEqual(await fr.evaluate(() => [document.getElementById('ckAge').value, document.getElementById('ckDx').value, document.querySelectorAll('#ckQs .au.sc').length]), ['', '', 0]); ok('새 환자가 조건 체크도 지움', () => {});
  await p.click('#tabCrit'); await f.locator('.whobar [data-logout]').click(); await f.locator('#gateForm').waitFor(); ok('로그아웃하면 다시 잠김', () => {});
  await f.locator('#gateMail').fill('a@b.kr'); await f.locator('#gatePw').fill('right-pass'); await f.locator('#gateKeep').check(); await f.locator('#gateGo').click(); await f.locator('#q').waitFor();
  await p.close(); const p2 = await ctx.newPage(); await p2.goto(`chrome-extension://${id}/panel.html`); await p2.click('#tabCrit'); await p2.frameLocator('#critframe').locator('#q').waitFor(); ok('로그인 유지를 켜면 패널을 다시 열어도 유지', () => {});
  ok('화면 오류 없음', () => assert.deepEqual(errs, []));
  console.log(n + '개 통과'); await ctx.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
