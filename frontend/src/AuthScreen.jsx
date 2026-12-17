import { useEffect, useRef, useState } from 'react';
import { apiClient, TOKEN_KEY } from './api';

const GOOGLE_SCRIPT = 'https://accounts.google.com/gsi/client';
const USERNAME_RULE = /^[a-zA-Z0-9_.]{3,20}$/;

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
function PasswordField({ label, value, onChange, inputRef, autoComplete, placeholder, shake, hint, problem }) {
  const [peek, setPeek] = useState(false);
  const show = () => setPeek(true);
  const hide = () => setPeek(false);

  return (
    <label className="auth-field">
      <span>{label}</span>
      <div className={`auth-password ${shake ? 'is-shake' : ''} ${problem ? 'is-problem' : ''}`}>
        <input
          ref={inputRef}
          type={peek ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          autoComplete={autoComplete}
          aria-invalid={Boolean(problem)}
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
      {problem ? <em className="auth-problem">{problem}</em> : hint ? <em className="auth-hint-line">{hint}</em> : null}
    </label>
  );
}

// Google draws its own button inside an EMPTY box, so React never puts anything in it
function GoogleButton({ clientId, text, theme, onCredential, onUnavailable }) {
  const boxRef = useRef(null);
  const callbackRef = useRef(onCredential);
  useEffect(() => {
    callbackRef.current = onCredential;
  }, [onCredential]);

  useEffect(() => {
    let cancelled = false;
    loadGoogleScript()
      .then(() => {
        if (cancelled || !boxRef.current) return;
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: (resp) => callbackRef.current(resp),
          ux_mode: 'popup',
          cancel_on_tap_outside: true,
        });
        boxRef.current.innerHTML = '';
        window.google.accounts.id.renderButton(boxRef.current, {
          type: 'standard',
          theme: theme === 'light' ? 'outline' : 'filled_black',
          size: 'large',
          shape: 'rectangular',
          text,
          logo_alignment: 'left',
          width: Math.min(360, boxRef.current.offsetWidth || 320),
        });
      })
      .catch(() => !cancelled && onUnavailable());
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId, text, theme]);

  return <div className="auth-google" ref={boxRef} />;
}

