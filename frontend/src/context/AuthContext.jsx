import { useState, useEffect } from 'react';
import { io } from 'socket.io-client';
import toast from 'react-hot-toast';
import { authService } from '../services';
import {
  API_ORIGIN,
  registerSessionHandlers,
  refreshAccessToken,
  setAccessToken,
  getAccessToken,
} from '../services/api';
import { AuthContext } from './useAuth';

const SESSION_HINT_KEY = 'hh_session_hint';
const SOCKET_URL = (import.meta.env.VITE_SOCKET_URL || API_ORIGIN || '').trim() || '/';

const setSessionHint = (active) => {
  if (typeof localStorage === 'undefined') return;
  if (active) {
    localStorage.setItem(SESSION_HINT_KEY, '1');
  } else {
    localStorage.removeItem(SESSION_HINT_KEY);
  }
};

const hasSessionHint = () =>
  typeof localStorage !== 'undefined' && localStorage.getItem(SESSION_HINT_KEY) === '1';

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(() => getAccessToken());
  const [loading, setLoading] = useState(() => hasSessionHint());

  useEffect(() => {
    registerSessionHandlers({
      onRefreshed: (refreshedUser, nextToken) => {
        setSessionHint(true);
        setToken(nextToken);
        if (refreshedUser) setUser(refreshedUser);
      },
      onExpired: () => {
        setSessionHint(false);
        setToken(null);
        setUser(null);
      },
    });

    // Clear any legacy localStorage token from Phase 1
    localStorage.removeItem('token');

    if (!hasSessionHint()) {
      return () => registerSessionHandlers({});
    }

    let active = true;
    refreshAccessToken()
      .then((nextToken) => {
        if (!active) return;
        setToken(nextToken);
      })
      .catch(() => {
        if (!active) return;
        setSessionHint(false);
        setAccessToken(null);
        setToken(null);
        setUser(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      registerSessionHandlers({});
    };
  }, []);

  // Connect authenticated Socket.IO client for real-time notifications
  useEffect(() => {
    if (!user || !token) return;

    const socket = io(SOCKET_URL, {
      path: '/socket.io',
      auth: { token },
      transports: ['websocket', 'polling'],
      withCredentials: true,
    });

    socket.on('notification:new', (notification) => {
      window.dispatchEvent(new CustomEvent('hh:notification', { detail: notification }));
      if (notification?.title) {
        toast(notification.title, { icon: '🔔' });
      }
    });

    socket.on('notification:synced', (payload) => {
      window.dispatchEvent(new CustomEvent('hh:notification-synced', { detail: payload }));
    });

    return () => {
      socket.disconnect();
    };
  }, [user, token]);

  const login = async (email, password) => {
    const { data } = await authService.login(email, password);
    const nextToken = data.accessToken || data.token;
    setAccessToken(nextToken);
    setSessionHint(true);
    setToken(nextToken);
    setUser(data.user);
    return data;
  };

  const signup = async (formData) => {
    const { data } = await authService.signup(formData);
    const nextToken = data.accessToken || data.token;
    setAccessToken(nextToken);
    setSessionHint(true);
    setToken(nextToken);
    setUser(data.user);
    return data;
  };

  const logout = async () => {
    await authService.logout();
    setSessionHint(false);
    setAccessToken(null);
    setToken(null);
    setUser(null);
  };

  const logoutAll = async () => {
    await authService.logoutAll();
    setSessionHint(false);
    setAccessToken(null);
    setToken(null);
    setUser(null);
  };

  const updateUser = (updatedUser) => {
    setUser(updatedUser);
  };

  return (
    <AuthContext.Provider value={{ user, token, loading, login, signup, logout, logoutAll, updateUser }}>
      {children}
    </AuthContext.Provider>
  );
};
