// # Logout otomatis
(() => {
  const IDLE_MS = __IDLE_MS__;
  const PING_MS = 60 * 1000;
  const KEY = 'cms_last_active';
  let lastPing = Date.now();
  let leaving = false;

  // # Antar-tab
  const markActive = () => localStorage.setItem(KEY, Date.now());
  const isIdle = () => Date.now() - Number(localStorage.getItem(KEY)) >= IDLE_MS;

  async function logout() {
    if (leaving) return;
    leaving = true;
    await fetch('/api/logout', { method: 'POST' }).catch(() => {});
    location.replace('/login');
  }

  function check() {
    if (isIdle()) logout();
  }

  async function onActivity() {
    // # Cek batas diam
    if (leaving || isIdle()) return check();
    markActive();
    if (Date.now() - lastPing < PING_MS) return;
    lastPing = Date.now();
    const res = await fetch('/api/touch', { method: 'POST' }).catch(() => null);
    if (res && res.status === 401) location.replace('/login');
  }

  markActive();
  for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart']) {
    addEventListener(type, onActivity, { capture: true, passive: true });
  }
  addEventListener('focus', check);
  document.addEventListener('visibilitychange', check);
  setInterval(check, 30 * 1000);
})();
