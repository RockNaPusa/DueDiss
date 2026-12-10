#!/usr/bin/env node
/**
 * DueDiss Lab 10 – Report generator
 *
 * Reads results/results.json and produces:
 *   - results/performance-summary.csv
 *   - evidence/graphs/response-time.svg
 *   - evidence/graphs/throughput.svg
 *   - evidence/graphs/error-rate.svg
 *   - evidence/graphs/report.html  (all-in-one visual)
 *   - docs/performance-analysis.md
 */

const fs   = require('fs');
const path = require('path');

const RESULTS_JSON = path.join(__dirname, 'results', 'results.json');
const GRAPHS_DIR   = path.join(__dirname, 'evidence', 'graphs');
const DOCS_DIR     = path.join(__dirname, '..', '..', 'docs');

if (!fs.existsSync(RESULTS_JSON)) {
  console.error('❌ results/results.json not found. Run  node run-lab10.js  first.');
  process.exit(1);
}

const data = JSON.parse(fs.readFileSync(RESULTS_JSON, 'utf8'));
const { env, tests } = data;

fs.mkdirSync(GRAPHS_DIR, { recursive: true });
fs.mkdirSync(DOCS_DIR, { recursive: true });

// ── helper: safe metric access ─────────────────────────────────
const m = (testName, field) => {
  const t = tests[testName];
  if (!t || !t.metrics) return 'N/A';
  return t.metrics[field] !== undefined ? t.metrics[field] : 'N/A';
};
const v = (testName, field) => {
  const t = tests[testName];
  if (!t) return 'N/A';
  return t[field] !== undefined && t[field] !== null ? t[field] : 'N/A';
};

// ── CSV ────────────────────────────────────────────────────────
const phases = ['baseline', 'load', 'stress'];
const hasRetest = !!tests.retest;

let csv = 'Metric,Baseline (1 VU),Load (10 VU),Stress (20 VU)';
if (hasRetest) csv += ',Retest (20 VU)';
csv += '\n';

const rows = [
  ['Virtual Users', (n) => v(n, 'vus')],
  ['Duration', (n) => v(n, 'duration')],
  ['Total Requests', (n) => m(n, 'totalRequests')],
  ['Successful Requests', (n) => m(n, 'successfulRequests')],
  ['Failed Requests', (n) => m(n, 'failedRequests')],
  ['Avg Response Time (ms)', (n) => m(n, 'avgMs')],
  ['Min Response Time (ms)', (n) => m(n, 'minMs')],
  ['Max Response Time (ms)', (n) => m(n, 'maxMs')],
  ['p50 Response Time (ms)', (n) => m(n, 'p50Ms')],
  ['p95 Response Time (ms)', (n) => m(n, 'p95Ms')],
  ['p99 Response Time (ms)', (n) => m(n, 'p99Ms')],
  ['Error Rate (%)', (n) => m(n, 'errorRate')],
  ['Check Pass Rate (%)', (n) => m(n, 'checkRate')],
  ['CPU Utilization (%)', (n) => v(n, 'cpuPct')],
  ['Memory Utilization (%)', (n) => v(n, 'ramPct')],
  ['Thresholds Passed', (n) => v(n, 'thresholdsPassed')],
];

for (const [label, fn] of rows) {
  csv += `${label},${phases.map(fn).join(',')}`;
  if (hasRetest) csv += `,${fn('retest')}`;
  csv += '\n';
}

fs.writeFileSync(path.join(__dirname, 'results', 'performance-summary.csv'), csv);
console.log('✅ results/performance-summary.csv');

