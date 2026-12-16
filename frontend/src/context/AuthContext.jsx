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

  const requestPasswordReset = async (email) => {
    const res = await api.post('/auth/forgot-password', { email });
    return res.data;
  };

  const requestPasswordResetOtp = async (payload) => {
    const res = await api.post('/auth/forgot-password/request-otp', payload);
    return res.data;
  };

  const resendPasswordResetOtp = async (challengeId) => {
    const res = await api.post('/auth/forgot-password/resend-otp', { challengeId });
    return res.data;
  };

  const verifyPasswordResetOtp = async ({ challengeId, otp }) => {
    const res = await api.post('/auth/forgot-password/verify-otp', { challengeId, otp });
    return res.data;
  };

  const validatePasswordResetToken = useCallback(async (token) => {
    const res = await api.get('/auth/reset-password/validate', {
      params: { token },
    });
    return res.data;
  }, []);

  const confirmPasswordReset = async ({ token, password, confirmPassword }) => {
    const res = await api.post('/auth/reset-password', {
      token,
      password,
      confirmPassword,
    });
    return res.data;
  };

  const logout = () => {
    localStorage.removeItem('aurashot_token');
    setUser(null);
  };

  const photographerLogin = async (photographerId, password) => {
    const res = await api.post('/auth/photographer/login', { photographerId, password });
    localStorage.setItem('aurashot_token', res.data.token);
    setUser(res.data.user);
    return res.data;
  };

  const changePasswordAndRefresh = async ({ currentPassword, newPassword, confirmPassword }) => {
    const res = await api.post('/auth/change-password', {
      currentPassword,
      newPassword,
      confirmPassword,
    });
    if (res.data.token) {
      localStorage.setItem('aurashot_token', res.data.token);
    }
    if (res.data.user) {
      setUser(res.data.user);
    }
    return res.data;
  };

  const updateProfile = async (payload) => {
    const res = await api.patch('/auth/profile', payload);
    if (res.data.user) setUser(res.data.user);
    return res.data.user;
  };

  const updateProfilePhoto = async (file) => {
    const fd = new FormData();
    fd.append('profilePhoto', file);
    const res = await api.post('/auth/profile/photo', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    if (res.data.user) setUser(res.data.user);
    return res.data.user;
  };

  const getAdminSetupStatus = useCallback(async () => {
    const res = await api.get('/auth/admin/setup-status');
    return res.data;
  }, []);

  const requestAdminSetupOtp = async (payload) => {
    const res = await api.post('/auth/admin/setup/request-otp', payload);
    return res.data;
  };

  const resendAdminSetupOtp = async (challengeId) => {
    const res = await api.post('/auth/admin/setup/resend-otp', { challengeId });
    return res.data;
  };

  const verifyAdminSetupOtp = async ({ challengeId, otp }) => {
    const res = await api.post('/auth/admin/setup/verify-otp', { challengeId, otp });
    localStorage.setItem('aurashot_token', res.data.token);
    setUser(res.data.user);
    return res.data.user;
  };

  const adminLogin = async (email, password) => {
    const res = await api.post('/auth/admin/login', { email, password });
    localStorage.setItem('aurashot_token', res.data.token);
    setUser(res.data.user);
    return res.data.user;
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
        requestPasswordReset,
        requestPasswordResetOtp,
        resendPasswordResetOtp,
        verifyPasswordResetOtp,
        validatePasswordResetToken,
        confirmPasswordReset,
        photographerLogin,
        changePasswordAndRefresh,
        updateProfile,
        updateProfilePhoto,
        getAdminSetupStatus,
        requestAdminSetupOtp,
        resendAdminSetupOtp,
        verifyAdminSetupOtp,
        adminLogin,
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
