import { useState } from 'react';
import { Zap, LogIn, UserPlus } from 'lucide-react';
import { apiClient, TOKEN_KEY } from './api';

export default function AuthScreen({ theme, onAuthenticated }) {
  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const isRegister = mode === 'register';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const body = isRegister ? { username, email, password } : { email, password };
      const { data } = await apiClient.post(isRegister ? '/auth/register' : '/auth/login', body);
      localStorage.setItem(TOKEN_KEY, data.token);
      onAuthenticated(data.user);
    } catch (err) {
      setError(
        err?.response?.data?.message ||
          (err?.code === 'ERR_NETWORK'
            ? 'Cannot reach the backend. Is "npm start" running in the backend folder?'
            : 'Something went wrong. Try again.')
      );
    } finally {
      setLoading(false);
    }
  };

  const switchMode = () => {
    setMode(isRegister ? 'login' : 'register');
    setError('');
  };

  return (
    <div className={`duediss-app ${theme === 'light' ? 'light-mode' : ''}`}>
      <div className="auth-page">
        <form className="auth-card" onSubmit={handleSubmit}>
          <div className="auth-logo">
            <span className="logo-icon-wrap">
              <Zap size={17} strokeWidth={2.5} />
            </span>
            <span className="logo-wordmark">
              Due<span className="logo-accent">Diss</span>
            </span>
          </div>

          <h1 className="auth-title">{isRegister ? 'Create your account' : 'Welcome back, procrastinator'}</h1>
          <p className="auth-subtitle">
            {isRegister ? 'Start earning XP (or roasts).' : 'Log in to face your deadlines.'}
          </p>

          {isRegister && (
            <label className="auth-field">
              <span>Username</span>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="cary"
                required
                autoComplete="username"
              />
            </label>
          )}

          <label className="auth-field">
            <span>Email</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@email.com"
              required
              autoComplete="email"
            />
          </label>

          <label className="auth-field">
            <span>Password</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="at least 6 characters"
              minLength={6}
              required
              autoComplete={isRegister ? 'new-password' : 'current-password'}
            />
          </label>

          {error && <div className="auth-error">{error}</div>}

          <button type="submit" className="auth-submit" disabled={loading}>
            {isRegister ? <UserPlus size={16} /> : <LogIn size={16} />}
            {loading ? 'Please wait...' : isRegister ? 'Sign up' : 'Log in'}
          </button>

          <button type="button" className="auth-switch" onClick={switchMode}>
            {isRegister ? 'Already have an account? Log in' : "No account yet? Sign up"}
          </button>
        </form>
      </div>
    </div>
  );
}