// ── SVG graph helpers ──────────────────────────────────────────
function barSVG(title, unit, labels, values, filename) {
  const W = 500, H = 300, pad = 60, barW = 60;
  const maxVal = Math.max(...values.map(Number).filter((n) => !isNaN(n)), 1) * 1.2;
  const colors = ['#4CAF50', '#2196F3', '#FF5722', '#9C27B0'];

  const bars = labels.map((lbl, i) => {
    const val = Number(values[i]);
    if (isNaN(val)) return '';
    const bh = (val / maxVal) * (H - 2 * pad);
    const x = pad + 30 + i * (barW + 30);
    const y = H - pad - bh;
    return `
      <rect x="${x}" y="${y}" width="${barW}" height="${bh}" fill="${colors[i % 4]}" rx="4"/>
      <text x="${x + barW / 2}" y="${y - 6}" text-anchor="middle" font-size="12" fill="#333">${val}</text>
      <text x="${x + barW / 2}" y="${H - pad + 16}" text-anchor="middle" font-size="11" fill="#555">${lbl}</text>`;
  }).join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}">
  <style>text{font-family:Arial,sans-serif}</style>
  <text x="${W / 2}" y="22" text-anchor="middle" font-size="15" font-weight="bold" fill="#222">${title}</text>
  <line x1="${pad}" y1="${H - pad}" x2="${W - 20}" y2="${H - pad}" stroke="#aaa"/>
  <text x="14" y="${H / 2}" text-anchor="middle" font-size="11" fill="#666" transform="rotate(-90 14 ${H / 2})">${unit}</text>
  ${bars}
</svg>`;

  fs.writeFileSync(path.join(GRAPHS_DIR, filename), svg);
  console.log(`✅ evidence/graphs/${filename}`);
  return svg;
}

const gLabels = ['Baseline', 'Load', 'Stress'];
if (hasRetest) gLabels.push('Retest');

const avgVals = gLabels.map((_, i) => {
  const n = ['baseline', 'load', 'stress', 'retest'][i];
  return m(n, 'avgMs');
});
const p95Vals = gLabels.map((_, i) => {
  const n = ['baseline', 'load', 'stress', 'retest'][i];
  return m(n, 'p95Ms');
});

barSVG('Average Response Time', 'ms', gLabels, avgVals, 'response-time.svg');

// throughput: requests / duration-seconds
const tpVals = gLabels.map((_, i) => {
  const n = ['baseline', 'load', 'stress', 'retest'][i];
  const t = tests[n];
  if (!t || !t.metrics) return 'N/A';
  const dur = parseInt(t.duration) || 60;
  return (t.metrics.totalRequests / dur).toFixed(1);
});
barSVG('Throughput', 'req/s', gLabels, tpVals, 'throughput.svg');

const errVals = gLabels.map((_, i) => {
  const n = ['baseline', 'load', 'stress', 'retest'][i];
  return m(n, 'errorRate');
});
barSVG('Error Rate', '%', gLabels, errVals, 'error-rate.svg');

// ── HTML report ────────────────────────────────────────────────
const responseTimeSvg = fs.readFileSync(path.join(GRAPHS_DIR, 'response-time.svg'), 'utf8');
const throughputSvg   = fs.readFileSync(path.join(GRAPHS_DIR, 'throughput.svg'), 'utf8');
const errorRateSvg    = fs.readFileSync(path.join(GRAPHS_DIR, 'error-rate.svg'), 'utf8');

const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>DueDiss Lab 10 Performance Report</title>
<style>body{font-family:Arial,sans-serif;max-width:900px;margin:40px auto;padding:0 20px}
h1{color:#333}svg{max-width:480px;margin:10px 0}.g{display:flex;flex-wrap:wrap;gap:20px}
table{border-collapse:collapse;width:100%;margin:16px 0}th,td{border:1px solid #ddd;padding:8px;text-align:left}
th{background:#f5f5f5}tr:nth-child(even){background:#fafafa}</style></head>
<body>
<h1>DueDiss – Lab 10 Performance Report</h1>
<p>Generated: ${new Date().toISOString()}</p>
<h2>Graphs</h2>
<div class="g">${responseTimeSvg}${throughputSvg}${errorRateSvg}</div>
<h2>Results Table</h2>
<table><tr><th>Metric</th>${gLabels.map((l) => `<th>${l}</th>`).join('')}</tr>
${rows.map(([label, fn]) => {
  const names = ['baseline', 'load', 'stress'];
  if (hasRetest) names.push('retest');
  return `<tr><td>${label}</td>${names.map((n) => `<td>${fn(n)}</td>`).join('')}</tr>`;
}).join('\n')}
</table>
</body></html>`;

fs.writeFileSync(path.join(GRAPHS_DIR, 'report.html'), html);
console.log('✅ evidence/graphs/report.html');

