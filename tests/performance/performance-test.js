/**
 * DueDiss – Lab 10 Performance Test Script (Grafana k6)
 *
 * Tested workflow: "View Dashboard" (logged-in user)
 *   1. GET /api/tasks           – active tasks list
 *   2. GET /api/tasks/hall-of-shame – overdue tasks + roast stats
 *   3. GET /api/tasks/badges    – the 6 badges
 *
 * Environment variables (set before running):
 *   BASE_URL   – default http://localhost:5000
 *   VUS        – virtual users, 1-20 (default 1)
 *   DURATION   – test duration (default 60s)
 *   THINK_TIME – seconds between iterations (default 1)
 */

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend } from 'k6/metrics';

// ── safety guards ──────────────────────────────────────────────
const BASE_URL = __ENV.BASE_URL || 'http://localhost:5000';
const VUS      = Number(__ENV.VUS || 1);
const DURATION = __ENV.DURATION || '60s';
const THINK_TIME = Number(__ENV.THINK_TIME || 1);

if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE_URL)) {
  throw new Error('Safety: only local HTTP targets allowed.');
}
if (!Number.isInteger(VUS) || VUS < 1 || VUS > 20) {
  throw new Error('VUS must be between 1 and 20.');
}

// ── custom metric ──────────────────────────────────────────────
const workflowDuration = new Trend('workflow_duration', true);

// ── k6 options ─────────────────────────────────────────────────
export const options = {
  vus: VUS,
  duration: DURATION,
  maxRedirects: 0,
  thresholds: {
    'http_req_duration{workflow:dashboard}': [
      'avg<1000',   // average under 1 s
      'p(95)<2000', // p95 under 2 s
    ],
    'http_req_failed{workflow:dashboard}': [
      'rate<0.01',
      { threshold: 'rate<0.10', abortOnFail: true, delayAbortEval: '15s' },
    ],
    checks: ['rate>0.99'],
  },
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
};

// ── setup: login or register a test user, seed 10 tasks ────────
export function setup() {
  const email    = 'perftest_k6@example.com';
  const password = 'PerfTest-k6-only';
  const username = 'perftest_k6';

  // try login first
  let res = http.post(`${BASE_URL}/api/auth/login`,
    JSON.stringify({ email, password }),
    { headers: { 'Content-Type': 'application/json' }, timeout: '10s' }
  );

  if (res.status === 401) {
    // register
    res = http.post(`${BASE_URL}/api/auth/register`,
      JSON.stringify({ username, email, password }),
      { headers: { 'Content-Type': 'application/json' }, timeout: '10s' }
    );
  }

  const body = res.json();
  if (!body || !body.token) {
    throw new Error(`Setup failed (HTTP ${res.status}): ${res.body}`);
  }
  const token = body.token;
  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };

  // make sure we have at least 10 active tasks
  const existing = http.get(`${BASE_URL}/api/tasks`, { headers, timeout: '10s' });
  const count = existing.json().tasks ? existing.json().tasks.length : 0;
  const need = Math.max(0, 10 - count);

  for (let i = 0; i < need; i++) {
    const deadline = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    http.post(`${BASE_URL}/api/tasks`,
      JSON.stringify({
        title: `k6-seed-task-${i + 1}`,
        priority: ['Low', 'Medium', 'High'][i % 3],
        deadline,
      }),
      { headers, timeout: '10s' }
    );
  }

  return { token };
}

// ── main VU function ───────────────────────────────────────────
export default function (data) {
  const headers = { Authorization: `Bearer ${data.token}` };
  const tag = { tags: { workflow: 'dashboard' } };

  const start = Date.now();

  // 1. GET /api/tasks (active tasks)
  const r1 = http.get(`${BASE_URL}/api/tasks`, Object.assign({ headers, timeout: '5s' }, tag));
  check(r1, {
    'tasks: status 200':       (r) => r.status === 200,
    'tasks: has tasks array':  (r) => { try { return Array.isArray(r.json().tasks); } catch { return false; } },
  });

  // 2. GET /api/tasks/hall-of-shame
  const r2 = http.get(`${BASE_URL}/api/tasks/hall-of-shame`, Object.assign({ headers, timeout: '5s' }, tag));
  check(r2, {
    'shame: status 200':     (r) => r.status === 200,
    'shame: has count':      (r) => { try { return typeof r.json().count === 'number'; } catch { return false; } },
  });

  // 3. GET /api/tasks/badges
  const r3 = http.get(`${BASE_URL}/api/tasks/badges`, Object.assign({ headers, timeout: '5s' }, tag));
  check(r3, {
    'badges: status 200':    (r) => r.status === 200,
    'badges: 6 badges':      (r) => { try { return r.json().length === 6; } catch { return false; } },
  });

  workflowDuration.add(Date.now() - start);
  sleep(THINK_TIME);
}
