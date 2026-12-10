(() => {
  const adminNav = document.querySelector('.nav-admin');
  if (!adminNav) return;

  const hasFlag = document.cookie.split(';').some(c => c.trim() === 'dingo_admin=1');
  if (!hasFlag) return;

  fetch('/api/auth/me')
    .then(res => res.json())
    .then(({ admin }) => {
      if (admin) {
        adminNav.hidden = false;
        document.documentElement.classList.add('is-admin');
        document.dispatchEvent(new Event('admin-ready'));
      } else {
        document.cookie = 'dingo_admin=; Max-Age=0; path=/';
      }
    })
    .catch(() => {});

  const logout = adminNav.querySelector('.logout-link');
  if (logout) {
    logout.addEventListener('click', (e) => {
      e.preventDefault();
      fetch('/api/auth/logout', { method: 'POST' })
        .finally(() => { window.location.href = '/'; });
    });
  }
})();