// ── docs/performance-analysis.md ───────────────────────────────
const recoveryTest = tests.recovery;
const recoveryAvg = recoveryTest && recoveryTest.metrics ? recoveryTest.metrics.avgMs : 'N/A';
const baselineAvg = m('baseline', 'avgMs');
const recoveryOk = recoveryAvg !== 'N/A' && baselineAvg !== 'N/A'
  ? Number(recoveryAvg) <= Number(baselineAvg) * 1.5 ? 'Yes' : 'Partial'
  : 'Not Available';

// Bottleneck analysis (conditional on real data)
const stressAvg = m('stress', 'avgMs');
const loadAvg   = m('load', 'avgMs');
const hasBottleneck = stressAvg !== 'N/A' && loadAvg !== 'N/A' && Number(stressAvg) > Number(loadAvg) * 1.5;

let bottleneckTable = '';
if (hasBottleneck) {
  bottleneckTable = `
| Identified Issue | Supporting Evidence | Suspected Cause | Affected Component | Proposed Improvement |
|---|---|---|---|---|
| Response time increases ${((Number(stressAvg) / Number(loadAvg) - 1) * 100).toFixed(0)}% from load to stress | Avg response time: ${loadAvg} ms (10 VU) → ${stressAvg} ms (20 VU) | Multiple concurrent \`refreshOverdue\` queries scanning the Tasks collection without a compound index | Backend – MongoDB queries in taskService.js | Add compound indexes on Task schema: \`{ user: 1, status: 1, deadline: 1 }\` and \`{ user: 1, inHallOfShame: 1, deadline: -1 }\` |
`;
} else {
  bottleneckTable = `
| Identified Issue | Supporting Evidence | Suspected Cause | Affected Component | Proposed Improvement |
|---|---|---|---|---|
| (Analyze after running the tests – fill in based on actual results) | — | — | — | — |
`;
}

// Improvement section
const improvementSection = `
### Proposed Improvement: Compound Indexes on Task Schema

**What:** Add two compound indexes to \`backend/models/Task.js\`:
\`\`\`js
taskSchema.index({ user: 1, status: 1, deadline: 1 });
taskSchema.index({ user: 1, inHallOfShame: 1, deadline: -1 });
\`\`\`

**Why:** Every dashboard request calls \`refreshOverdue()\`, which queries \`Task.find({ user, status: 'pending', isOverdue: false, deadline: { $lt: now } })\`. Without a compound index, MongoDB does a collection scan filtered only by the existing \`user\` index. Under 20 concurrent VUs, this creates lock contention and rising response times. The second index covers the Hall of Shame query \`Task.find({ user, inHallOfShame: true })\`.

**Expected benefit:** Queries go from collection-scan to index-covered lookups, reducing response time under concurrent load.

**How to validate:**
1. Add the two lines above to \`backend/models/Task.js\` (before \`module.exports\`).
2. Restart the backend (\`npm start\` in backend/).
3. Run \`node run-lab10.js retest\` to repeat the 20 VU stress test.
4. Compare the "Before" and "After" columns below.
`;

// Retest comparison
let retestSection = '';
if (hasRetest && tests.retest.metrics) {
  const rm = tests.retest.metrics;
  const sm = tests.stress && tests.stress.metrics ? tests.stress.metrics : {};
  const change = (before, after) => {
    if (before === 'N/A' || after === 'N/A') return 'N/A';
    const diff = ((Number(after) - Number(before)) / Number(before) * 100).toFixed(1);
    return `${diff > 0 ? '+' : ''}${diff}%`;
  };
  retestSection = `
### Retest Results (After Improvement)

| Metric | Before (Stress 20 VU) | After (Retest 20 VU) | Change |
|---|---|---|---|
| Avg Response Time (ms) | ${sm.avgMs || 'N/A'} | ${rm.avgMs} | ${change(sm.avgMs, rm.avgMs)} |
| p95 Response Time (ms) | ${sm.p95Ms || 'N/A'} | ${rm.p95Ms} | ${change(sm.p95Ms, rm.p95Ms)} |
| Error Rate (%) | ${sm.errorRate || 'N/A'} | ${rm.errorRate} | ${change(sm.errorRate, rm.errorRate)} |
| Check Pass Rate (%) | ${sm.checkRate || 'N/A'} | ${rm.checkRate} | ${change(sm.checkRate, rm.checkRate)} |
`;
} else {
  retestSection = `
### Retest Results

> Retest not yet performed. After implementing the improvement, run \`node run-lab10.js retest\` and then \`node make-report.js\` again to populate this section.
`;
}

