const form = document.getElementById('login-form');
const button = document.getElementById('login-button');
const errorBox = document.getElementById('login-error');

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  errorBox.textContent = '';
  button.disabled = true;
  button.textContent = 'Logging in…';

  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: document.getElementById('password').value })
    });
    if (res.ok) {
      window.location.href = '/dashboard/';
      return;
    }
    const data = await res.json().catch(() => ({}));
    errorBox.textContent = data.error || 'Login failed.';
  } catch (err) {
    errorBox.textContent = 'Could not reach the server.';
  }

  button.disabled = false;
  button.textContent = 'Log in';
});
