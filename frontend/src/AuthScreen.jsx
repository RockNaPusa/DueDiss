import { useEffect, useRef, useState } from 'react';
import { apiClient, TOKEN_KEY } from './api';

const GOOGLE_SCRIPT = 'https://accounts.google.com/gsi/client';

// A few lines from the roast collection, shown on the left side of the login page
const TICKER = [
  'That task is not going to finish itself.',
  'Your deadline left without you.',
  'Overdue so long it qualifies for a pension.',
  'You said "later" three days ago.',
];

// Loads Google's sign-in script once, the first time the login page needs it
let googleScriptPromise = null;
const loadGoogleScript = () => {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (!googleScriptPromise) {
    googleScriptPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = GOOGLE_SCRIPT;
      s.async = true;
      s.defer = true;
      s.onload = resolve;
      s.onerror = () => {
        googleScriptPromise = null;
        reject(new Error('Could not load Google sign-in'));
      };
      document.head.appendChild(s);
    });
  }
  return googleScriptPromise;
};

// Eye drawn by hand (no icon library): open = showing, crossed = hidden
function EyeGlyph({ open }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z" />
      <circle cx="12" cy="12" r="2.8" />
      {!open && <path d="M4 20 20 4" />}
    </svg>
  );
}

// Password box with an eye button: the password shows ONLY while you hold the button down
function PasswordField({ label, value, onChange, inputRef, autoComplete, placeholder, shake, required = true }) {
  const [peek, setPeek] = useState(false);
  const show = () => setPeek(true);
  const hide = () => setPeek(false);

  return (
    <label className="auth-field">
      <span>{label}</span>
      <div className={`auth-password ${shake ? 'is-shake' : ''}`}>
        <input
          ref={inputRef}
          type={peek ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          minLength={6}
          required={required}
          autoComplete={autoComplete}
        />
        <button
          type="button"
          className={`auth-eye ${peek ? 'is-peeking' : ''}`}
          aria-label="Hold to show password"
          title="Hold to show password"
          onPointerDown={(e) => {
            e.preventDefault(); // keep the cursor in the password box
            show();
          }}
          onPointerUp={hide}
          onPointerLeave={hide}
          onPointerCancel={hide}
          onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && (e.preventDefault(), show())}
          onKeyUp={hide}
          onBlur={hide}
          onContextMenu={(e) => e.preventDefault()}
        >
          <EyeGlyph open={peek} />
        </button>
      </div>
    </label>
  );
}

