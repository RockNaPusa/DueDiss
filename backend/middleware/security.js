// Security helpers for DueDiss, written by hand so we need no extra npm packages.
// 1. securityHeaders  - the same kind of headers the "helmet" package adds
// 2. rateLimit        - blocks too many requests in a short time (stops password guessing)
// 3. cleanBody        - removes MongoDB operators like {"$gt": ""} from what the user sends
// 4. hideServerErrors - in production, never send error details (stack, messages) to the browser

const isProduction = process.env.NODE_ENV === 'production';

// ---------- 1. Security headers ----------
const securityHeaders = (req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff'); // browser must trust our Content-Type
  res.setHeader('X-Frame-Options', 'DENY'); // nobody can put our API inside an <iframe>
  res.setHeader('Referrer-Policy', 'no-referrer'); // don't leak our URLs to other sites
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  if (isProduction) {
    // Tell browsers: only ever talk to us over HTTPS for the next 180 days
    res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  }
  next();
};

// ---------- 2. Rate limiter ----------
// Remembers how many requests each "key" made in the current time window.
// keyFn decides who counts as the same person (by default: the same IP address).
const rateLimit = ({ windowMs, max, message, keyFn }) => {
  const hits = new Map(); // key -> { count, resetAt }

  // Clean old entries every minute so memory never grows forever
  setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits) if (entry.resetAt <= now) hits.delete(key);
  }, 60 * 1000).unref();

  return (req, res, next) => {
    const now = Date.now();
    const key = keyFn ? keyFn(req) : req.ip;
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;

    const secondsLeft = Math.ceil((entry.resetAt - now) / 1000);
    res.setHeader('RateLimit-Limit', String(max));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, max - entry.count)));

    if (entry.count > max) {
      res.setHeader('Retry-After', String(secondsLeft));
      const minutes = Math.ceil(secondsLeft / 60);
      return res.status(429).json({ message: `${message} Try again in ${minutes} minute(s).` });
    }
    next();
  };
};

// Login: 10 tries per 15 minutes for the same email from the same IP.
// (Counting by IP + email means a whole classroom on one wifi doesn't block each other.)
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Too many login attempts.',
  keyFn: (req) => `${req.ip}|${String(req.body?.email || '').toLowerCase()}`,
});

// Sign up: 100 new accounts per hour from the same IP.
// (A whole classroom on one school wifi shares ONE IP, so this must not be tiny.)
const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 100,
  message: 'Too many accounts created from this network.',
});

// Every other API call: 900 per 15 minutes PER LOGGED-IN PERSON (normal use is about 60).
// We count by login token, not by IP, because a classroom on one wifi shares one IP.
// Requests without a token are counted by IP.
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 900,
  message: 'Too many requests.',
  keyFn: (req) => {
    const auth = String(req.headers.authorization || '');
    return auth.startsWith('Bearer ') ? `token|${auth.slice(-40)}` : `ip|${req.ip}`;
  },
});

// ---------- 3. Clean the request body ----------
// Someone could send {"email": {"$gt": ""}} to trick MongoDB. We delete any key that
// starts with "$" or contains a ".", at every level of the body.
const stripOperators = (value) => {
  if (Array.isArray(value)) return value.map(stripOperators);
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      if (key.startsWith('$') || key.includes('.')) delete value[key];
      else value[key] = stripOperators(value[key]);
    }
  }
  return value;
};

const cleanBody = (req, res, next) => {
  if (req.body && typeof req.body === 'object') stripOperators(req.body);
  next();
};

// ---------- 4. Hide server error details ----------
// Some controllers reply { message, error: err.message } on a 500. In production we
// drop that "error" field so F12 never shows internal details.
const hideServerErrors = (req, res, next) => {
  if (!isProduction) return next();
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode >= 500 && body && typeof body === 'object') {
      const { error, stack, ...safe } = body;
      return originalJson(safe);
    }
    return originalJson(body);
  };
  next();
};

module.exports = {
  securityHeaders,
  rateLimit,
  loginLimiter,
  registerLimiter,
  apiLimiter,
  cleanBody,
  hideServerErrors,
};
