import { useState, useEffect } from 'react';
import { io } from 'socket.io-client';
import toast from 'react-hot-toast';
import { authService } from '../services';
import { registerSessionHandlers, refreshAccessToken, setAccessToken, getAccessToken } from '../services/api';
import { AuthContext } from './useAuth';

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(() => getAccessToken());
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    registerSessionHandlers({
      onRefreshed: (refreshedUser, nextToken) => {
        setToken(nextToken);
        if (refreshedUser) setUser(refreshedUser);
      },
      onExpired: () => {
        setToken(null);
        setUser(null);
      },
    });

    // Clear any legacy localStorage token from Phase 1
    localStorage.removeItem('token');

    let active = true;
    refreshAccessToken()
      .then((nextToken) => {
        if (!active) return;
        setToken(nextToken);
      })
      .catch(() => {
        if (!active) return;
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

    const socket = io('/', {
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
    setToken(nextToken);
    setUser(data.user);
    return data;
  };

  const signup = async (formData) => {
    const { data } = await authService.signup(formData);
    const nextToken = data.accessToken || data.token;
    setAccessToken(nextToken);
    setToken(nextToken);
    setUser(data.user);
    return data;
  };

  const logout = async () => {
    await authService.logout();
    setToken(null);
    setUser(null);
  };

  const logoutAll = async () => {
    await authService.logoutAll();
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