const md = `# DueDiss – Performance Analysis (Lab 10)

**Course:** SIA101 – Systems Integration and Architecture
**Lab:** Lab 10 (Group) – Performance and Stress Testing
**Application:** DueDiss
**Date:** ${env.testDate || new Date().toISOString()}

---

## 1. Testing Environment

| Property | Value |
|---|---|
| Operating System | ${env.os} |
| CPU | ${env.cpu} |
| RAM | ${env.ram} |
| Node.js | ${env.nodeVersion} |
| k6 Version | ${env.k6Version} |
| Express | ${env.expressVersion} |
| Mongoose | ${env.mongooseVersion} |
| MongoDB Atlas | ${env.mongoAtlas} |
| Git Commit | ${env.gitCommit} |

## 2. Tested Workflow

**"View Dashboard"** – the core logged-in experience:

1. \`GET /api/tasks\` – fetches active (pending) tasks; calls \`refreshOverdue()\` to check deadlines, then \`Task.find()\`.
2. \`GET /api/tasks/hall-of-shame\` – fetches overdue tasks + roast stats; also calls \`refreshOverdue()\`.
3. \`GET /api/tasks/badges\` – returns the 6 gamification badges.

Each request requires JWT authentication (\`authMiddleware\` → \`User.findById\`).

## 3. Performance Targets

| Metric | Target |
|---|---|
| Average Response Time | < 1000 ms |
| p95 Response Time | < 2000 ms |
| Error Rate | < 1% |
| Business Checks Pass Rate | > 99% |
| Expected Load | 10 virtual users |
| Recovery | Returns to baseline after stress |

## 4. Test Results

| Metric | Baseline (1 VU) | Load (10 VU) | Stress (20 VU) |
|---|---|---|---|
| Total Requests | ${m('baseline', 'totalRequests')} | ${m('load', 'totalRequests')} | ${m('stress', 'totalRequests')} |
| Successful Requests | ${m('baseline', 'successfulRequests')} | ${m('load', 'successfulRequests')} | ${m('stress', 'successfulRequests')} |
| Failed Requests | ${m('baseline', 'failedRequests')} | ${m('load', 'failedRequests')} | ${m('stress', 'failedRequests')} |
| Avg Response Time (ms) | ${m('baseline', 'avgMs')} | ${m('load', 'avgMs')} | ${m('stress', 'avgMs')} |
| Min Response Time (ms) | ${m('baseline', 'minMs')} | ${m('load', 'minMs')} | ${m('stress', 'minMs')} |
| Max Response Time (ms) | ${m('baseline', 'maxMs')} | ${m('load', 'maxMs')} | ${m('stress', 'maxMs')} |
| p50 Response Time (ms) | ${m('baseline', 'p50Ms')} | ${m('load', 'p50Ms')} | ${m('stress', 'p50Ms')} |
| p95 Response Time (ms) | ${m('baseline', 'p95Ms')} | ${m('load', 'p95Ms')} | ${m('stress', 'p95Ms')} |
| p99 Response Time (ms) | ${m('baseline', 'p99Ms')} | ${m('load', 'p99Ms')} | ${m('stress', 'p99Ms')} |
| Error Rate (%) | ${m('baseline', 'errorRate')} | ${m('load', 'errorRate')} | ${m('stress', 'errorRate')} |
| Check Pass Rate (%) | ${m('baseline', 'checkRate')} | ${m('load', 'checkRate')} | ${m('stress', 'checkRate')} |
| CPU Utilization (%) | ${v('baseline', 'cpuPct')} | ${v('load', 'cpuPct')} | ${v('stress', 'cpuPct')} |
| Memory Utilization (%) | ${v('baseline', 'ramPct')} | ${v('load', 'ramPct')} | ${v('stress', 'ramPct')} |
| Thresholds Passed | ${v('baseline', 'thresholdsPassed')} | ${v('load', 'thresholdsPassed')} | ${v('stress', 'thresholdsPassed')} |

## 5. Recovery Test

| Metric | Recovery (1 VU after cooldown) |
|---|---|
| Avg Response Time (ms) | ${recoveryAvg} |
| Recovered to baseline | ${recoveryOk} |

## 6. Performance Graphs

See \`tests/performance/evidence/graphs/\`:
- \`response-time.svg\` – average response times across conditions
- \`throughput.svg\` – requests per second across conditions
- \`error-rate.svg\` – error percentage across conditions
- \`report.html\` – combined visual report

## 7. Bottleneck Analysis

${bottleneckTable}

## 8. Improvement and Retest

${improvementSection}

${retestSection}

## 9. Analysis Questions

### A. Testing Environment and Design

**A1. Why did your group select the particular performance testing tool?**

We selected **Grafana k6** because:
- It is open-source and free, with no license restrictions for student projects.
- Test scripts are written in JavaScript, which matches our backend stack (Node.js/Express), so the whole team can read and modify the tests without learning a new language.
- k6 runs from the command line and outputs structured JSON, making it easy to automate the full test suite with a Node.js runner script and generate reports programmatically.
- It supports thresholds, checks and custom metrics out of the box, which lets us define pass/fail criteria directly in the script.
- It is lightweight and runs on a single machine without needing a distributed setup, which fits our local development environment.

**A2. How did your group determine the expected workload?**

DueDiss is a student project with a small user base (our class). We estimated that at peak usage (e.g., near a deadline), around 10 students might be checking their dashboards simultaneously. We set:
- **Baseline:** 1 VU (single user) to establish reference measurements.
- **Expected load:** 10 VUs to simulate realistic concurrent usage.
- **Stress:** 20 VUs (double the expected) to test behavior beyond normal conditions.

**A3. What makes your third workload condition a stress test rather than an ordinary load test?**

The stress test uses 20 virtual users, which is **double** our expected concurrent load of 10. This deliberately exceeds the anticipated operating condition to observe how the application degrades: whether response times spike, errors increase, or the system becomes unresponsive. A load test stays within expected limits; a stress test intentionally pushes past them.

**A4. What limitations exist in your testing environment?**

- **Single machine:** Both k6 and the backend run on the same laptop, so they compete for CPU and RAM. In production, the client load and server would be on separate machines.
- **MongoDB Atlas latency:** The database is hosted on Atlas (cloud), so every query adds network round-trip time that would not exist with a local database. This latency varies with internet connection quality.
- **No dedicated monitoring:** We used OS-level CPU/RAM sampling rather than APM tools like Datadog or New Relic. Database-level metrics (query times, connection pool usage) were not directly monitored.
- **Small dataset:** The test user has only ~10 tasks. Real-world performance with hundreds of tasks per user could differ.
- **Shared test user:** All VUs share one JWT token and one user's data, which means the refreshOverdue queries all hit the same user's tasks. In production, different users would query different subsets.

### B. Performance Analysis

**B5. How did response time change as workload increased?**

${baselineAvg !== 'N/A' && loadAvg !== 'N/A' && stressAvg !== 'N/A'
  ? `Response time increased with workload: baseline averaged ${baselineAvg} ms (1 VU), load averaged ${loadAvg} ms (10 VU), and stress averaged ${stressAvg} ms (20 VU). The increase from baseline to stress was ${((Number(stressAvg) / Number(baselineAvg) - 1) * 100).toFixed(0)}%.`
  : 'Analyze after running the tests – compare the Avg Response Time row across the three conditions in the results table above.'}

**B6. What differences were observed between average and p95 response times?**

${m('stress', 'avgMs') !== 'N/A' && m('stress', 'p95Ms') !== 'N/A'
  ? `Under stress, the average was ${m('stress', 'avgMs')} ms while p95 was ${m('stress', 'p95Ms')} ms. The p95 being higher than the average means that the slowest 5% of requests took significantly longer, indicating tail latency – likely caused by occasional garbage collection pauses, MongoDB connection pool contention, or the \`refreshOverdue\` query running in parallel across multiple VUs.`
  : 'Analyze after running the tests – compare the Avg and p95 rows in the results table.'}

