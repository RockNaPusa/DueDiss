// "Sign in with Google": the browser gets a signed ID token from Google, sends it to us,
// and we ask Google if that token is real. No extra npm package needed.
// This is how we know the Gmail actually exists and belongs to the person.

const GOOGLE_ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];

const allowedDomains = () =>
  String(process.env.ALLOWED_EMAIL_DOMAINS || '*')
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);

// ALLOWED_EMAIL_DOMAINS=*  -> any Google account (school / work accounts too)
const allowsAnyDomain = () => allowedDomains().includes('*');

const isAllowedEmail = (email) => {
  const domain = String(email || '').toLowerCase().split('@')[1] || '';
  if (!domain) return false;
  return allowsAnyDomain() || allowedDomains().includes(domain);
};

const domainsText = () => (allowsAnyDomain() ? 'Google' : allowedDomains().map((d) => '@' + d).join(', '));

// Returns { googleId, email, name, picture } or throws an Error with a friendly message
const verifyGoogleCredential = async (credential) => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) throw new Error('Google sign-in is not set up on the server yet.');
  if (!credential || typeof credential !== 'string') throw new Error('Missing Google credential.');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  let info;
  try {
    const res = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`,
      { signal: controller.signal }
    );
    if (!res.ok) throw new Error('Google could not confirm this sign-in. Try again.');
    info = await res.json();
  } finally {
    clearTimeout(timer);
  }

  // The token must be made for OUR app, by Google, not expired, with a confirmed email
  if (info.aud !== clientId) throw new Error('This Google sign-in was not made for DueDiss.');
  if (!GOOGLE_ISSUERS.includes(info.iss)) throw new Error('This sign-in did not come from Google.');
  if (Number(info.exp) * 1000 < Date.now()) throw new Error('Google sign-in expired. Try again.');
  if (String(info.email_verified) !== 'true') throw new Error('Your Google email is not verified.');
  if (!isAllowedEmail(info.email)) {
    throw new Error(`Only ${domainsText()} accounts can join DueDiss.`);
  }

  return {
    googleId: String(info.sub),
    email: String(info.email).toLowerCase(),
    name: String(info.name || info.given_name || ''),
    picture: String(info.picture || ''),
  };
};

module.exports = { verifyGoogleCredential, isAllowedEmail, allowedDomains, allowsAnyDomain };
