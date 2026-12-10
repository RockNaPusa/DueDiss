// Fix for "querySrv ECONNREFUSED / ENOTFOUND _mongodb._tcp..." when connecting to Atlas.
// Some home/school routers cannot answer the SRV lookup Atlas needs, so we ask public DNS.
// Override in .env with e.g. DNS_SERVERS=8.8.8.8,1.1.1.1  (or DNS_SERVERS=off to disable).
// On a deployed server (Render) DNS already works, so we leave it alone unless you set it.
const dns = require('dns');

const isProduction = process.env.NODE_ENV === 'production';
const raw = process.env.DNS_SERVERS || (isProduction ? 'off' : '8.8.8.8,1.1.1.1');

if (raw.toLowerCase() !== 'off') {
  try {
    dns.setServers(raw.split(',').map((s) => s.trim()).filter(Boolean));
  } catch (err) {
    console.warn('Could not set DNS servers:', err.message);
  }
}