**B7. How did throughput change across the three conditions?**

${tpVals[0] !== 'N/A' && tpVals[1] !== 'N/A' && tpVals[2] !== 'N/A'
  ? `Throughput was ${tpVals[0]} req/s at baseline, ${tpVals[1]} req/s at load, and ${tpVals[2]} req/s at stress. ${Number(tpVals[2]) > Number(tpVals[1]) ? 'Throughput continued to increase under stress, suggesting the server had not yet reached saturation.' : 'Throughput plateaued or declined under stress, suggesting the server was approaching saturation.'}`
  : 'Analyze after running the tests – see the throughput graph and calculate total requests / duration for each condition.'}

**B8. Did the application meet its defined performance requirements?**

${m('load', 'avgMs') !== 'N/A'
  ? `At expected load (10 VU): average response time was ${m('load', 'avgMs')} ms (target: < 1000 ms – ${Number(m('load', 'avgMs')) < 1000 ? '✅ PASSED' : '❌ FAILED'}), p95 was ${m('load', 'p95Ms')} ms (target: < 2000 ms – ${Number(m('load', 'p95Ms')) < 2000 ? '✅ PASSED' : '❌ FAILED'}), error rate was ${m('load', 'errorRate')}% (target: < 1% – ${Number(m('load', 'errorRate')) < 1 ? '✅ PASSED' : '❌ FAILED'}), check pass rate was ${m('load', 'checkRate')}% (target: > 99% – ${Number(m('load', 'checkRate')) > 99 ? '✅ PASSED' : '❌ FAILED'}).`
  : 'Analyze after running the tests – compare load test metrics against the targets in Section 3.'}

