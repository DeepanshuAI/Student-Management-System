import { createContext, useState, useEffect, useCallback, useContext, useRef } from 'react';
import { authApi, isTokenExpired } from '../api/studentApi';
import { LOGIN_REQUIRED } from '../config/authConfig';

const AuthContext = createContext(null);

export const useAuth = () => useContext(AuthContext);

const FALLBACK_ADMIN_USER = {
  _id: 'guest-admin',
  name: 'Administrator',
  email: 'admin@stuman.com',
  role: 'admin',
  isFallbackSession: true,
};

export const AuthProvider = ({ children }) => {
  const [user, setUser]       = useState(null);
  const [loading, setLoading] = useState(true);
  const logoutTimerRef        = useRef(null);
  const autoLoginAttemptedRef = useRef(false);

  const scheduleAutoLogout = useCallback((token) => {
    const decoded = (() => {
      try { return JSON.parse(atob(token.split('.')[1])); } catch { return null; }
    })();
    if (!decoded?.exp) return;

    const msUntilExpiry = decoded.exp * 1000 - Date.now();
    if (msUntilExpiry <= 0) return;

    clearTimeout(logoutTimerRef.current);
    logoutTimerRef.current = setTimeout(() => {
      if (LOGIN_REQUIRED) {
        logout('token_expired');
      } else {
        localStorage.removeItem('token');
      }
    }, msUntilExpiry);
  }, []);

  const logout = useCallback((reason = 'manual') => {
    clearTimeout(logoutTimerRef.current);
    localStorage.removeItem('token');
    localStorage.removeItem('stuman_selected_child_id');
    if (!LOGIN_REQUIRED) {
      setUser(FALLBACK_ADMIN_USER);
      return;
    }
    setUser(null);
    if (reason === 'token_expired') {
      window.dispatchEvent(new CustomEvent('auth:session_expired'));
    }
  }, []);

  useEffect(() => {
    const handle401 = () => logout('token_expired');
    window.addEventListener('auth:logout', handle401);
    return () => window.removeEventListener('auth:logout', handle401);
  }, [logout]);

  useEffect(() => {
    const initAuth = async () => {
      const token = localStorage.getItem('token');

      if (token && !isTokenExpired(token)) {
        try {
          const res = await authApi.getMe();
          setUser(res.data.user);
          scheduleAutoLogout(token);
          setLoading(false);
          return;
        } catch {
          localStorage.removeItem('token');
        }
      } else if (token) {
        localStorage.removeItem('token');
      }

      if (!LOGIN_REQUIRED) {
        if (!autoLoginAttemptedRef.current) {
          autoLoginAttemptedRef.current = true;
          try {
            const res = await authApi.demoLogin({ portal: 'admin', personaType: 'admin' });
            const { token: freshToken, user: userData } = res.data;
            localStorage.setItem('token', freshToken);
            setUser(userData);
            scheduleAutoLogout(freshToken);
            setLoading(false);
            return;
          } catch {
            // Keep UI unlocked if backend demo seed not ready yet
          }
        }
        setUser(FALLBACK_ADMIN_USER);
        setLoading(false);
        return;
      }

      setUser(null);
      setLoading(false);
    };

    initAuth();
  }, [scheduleAutoLogout]);

  const login = useCallback(async (credentials) => {
    const res = await authApi.login(credentials);
    const { token, user: userData } = res.data;
    localStorage.setItem('token', token);
    localStorage.removeItem('stuman_selected_child_id');
    setUser(userData);
    scheduleAutoLogout(token);
    return res.data;
  }, [scheduleAutoLogout]);

  const demoLogin = useCallback(async ({ portal, personaType, userId }) => {
    const res = await authApi.demoLogin({ portal, personaType, userId });
    const { token, user: userData } = res.data;
    localStorage.setItem('token', token);
    localStorage.removeItem('stuman_selected_child_id');
    setUser(userData);
    scheduleAutoLogout(token);
    return res.data;
  }, [scheduleAutoLogout]);

  const value = {
    user,
    loading,
    isAuthenticated: LOGIN_REQUIRED ? !!user : true,
    login,
    demoLogin,
    logout,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};
