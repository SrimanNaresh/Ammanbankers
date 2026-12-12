import { useState } from 'react';
import { useAuth } from '../auth.jsx';
import { useBrand } from '../brand.js';
import { LangToggle, useT } from '../i18n.jsx';

export default function Login() {
  const { login } = useAuth();
  const brand = useBrand();
  const t = useT();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try { await login(username, password); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  return (
    <div className="login-page">
      <LangToggle className="on-dark" />
      <div className="login-brand">
        <img src={brand.logo} alt="" width="72" height="72" className="login-logo" />
        <h1>{brand.name}</h1>
        <p>{brand.tagline}</p>
      </div>
      <form className="login-card" onSubmit={submit} noValidate>
        <h2>{t('Sign in')}</h2>
        <p className="muted">{t('Enter your credentials to continue')}</p>
        <label>
          {t('Username')}
          <input autoFocus autoComplete="username" value={username}
                 onChange={(e) => setUsername(e.target.value)} required />
        </label>
        <label>
          {t('Password')}
          <div className="pw">
            <input type={show ? 'text' : 'password'} autoComplete="current-password" value={password}
                   onChange={(e) => setPassword(e.target.value)} required />
            <button type="button" className="link" onClick={() => setShow(!show)}>{show ? t('Hide') : t('Show')}</button>
          </div>
        </label>
        {error && <div className="error" role="alert">{error}</div>}
        <button className="btn block" disabled={busy || !username || !password}>
          {busy ? t('Signing in…') : t('Sign in')}
        </button>
      </form>
      <footer className="login-foot">© {new Date().getFullYear()} Thangam Info Tech</footer>
    </div>
  );
}