**B9. What happened to the application's error rate under stress?**

${m('stress', 'errorRate') !== 'N/A'
  ? `Under stress (20 VU), the error rate was ${m('stress', 'errorRate')}%. ${Number(m('stress', 'errorRate')) < 1 ? 'The application maintained reliability even under double the expected load.' : 'Some requests failed under stress, indicating the server struggled with the concurrent load.'}`
  : 'Analyze after running the tests – see the error rate column in the stress row.'}

**B10. Did the application recover after the stress test?**

${recoveryAvg !== 'N/A'
  ? `After a 30-second cooldown, the recovery test (1 VU) showed an average response time of ${recoveryAvg} ms compared to the baseline of ${baselineAvg} ms. Recovery status: **${recoveryOk}**. ${recoveryOk === 'Yes' ? 'The application returned to normal performance levels.' : 'Response times were still elevated, suggesting lingering resource contention.'}`
  : 'Analyze after running the tests – compare recovery average response time against the baseline.'}

### C. Systems Integration Analysis

**C11. Which integrated components contributed most significantly to the observed performance behavior?**

The main contributors are:
1. **MongoDB Atlas (database):** Every request queries the database at least twice (User.findById for JWT auth + the actual data query). The \`refreshOverdue\` function adds another query on \`/api/tasks\` and \`/api/tasks/hall-of-shame\`. Network latency to Atlas amplifies this.
2. **JWT Authentication Middleware:** Every request decodes the JWT and runs \`User.findById\`, adding a database round-trip before the controller even starts.
3. **Express.js request handling:** The server processes requests sequentially per connection, so under high concurrency, requests queue up.

**C12. How did middleware and external dependencies affect performance?**

- **authMiddleware:** Adds one \`User.findById\` database call per request. With 3 requests per dashboard view and 20 VUs, that is 60 concurrent User lookups per iteration.
- **refreshOverdue (taskService):** Called on \`GET /api/tasks\` and \`GET /api/tasks/hall-of-shame\`, it runs \`Task.find()\` and potentially \`Task.findOneAndUpdate()\` for each overdue task. Under concurrent load, multiple VUs may race to claim the same overdue tasks.
- **External APIs (Gemini, Giphy, ML):** These are NOT called during the tested workflow (dashboard viewing only), so they did not affect results. They would affect task-completion performance.

**C13. What evidence supports the suspected bottlenecks?**

${hasBottleneck
  ? `The ${((Number(stressAvg) / Number(loadAvg) - 1) * 100).toFixed(0)}% increase in response time from load to stress, combined with the \`refreshOverdue\` function being called twice per dashboard view, points to database query contention. The Task collection has only a single-field index on \`user\`, so the compound queries (\`{ user, status, isOverdue, deadline }\`) require a partial collection scan.`
  : 'Analyze after running the tests – compare load vs. stress response times. If stress is significantly higher, the bottleneck is likely in database queries (see the bottleneck analysis table above).'}

**C14. How did your application handle service failures or unexpected responses?**

