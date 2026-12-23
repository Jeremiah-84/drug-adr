/* 메디스캔 프로 확장의 급여체크 탭: 의료진 로그인(lamplit.kr 과 같은 계정, 운영자가 면허 확인 후 승인)을 해야 열림.
   로그인 확인이 끝난 뒤에만 criteria.js 등 나머지를 불러옴. 화면만 잠그는 것이며 기준 자료 자체는 공개 자료임.
   로그인 서버로 보내는 것은 이메일·비밀번호·로그인 토큰뿐. 환자 정보·화면 글자는 보내지 않음. */
'use strict';
(() => {
  const API = window.ADR_CONFIG.pro, KEY = 'lamplit.pro.token';
  const g = document.getElementById('gate'), show = id => { for (const e of g.querySelectorAll('[data-g]')) e.hidden = e.dataset.g !== id; };
  const el = id => document.getElementById(id);
  // 「로그인 유지」를 끄면 패널을 닫을 때 지워짐
  const tok = {
    get() { return sessionStorage.getItem(KEY) || localStorage.getItem(KEY); },
    set(t, keep) { tok.del(); (keep ? localStorage : sessionStorage).setItem(KEY, t); },
    del() { localStorage.removeItem(KEY); sessionStorage.removeItem(KEY); },
  };
  async function api(method, path, data) {
    const h = { 'Content-Type': 'application/json' }, t = tok.get(); if (t) h.Authorization = 'Bearer ' + t;
    let r; try { r = await fetch(API + path, { method, headers: h, body: data ? JSON.stringify(data) : undefined, signal: AbortSignal.timeout(15000) }); }
    catch (e) { throw Object.assign(new Error('로그인 서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.'), { status: 0 }); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || '잠시 문제가 생겼습니다. 조금 뒤 다시 해 주세요.'), { status: r.status });
    return j;
  }
  const load = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error(src)); document.body.appendChild(s); });
  let opened = false;
  async function check() {
    if (!tok.get()) { show('login'); return; }
    show('wait');
    try {
      const { user } = await api('GET', '/me');
      if (!user || user.status !== 'approved') { show('pending'); return; }
      el('gateWho').textContent = `${user.nick || user.name} 님`;
      if (!opened) { opened = true; for (const f of ['criteria.js', 'scan.js', 'rules.js', 'values.js', 'check.js']) await load(f); }
      document.body.classList.remove('locked');
    } catch (e) {
      if (e.status === 401) { tok.del(); show('login'); }
      else { el('gateErr').textContent = e.message; show('error'); }
    }
  }
  el('gateForm').addEventListener('submit', async ev => {
    ev.preventDefault(); const m = el('gateMsg'), b = el('gateGo'); m.textContent = '확인 중…'; b.disabled = true;
    try {
      const j = await api('POST', '/login', { email: el('gateMail').value, password: el('gatePw').value });
      tok.set(j.token, el('gateKeep').checked); el('gatePw').value = ''; m.textContent = ''; await check();
    } catch (e) { m.textContent = e.message; } finally { b.disabled = false; }
  });
  const logout = async () => { try { await api('POST', '/logout'); } catch (e) {} tok.del(); location.reload(); };   // 새로 읽어 적어 둔 환자 내용도 지움
  document.querySelectorAll('[data-logout]').forEach(b => b.addEventListener('click', logout));
  document.querySelectorAll('[data-retry]').forEach(b => b.addEventListener('click', check));
  check();
})();