export default function AuthScreen({ theme, onAuthenticated }) {
  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null); // { text, action?: 'to-signup' | 'to-login' }
  const [problems, setProblems] = useState({}); // "please fill in" messages under each box
  const [loading, setLoading] = useState(false);
  const [shake, setShake] = useState(false);
  const [config, setConfig] = useState({ googleClientId: '', googleOnlySignup: false, allowedDomains: ['*'] });
  const [googleDown, setGoogleDown] = useState(false);
  const [tick, setTick] = useState(0);
  const passwordRef = useRef(null);

  const isRegister = mode === 'register';
  const hasGoogle = Boolean(config.googleClientId) && !googleDown;
  const googleOnly = config.googleOnlySignup && Boolean(config.googleClientId);
  const domains = config.allowedDomains || ['*'];
  const anyDomain = domains.includes('*');

  // Sign up: Google button only appears once step 1 is filled in correctly
  const usernameProblem = !username.trim()
    ? 'Please fill in a username.'
    : !USERNAME_RULE.test(username.trim())
    ? '3 to 20 letters, numbers, dots or underscores. No spaces.'
    : '';
  const passwordProblem = password.length === 0 ? 'Please fill in a password.' : password.length < 6 ? 'At least 6 characters.' : '';
  const step1Done = !usernameProblem && !passwordProblem;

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

  const shakePassword = () => {
    setPassword('');
    setShake(true);
    setTimeout(() => setShake(false), 450);
    passwordRef.current?.focus();
  };

  const serverError = (err, fallback) => {
    const data = err?.response?.data || {};
    if (err?.code === 'ERR_NETWORK' || err?.code === 'ECONNABORTED') {
      return { text: 'Cannot reach the server. It may be waking up. Wait 30 seconds and try again.' };
    }
    return {
      text: data.message || fallback,
      action: data.code === 'NO_ACCOUNT' ? 'to-signup' : data.code === 'ACCOUNT_EXISTS' ? 'to-login' : undefined,
    };
  };

  // Google sends back a signed "credential" after the person picks their account
  const handleGoogle = async ({ credential }) => {
    setError(null);
    if (!isRegister) setProblems({}); // using Google, so the email/password boxes don't matter
    if (isRegister && !step1Done) {
      setProblems({ username: usernameProblem, password: passwordProblem });
      return;
    }
    setLoading(true);
    try {
      const body = isRegister
        ? { credential, mode: 'signup', username: username.trim(), password }
        : { credential, mode: 'login' };
      const { data } = await apiClient.post('/auth/google', body);
      finish(data);
    } catch (err) {
      setError(serverError(err, 'Google sign-in failed. Try again.'));
    } finally {
      setLoading(false);
    }
  };

  // The normal email + password form
  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    if (isRegister && googleOnly) {
      setProblems({ username: usernameProblem, password: passwordProblem });
      if (step1Done) setError({ text: 'Now press "Sign up with Google" in step 2 to finish.' });
      return;
    }

    const next = {};
    if (isRegister && usernameProblem) next.username = usernameProblem;
    if (!email.trim()) next.email = 'Please fill in your email.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) next.email = 'That does not look like an email.';
    else if (isRegister && !anyDomain && !domains.includes(email.trim().toLowerCase().split('@')[1])) {
      next.email = `Use a ${domains.map((d) => '@' + d).join(' or ')} address.`;
    }
    if (!password) next.password = 'Please fill in your password.';
    else if (isRegister && password.length < 6) next.password = 'At least 6 characters.';
    setProblems(next);
    if (Object.keys(next).length) return;

    setLoading(true);
    try {
      const body = isRegister ? { username: username.trim(), email: email.trim(), password } : { email: email.trim(), password };
      const { data } = await apiClient.post(isRegister ? '/auth/register' : '/auth/login', body);
      finish(data);
    } catch (err) {
      const status = err?.response?.status;
      const msg = serverError(err, 'Something went wrong. Try again.');
      if (!isRegister && (status === 401 || status === 429)) {
        setError({ ...msg, action: status === 401 ? 'to-signup' : undefined });
        shakePassword();
      } else setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const switchMode = (next) => {
    setMode(next);
    setError(null);
    setProblems({});
    setPassword('');
  };

  const clearProblem = (key) => problems[key] && setProblems((p) => ({ ...p, [key]: '' }));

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

        <form className="auth-card" onSubmit={handleSubmit} noValidate>
          <div className="auth-tabs" role="tablist" aria-label="Log in or sign up">
            <button type="button" role="tab" aria-selected={!isRegister} className={!isRegister ? 'is-active' : ''} onClick={() => switchMode('login')}>
              Log in
            </button>
            <button type="button" role="tab" aria-selected={isRegister} className={isRegister ? 'is-active' : ''} onClick={() => switchMode('register')}>
              Sign up
            </button>
          </div>

          {!isRegister ? (
            <>
              <div>
                <h1 className="auth-title">Welcome back</h1>
                <p className="auth-subtitle">Already have a DueDiss account? Log in here.</p>
              </div>

              {hasGoogle && (
                <>
                  <GoogleButton
                    clientId={config.googleClientId}
                    text="signin_with"
                    theme={theme}
                    onCredential={handleGoogle}
                    onUnavailable={() => setGoogleDown(true)}
                  />
                  <div className="auth-divider">
                    <span>or log in with email and password</span>
                  </div>
                </>
              )}

              <label className="auth-field">
                <span>Email</span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    clearProblem('email');
                  }}
                  placeholder="you@gmail.com"
                  autoComplete="email"
                  className={problems.email ? 'is-problem' : ''}
                  aria-invalid={Boolean(problems.email)}
                />
                {problems.email && <em className="auth-problem">{problems.email}</em>}
              </label>

              <PasswordField
                label="Password"
                value={password}
                onChange={(v) => {
                  setPassword(v);
                  clearProblem('password');
                }}
                inputRef={passwordRef}
                placeholder="Your password"
                autoComplete="current-password"
                shake={shake}
                problem={problems.password}
              />
            </>
          ) : (
            <>
              <div>
                <h1 className="auth-title">Make an account</h1>
                <p className="auth-subtitle">
                  {googleOnly
                    ? 'Two steps. You need a Google account (Gmail, school or work).'
                    : anyDomain
                    ? 'Pick a username, then type your email and a password.'
                    : `Only ${domains.map((d) => '@' + d).join(' or ')} addresses can join.`}
                </p>
              </div>

              {googleOnly && (
                <div className="auth-step">
                  <span className={`auth-step-num ${step1Done ? 'is-done' : ''}`}>{step1Done ? '✓' : '1'}</span>
                  <strong>Pick your username and password</strong>
                </div>
              )}

              <label className="auth-field">
                <span>Username</span>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    clearProblem('username');
                  }}
                  placeholder="cary.ramos"
                  maxLength={20}
                  autoComplete="username"
                  className={problems.username ? 'is-problem' : ''}
                  aria-invalid={Boolean(problems.username)}
                />
                {problems.username ? (
                  <em className="auth-problem">{problems.username}</em>
                ) : (
                  <em className="auth-hint-line">This is the name your friends and the leaderboard see.</em>
                )}
              </label>

              {!googleOnly && (
                <label className="auth-field">
                  <span>Email</span>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      clearProblem('email');
                    }}
                    placeholder="you@gmail.com"
                    autoComplete="email"
                    className={problems.email ? 'is-problem' : ''}
                  />
                  {problems.email && <em className="auth-problem">{problems.email}</em>}
                </label>
              )}

              <PasswordField
                label="Password"
                value={password}
                onChange={(v) => {
                  setPassword(v);
                  clearProblem('password');
                }}
                inputRef={passwordRef}
                placeholder="At least 6 characters"
                autoComplete="new-password"
                hint={googleOnly ? 'Lets you also log in with your email and this password.' : undefined}
                problem={problems.password}
              />

              {googleOnly && (
                <>
                  <div className="auth-step">
                    <span className="auth-step-num">2</span>
                    <strong>Confirm your email with Google</strong>
                  </div>
                  {step1Done && hasGoogle ? (
                    <>
                      <GoogleButton
                        clientId={config.googleClientId}
                        text="signup_with"
                        theme={theme}
                        onCredential={handleGoogle}
                        onUnavailable={() => setGoogleDown(true)}
                      />
                      <p className="auth-hint">
                        Pick your Google account in the pop-up. We only use it to confirm your email is real.
                      </p>
                    </>
                  ) : (
                    <div className="auth-locked">
                      {googleDown ? 'Google sign-in could not load. Refresh the page.' : 'Fill in step 1 first. Then the Google button appears here.'}
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {error && (
            <div className="auth-error" role="alert">
              <span>{error.text}</span>
              {error.action === 'to-signup' && (
                <button type="button" className="auth-error-action" onClick={() => switchMode('register')}>
                  Go to Sign up
                </button>
              )}
              {error.action === 'to-login' && (
                <button type="button" className="auth-error-action" onClick={() => switchMode('login')}>
                  Go to Log in
                </button>
              )}
            </div>
          )}

          {loading && <p className="auth-hint">Please wait...</p>}

          {!(isRegister && googleOnly) && (
            <button type="submit" className="auth-submit" disabled={loading}>
              {isRegister ? 'Sign up' : 'Log in'}
            </button>
          )}

          <p className="auth-switch-line">
            {isRegister ? 'Already have an account? ' : 'No account yet? '}
            <button type="button" className="link-btn" onClick={() => switchMode(isRegister ? 'login' : 'register')}>
              {isRegister ? 'Log in' : 'Sign up'}
            </button>
          </p>

          <p className="auth-legal">
            By continuing you agree to the <a href="/terms.html">Terms</a> and <a href="/privacy.html">Privacy Policy</a>.
            We only use your Google account to confirm your email.
          </p>
        </form>
      </div>
    </div>
  );
}