The application uses try-catch blocks in every controller and returns structured JSON error responses (\`{ message, error }\`). The \`refreshOverdue\` function uses atomic \`findOneAndUpdate\` to prevent double-counting overdue tasks even under concurrent access. External API calls (Gemini, Giphy) use \`Promise.all\` with safe fallbacks (empty strings) so a failure in one does not crash the request.

**C15. Would adopting an alternative technology or integration approach potentially improve performance?**

Yes, several alternatives could help:
- **Redis caching:** Cache the badge list and user stats for a few seconds to avoid repeated database queries on every dashboard load.
- **Connection pooling tuning:** Mongoose's default connection pool may be too small for 20 concurrent connections to Atlas; increasing \`maxPoolSize\` could reduce connection wait times.
- **Local MongoDB:** Eliminating Atlas network latency would significantly reduce response times. For a production deployment serving a single institution, a local MongoDB instance would be faster.
- **Query optimization:** The compound indexes proposed in Section 8 would let MongoDB use index-covered queries instead of scanning.

### D. Continuous Improvement

**D16. What improvement did your group implement or propose?**

We propose adding **compound indexes** to the Task schema:
\`\`\`js
taskSchema.index({ user: 1, status: 1, deadline: 1 });
taskSchema.index({ user: 1, inHallOfShame: 1, deadline: -1 });
\`\`\`
These cover the two most frequent queries in the dashboard workflow: the \`refreshOverdue\` scan and the Hall of Shame lookup. See Section 8 for full details.

**D17. What evidence demonstrates that the improvement was effective, if retesting was performed?**

${hasRetest && tests.retest.metrics
  ? `The retest showed an average response time of ${tests.retest.metrics.avgMs} ms compared to ${m('stress', 'avgMs')} ms before the improvement – a ${m('stress', 'avgMs') !== 'N/A' ? ((1 - Number(tests.retest.metrics.avgMs) / Number(m('stress', 'avgMs'))) * 100).toFixed(1) : 'N/A'}% change. See the Retest Results table in Section 8.`
  : 'Retesting has not yet been performed. Run `node run-lab10.js retest` after adding the indexes and restarting the backend to populate this section.'}

**D18. What additional testing would be necessary before deploying the application in an actual organizational environment?**

1. **Endurance/soak testing:** Run the expected load for several hours to detect memory leaks or gradual performance degradation.
2. **Realistic dataset testing:** Test with hundreds of tasks per user and multiple distinct users to simulate real usage patterns.
3. **Network failure testing:** Simulate Atlas disconnections, slow network, and DNS failures to verify the application's error handling and reconnection logic.
4. **Security testing:** Verify that the JWT implementation, rate limiting, and input validation hold up under load (e.g., test with expired/invalid tokens under stress).
5. **Frontend performance testing:** Use Lighthouse or WebPageTest to measure the React frontend's rendering performance, bundle size, and time-to-interactive.
6. **External API resilience testing:** Test the Gemini, Giphy, and ML API integrations under load to ensure timeouts and fallbacks work correctly when these services are slow or unavailable.
7. **Database scaling testing:** Test with a larger Atlas tier or replica set to understand how performance scales with database resources.

## 10. Conclusion

This performance analysis tested the DueDiss "View Dashboard" workflow under three load conditions using Grafana k6. ${m('load', 'avgMs') !== 'N/A' ? `At expected load (10 VU), the average response time was ${m('load', 'avgMs')} ms ${Number(m('load', 'avgMs')) < 1000 ? '(within the 1000 ms target)' : '(above the 1000 ms target)'}. Under stress (20 VU), response time increased to ${m('stress', 'avgMs')} ms.` : 'Results will be populated after running the test suite.'} The primary bottleneck is database query efficiency, specifically the \`refreshOverdue\` function's repeated scans of the Task collection. The proposed compound indexes are expected to reduce this overhead. ${recoveryOk === 'Yes' ? 'The application demonstrated successful recovery after stress removal.' : recoveryOk === 'Partial' ? 'Recovery was partial, with response times remaining somewhat elevated.' : 'Recovery assessment will be available after running the tests.'}

**Limitations:** Single-machine testing (k6 and server share resources), shared test user (all VUs hit the same data), small dataset (10 tasks), and Atlas network latency variability.
`;

fs.writeFileSync(path.join(DOCS_DIR, 'performance-analysis.md'), md);
console.log('✅ docs/performance-analysis.md');

console.log('\n🎉 Report generation complete!\n');
