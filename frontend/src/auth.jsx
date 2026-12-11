import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, getToken, setToken } from './api.js';

const AuthCtx = createContext(null);
const USER_KEY = 'ab_user';
const PERM_KEY = 'ab_perms';
const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => (getToken() ? read(USER_KEY) : null));
  const [perms, setPerms] = useState(() => (getToken() ? read(PERM_KEY) || {} : {}));

  const store = (u, p) => {
    localStorage.setItem(USER_KEY, JSON.stringify(u));
    localStorage.setItem(PERM_KEY, JSON.stringify(p));
    setUser(u); setPerms(p);
  };

  const clear = useCallback(() => {
    setToken(null);
    localStorage.removeItem(USER_KEY); localStorage.removeItem(PERM_KEY);
    setUser(null); setPerms({});
  }, []);

  // refresh name/role/rights from the server on start (they may have changed)
  useEffect(() => {
    if (getToken()) api('/auth/me').then((d) => store(d.user, d.permissions)).catch(() => {});
    const onLogout = () => clear();
    window.addEventListener('ab:logout', onLogout);
    return () => window.removeEventListener('ab:logout', onLogout);
  }, [clear]);

  async function login(username, password) {
    const d = await api('/auth/login', { method: 'POST', body: { username, password } });
    setToken(d.token);
    store(d.user, d.permissions);
  }

  const can = useCallback((key, action = 'view') => perms === '*' || !!perms?.[key]?.[action], [perms]);

  return <AuthCtx.Provider value={{ user, login, logout: clear, can }}>{children}</AuthCtx.Provider>;
}

export const useAuth = () => useContext(AuthCtx);
