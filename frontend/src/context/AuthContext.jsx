import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { api } from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const fetchMe = useCallback(async () => {
    const token = localStorage.getItem('aurashot_token');
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const res = await api.get('/auth/me');
      setUser(res.data.user);
    } catch (err) {
      const status = err?.response?.status;
      if (status === 401 || status === 403) {
        localStorage.removeItem('aurashot_token');
        setUser(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchMe();
  }, [fetchMe]);

  const login = async (email, password) => {
    const res = await api.post('/auth/login', { email, password });
    localStorage.setItem('aurashot_token', res.data.token);
    setUser(res.data.user);
    return res.data.user;
  };

  const requestRegistrationOtp = async (payload) => {
    const res = await api.post('/auth/register/request-otp', payload);
    return res.data;
  };

  const resendRegistrationOtp = async (challengeId) => {
    const res = await api.post('/auth/register/resend-otp', { challengeId });
    return res.data;
  };

  const verifyRegistrationOtp = async ({ challengeId, otp }) => {
    const res = await api.post('/auth/register/verify-otp', { challengeId, otp });
    localStorage.setItem('aurashot_token', res.data.token);
    setUser(res.data.user);
    return res.data.user;
  };

  const requestLoginOtp = async (payload) => {
    const res = await api.post('/auth/login/request-otp', payload);
    return res.data;
  };

  const resendLoginOtp = async (challengeId) => {
    const res = await api.post('/auth/login/resend-otp', { challengeId });
    return res.data;
  };

  const verifyLoginOtp = async ({ challengeId, otp }) => {
    const res = await api.post('/auth/login/verify-otp', { challengeId, otp });
    localStorage.setItem('aurashot_token', res.data.token);
    setUser(res.data.user);
    return res.data.user;
  };

  const requestContactVerifyOtp = async (payload) => {
    const res = await api.post('/auth/verify-contact/request-otp', payload);
    return res.data;
  };

  const resendContactVerifyOtp = async (challengeId) => {
    const res = await api.post('/auth/verify-contact/resend-otp', { challengeId });
    return res.data;
  };

  const verifyContactOtp = async ({ challengeId, otp }) => {
    const res = await api.post('/auth/verify-contact/verify-otp', { challengeId, otp });
    setUser(res.data.user);
    return res.data;
  };

  const getOtpStatus = useCallback(async () => {
    const res = await api.get('/auth/otp-status');
    return res.data;
  }, []);

  const logout = () => {
    localStorage.removeItem('aurashot_token');
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        login,
        requestRegistrationOtp,
        resendRegistrationOtp,
        verifyRegistrationOtp,
        requestLoginOtp,
        resendLoginOtp,
        verifyLoginOtp,
        requestContactVerifyOtp,
        resendContactVerifyOtp,
        verifyContactOtp,
        getOtpStatus,
        logout,
        refreshUser: fetchMe,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