export default function AuthScreen({ theme, onAuthenticated }) {
  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [shake, setShake] = useState(false);
  const [config, setConfig] = useState({ googleClientId: '', googleOnlySignup: false, allowedDomains: ['*'] });
  const [googleReady, setGoogleReady] = useState(false);
  const [tick, setTick] = useState(0);

  const passwordRef = useRef(null);
  const googleBoxRef = useRef(null);
  // Google calls us back later, so it needs the newest values, not the ones from the first render
  const latest = useRef({ mode, username, password });
  useEffect(() => {
    latest.current = { mode, username, password };
  }, [mode, username, password]);

  const isRegister = mode === 'register';
  const googleOnly = config.googleOnlySignup && Boolean(config.googleClientId);
  const domains = config.allowedDomains || ['*'];
  const anyDomain = domains.includes('*');
  const domainText = anyDomain ? 'any' : domains.map((d) => `@${d}`).join(' or ');

  useEffect(() => {
    const id = setInterval(() => setTick((t) => (t + 1) % TICKER.length), 3200);
    return () => clearInterval(id);
  }, []);

  // Ask the backend if Google sign-in is switched on
  useEffect(() => {
    apiClient
      .get('/auth/config')
      .then(({ data }) => setConfig((c) => ({ ...c, ...data })))
      .catch(() => {});
  }, []);

  const finish = (data) => {
    localStorage.setItem(TOKEN_KEY, data.token);
    onAuthenticated(data.user);
  };

  const failPassword = (message) => {
    setError(message);
    setPassword(''); // wrong password -> empty the box
    setShake(true);
    setTimeout(() => setShake(false), 450);
    passwordRef.current?.focus();
  };

  const friendlyError = (err, fallback) =>
    err?.response?.data?.message ||
    (err?.code === 'ERR_NETWORK' || err?.code === 'ECONNABORTED'
      ? 'Cannot reach the server. It may be waking up. Wait 30 seconds and try again.'
      : fallback);

  // Google sends back a signed "credential" after the person picks their account
  const handleGoogleCredential = async ({ credential }) => {
    const { mode: m, username: u, password: p } = latest.current;
    setError('');
    if (m === 'register') {
      if (u && !/^[a-zA-Z0-9_.]{3,20}$/.test(u)) {
        setError('Username: 3 to 20 letters, numbers, dots or underscores.');
        return;
      }
      if (p && p.length < 6) {
        setError('Password must be at least 6 characters (or leave it empty).');
        return;
      }
    }
    setLoading(true);
    try {
      const body = m === 'register' ? { credential, username: u.trim(), password: p } : { credential };
      const { data } = await apiClient.post('/auth/google', body);
      finish(data);
    } catch (err) {
      setError(friendlyError(err, 'Google sign-in failed. Try again.'));
    } finally {
      setLoading(false);
    }
  };

  // Draw Google's official button (it must look like Google's, that is their rule)
  useEffect(() => {
    if (!config.googleClientId) return undefined;
    let cancelled = false;
    loadGoogleScript()
      .then(() => {
        if (cancelled || !googleBoxRef.current) return;
        window.google.accounts.id.initialize({
          client_id: config.googleClientId,
          callback: (resp) => handleGoogleCredential(resp),
          ux_mode: 'popup',
          cancel_on_tap_outside: true,
        });
        googleBoxRef.current.innerHTML = '';
        window.google.accounts.id.renderButton(googleBoxRef.current, {
          type: 'standard',
          theme: theme === 'light' ? 'outline' : 'filled_black',
          size: 'large',
          shape: 'rectangular',
          text: isRegister ? 'signup_with' : 'continue_with',
          logo_alignment: 'left',
          width: Math.min(340, googleBoxRef.current.offsetWidth || 320),
        });
        setGoogleReady(true);
      })
      .catch(() => setGoogleReady(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.googleClientId, isRegister, theme]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (isRegister) {
      if (googleOnly) {
        setError('Press the Google button below to finish. That is how we check your account is real.');
        return;
      }
      const domain = email.trim().toLowerCase().split('@')[1] || '';
      if (!domain || (!anyDomain && !domains.includes(domain))) {
        setError(`Use a ${domainText} address.`);
        return;
      }
    }

    setLoading(true);
    try {
      const body = isRegister ? { username: username.trim(), email: email.trim(), password } : { email: email.trim(), password };
      const { data } = await apiClient.post(isRegister ? '/auth/register' : '/auth/login', body);
      finish(data);
    } catch (err) {
      const status = err?.response?.status;
      const message = friendlyError(err, 'Something went wrong. Try again.');
      if (!isRegister && (status === 401 || status === 429)) failPassword(message);
      else setError(message);
    } finally {
      setLoading(false);
    }
  };

  const switchMode = (next) => {
    setMode(next);
    setError('');
    setPassword('');
  };

  return (
    <div className={`duediss-app ${theme === 'light' ? 'light-mode' : ''}`}>
      <div className="auth-page">
        <section className="auth-side" aria-hidden="true">
          <div className="auth-brand">
            <img src="/logo.png" alt="" className="auth-brand-logo" onError={(e) => (e.currentTarget.style.display = 'none')} />
            <span className="logo-wordmark">
              Due<span className="logo-accent">Diss</span>
            </span>
          </div>

          <h2 className="auth-hero">
            Your deadlines
            <br />
            called.
            <br />
            <span className="auth-hero-hot">They're disappointed.</span>
          </h2>

          <div className="auth-ticker">
            <span className="auth-ticker-label">roaster.ai</span>
            <p key={tick} className="auth-ticker-line">&gt; {TICKER[tick]}</p>
          </div>

          <ul className="auth-facts">
            <li><strong>+100 XP</strong> finish High tasks on time</li>
            <li><strong>Hall of Shame</strong> where late tasks live forever</li>
            <li><strong>0 XP</strong> if you check it off in under 60 seconds</li>
          </ul>
        </section>

        <form className="auth-card" onSubmit={handleSubmit} noValidate={false}>
          <div className="auth-tabs" role="tablist" aria-label="Log in or sign up">
            <button
              type="button"
              role="tab"
              aria-selected={!isRegister}
              className={!isRegister ? 'is-active' : ''}
              onClick={() => switchMode('login')}
            >
              Log in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isRegister}
              className={isRegister ? 'is-active' : ''}
              onClick={() => switchMode('register')}
            >
              Sign up
            </button>
          </div>

          <div>
            <h1 className="auth-title">{isRegister ? 'Make an account' : 'Welcome back'}</h1>
            <p className="auth-subtitle">
              {isRegister
                ? googleOnly
                  ? `Pick a username and password, then confirm with your Google account.`
                  : anyDomain
                  ? 'Use your email and a password.'
                  : `Only ${domainText} addresses can join.`
                : 'Log in to face your deadlines.'}
            </p>
          </div>

          {isRegister && (
            <label className="auth-field">
              <span>Username{googleOnly ? ' (optional)' : ''}</span>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="cary.ramos"
                required={!googleOnly}
                maxLength={20}
                autoComplete="username"
              />
            </label>
          )}

          {(!isRegister || !googleOnly) && (
            <label className="auth-field">
              <span>Email</span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@gmail.com"
                required
                autoComplete="email"
              />
            </label>
          )}

          <PasswordField
            label={isRegister && googleOnly ? 'Password (optional, for email log in)' : 'Password'}
            value={password}
            onChange={setPassword}
            inputRef={passwordRef}
            placeholder="at least 6 characters"
            autoComplete={isRegister ? 'new-password' : 'current-password'}
            shake={shake}
            required={!(isRegister && googleOnly)}
          />

          {error && (
            <div className="auth-error" role="alert">
              {error}
            </div>
          )}

          {!(isRegister && googleOnly) && (
            <button type="submit" className="auth-submit" disabled={loading}>
              {loading ? 'Please wait...' : isRegister ? 'Sign up' : 'Log in'}
            </button>
          )}

          {config.googleClientId && (
            <>
              {!(isRegister && googleOnly) && (
                <div className="auth-divider">
                  <span>or</span>
                </div>
              )}
              {/* Google draws its own button inside this empty box, so React must not put anything in it */}
              <div className="auth-google" ref={googleBoxRef} />
              {!googleReady && <span className="auth-google-wait">Loading Google sign-in...</span>}
              {isRegister && googleOnly && loading && <p className="auth-hint">Creating your account...</p>}
            </>
          )}

          <p className="auth-legal">
            By continuing you agree to be roasted about your deadlines. We only use your email to log you in.
          </p>
        </form>
      </div>
    </div>
  );
}
