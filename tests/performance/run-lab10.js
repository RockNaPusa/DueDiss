#!/usr/bin/env node
/**
 * DueDiss Lab 10 – Automated test runner
 *
 * Usage:
 *   node run-lab10.js          – full suite (smoke → baseline → load → stress → recovery)
 *   node run-lab10.js retest   – re-run stress (20 VU) after an improvement
 *
 * Requirements: k6 on PATH, backend running on localhost:5000 with MongoDB connected.
 */

const { execSync, spawnSync } = require('child_process');
const fs   = require('fs');
const path = require('path');
const os   = require('os');
const http = require('http');

// ── config ─────────────────────────────────────────────────────
const K6       = process.env.K6_BIN || 'k6';
const BASE_URL = process.env.BASE_URL || 'http://localhost:5000';
const SCRIPT   = path.join(__dirname, 'performance-test.js');
const RESULTS  = path.join(__dirname, 'results');
const QUICK    = process.env.QUICK_SECONDS; // only for dry-run testing

// ── helpers ────────────────────────────────────────────────────
const log = (msg) => console.log(`\n${'='.repeat(60)}\n  ${msg}\n${'='.repeat(60)}`);

function httpGet(urlStr) {
  return new Promise((resolve, reject) => {
    const req = http.get(urlStr, { timeout: 5000 }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        try { resolve(JSON.parse(data)); } catch { resolve(data); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
  });
}

function runK6(name, vus, durationSec) {
  const dur = QUICK ? `${QUICK}s` : `${durationSec}s`;
  const jsonOut = path.join(RESULTS, `${name}-raw.json`);
  const txtOut  = path.join(RESULTS, `${name}-results.txt`);

  const args = [
    'run',
    '--out', `json=${jsonOut}`,
    '-e', `BASE_URL=${BASE_URL}`,
    '-e', `VUS=${vus}`,
    '-e', `DURATION=${dur}`,
    '-e', `THINK_TIME=1`,
    SCRIPT,
  ];

  log(`${name.toUpperCase()} TEST  –  ${vus} VU(s)  ×  ${dur}`);
  console.log(`> ${K6} ${args.join(' ')}\n`);

  // Collect CPU/RAM samples while k6 runs
  const samples = [];
  const sampler = setInterval(() => {
    const cpus = os.cpus();
    const totalIdle = cpus.reduce((s, c) => s + c.times.idle, 0);
    const totalAll  = cpus.reduce((s, c) => s + c.times.user + c.times.nice + c.times.sys + c.times.irq + c.times.idle, 0);
    samples.push({
      ts: Date.now(),
      cpuIdle: totalIdle,
      cpuAll: totalAll,
      freeMem: os.freemem(),
      totalMem: os.totalmem(),
    });
  }, 1000);

  const result = spawnSync(K6, args, { stdio: ['ignore', 'pipe', 'pipe'], timeout: 600_000 });
  clearInterval(sampler);

  const stdout = (result.stdout || Buffer.alloc(0)).toString();
  const stderr = (result.stderr || Buffer.alloc(0)).toString();
  const output = stdout + '\n' + stderr;
  fs.writeFileSync(txtOut, output);
  console.log(output);

  // Compute CPU / RAM from samples
  let cpuPct = null, ramPct = null;
  if (samples.length >= 2) {
    const first = samples[0], last = samples[samples.length - 1];
    const idleDelta = last.cpuIdle - first.cpuIdle;
    const allDelta  = last.cpuAll  - first.cpuAll;
    if (allDelta > 0) cpuPct = ((1 - idleDelta / allDelta) * 100).toFixed(1);
    const usedArr = samples.map((s) => ((s.totalMem - s.freeMem) / s.totalMem) * 100);
    ramPct = (usedArr.reduce((a, b) => a + b, 0) / usedArr.length).toFixed(1);
  }

  // Parse the NDJSON for metrics
  const metrics = parseK6Json(jsonOut);

  return {
    name, vus, duration: dur, exitCode: result.status,
    cpuPct, ramPct, metrics,
    thresholdsPassed: result.status === 0,
  };
}

function parseK6Json(filePath) {
  if (!fs.existsSync(filePath)) return null;
  const lines = fs.readFileSync(filePath, 'utf8').split('\n').filter(Boolean);

  const durations = []; // ms values for tagged requests
  let totalReqs = 0, failedReqs = 0, checksPass = 0, checksFail = 0;

  for (const line of lines) {
    let obj;
    try { obj = JSON.parse(line); } catch { continue; }

    if (obj.type === 'Point' && obj.metric === 'http_req_duration') {
      if (obj.data && obj.data.tags && obj.data.tags.workflow === 'dashboard') {
        durations.push(obj.data.value);
      }
    }
    if (obj.type === 'Point' && obj.metric === 'http_reqs') {
      if (obj.data && obj.data.tags && obj.data.tags.workflow === 'dashboard') {
        totalReqs++;
      }
    }
    if (obj.type === 'Point' && obj.metric === 'http_req_failed') {
      if (obj.data && obj.data.tags && obj.data.tags.workflow === 'dashboard' && obj.data.value === 1) {
        failedReqs++;
      }
    }
    if (obj.type === 'Point' && obj.metric === 'checks') {
      if (obj.data) {
        if (obj.data.value === 1) checksPass++;
        else checksFail++;
      }
    }
  }

  if (durations.length === 0) return null;

  durations.sort((a, b) => a - b);
  const pct = (p) => {
    const idx = (p / 100) * (durations.length - 1);
    const lo = Math.floor(idx), hi = Math.ceil(idx);
    if (lo === hi) return durations[lo];
    return durations[lo] + (durations[hi] - durations[lo]) * (idx - lo);
  };

  const sum = durations.reduce((a, b) => a + b, 0);

  return {
    totalRequests: totalReqs,
    failedRequests: failedReqs,
    successfulRequests: totalReqs - failedReqs,
    avgMs:  (sum / durations.length).toFixed(2),
    minMs:  durations[0].toFixed(2),
    maxMs:  durations[durations.length - 1].toFixed(2),
    p50Ms:  pct(50).toFixed(2),
    p95Ms:  pct(95).toFixed(2),
    p99Ms:  pct(99).toFixed(2),
    errorRate: totalReqs > 0 ? ((failedReqs / totalReqs) * 100).toFixed(2) : '0.00',
    checksPass,
    checksFail,
    checkRate: (checksPass + checksFail) > 0
      ? ((checksPass / (checksPass + checksFail)) * 100).toFixed(2) : '100.00',
  };
}

// ── environment info ───────────────────────────────────────────
function gatherEnv() {
  const safe = (cmd) => { try { return execSync(cmd, { timeout: 5000 }).toString().trim(); } catch { return 'N/A'; } };
  const mongoSrv = (() => {
    try {
      const env = fs.readFileSync(path.join(__dirname, '..', '..', 'backend', '.env'), 'utf8');
      return /MONGO_URI\s*=\s*mongodb\+srv/.test(env) ? 'Yes (mongodb+srv)' : 'No (local)';
    } catch { return 'Unknown'; }
  })();

  const expressPkg = (() => {
    try {
      const p = require(path.join(__dirname, '..', '..', 'backend', 'node_modules', 'express', 'package.json'));
      return p.version;
    } catch { return 'N/A'; }
  })();
  const mongoosePkg = (() => {
    try {
      const p = require(path.join(__dirname, '..', '..', 'backend', 'node_modules', 'mongoose', 'package.json'));
      return p.version;
    } catch { return 'N/A'; }
  })();

  return {
    os: `${os.type()} ${os.release()} (${os.arch()})`,
    cpu: os.cpus()[0] ? `${os.cpus()[0].model} × ${os.cpus().length}` : 'N/A',
    ram: `${(os.totalmem() / 1024 / 1024 / 1024).toFixed(1)} GB`,
    nodeVersion: process.version,
    k6Version: safe(`${K6} version`),
    expressVersion: expressPkg,
    mongooseVersion: mongoosePkg,
    mongoAtlas: mongoSrv,
    gitCommit: safe('git rev-parse --short HEAD'),
    testDate: new Date().toISOString(),
  };
}

// ── main ───────────────────────────────────────────────────────
async function main() {
  const isRetest = process.argv[2] === 'retest';

  // pre-flight: check backend health
  log('PRE-FLIGHT CHECK');
  let health;
  try {
    health = await httpGet(`${BASE_URL}/api/health`);
  } catch (err) {
    console.error(`\n❌ Cannot reach ${BASE_URL}/api/health – is the backend running?\n   ${err.message}`);
    process.exit(1);
  }
  if (!health || health.database !== 'connected') {
    console.error(`\n❌ Database is not connected. health response:`, health);
    process.exit(1);
  }
  console.log('✅ Backend is up, MongoDB connected.\n');

  fs.mkdirSync(RESULTS, { recursive: true });

  const env = gatherEnv();
  const allResults = { env, tests: {} };

  if (isRetest) {
    // ── retest only (20 VU stress) ────────────────────────────
    const retest = runK6('retest', 20, 60);
    allResults.tests.retest = retest;
  } else {
    // ── full suite ────────────────────────────────────────────
    // 1. Smoke (1 VU, 15s) – gate: must pass
    const smoke = runK6('smoke', 1, 15);
    allResults.tests.smoke = smoke;
    if (smoke.exitCode !== 0) {
      console.error('\n❌ Smoke test FAILED. Fix the issue before continuing.');
      fs.writeFileSync(path.join(RESULTS, 'results.json'), JSON.stringify(allResults, null, 2));
      process.exit(1);
    }
    console.log('\n✅ Smoke test passed – proceeding.\n');

    // 2. Baseline (1 VU, 60s)
    const baseline = runK6('baseline', 1, 60);
    allResults.tests.baseline = baseline;

    // 3. Load (10 VU, 60s)
    const load = runK6('load', 10, 60);
    allResults.tests.load = load;

    // 4. Stress (20 VU, 60s)
    const stress = runK6('stress', 20, 60);
    allResults.tests.stress = stress;

    // 5. Recovery: wait 30s, then 1 VU for 30s
    log('RECOVERY WAIT – 30 seconds cooldown');
    await new Promise((r) => setTimeout(r, QUICK ? 1000 : 30000));

    const recovery = runK6('recovery', 1, 30);
    allResults.tests.recovery = recovery;
  }

  // Save combined results
  fs.writeFileSync(path.join(RESULTS, 'results.json'), JSON.stringify(allResults, null, 2));
  log('DONE – results saved to tests/performance/results/results.json');
  console.log('\nNext step:  node make-report.js\n');
}

main().catch((err) => { console.error(err); process.exit(1); });
