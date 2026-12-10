# DueDiss – Performance Testing (Lab 10)

## Quick Start

### Prerequisites
- **k6** installed → [https://grafana.com/docs/k6/latest/set-up/install-k6/](https://grafana.com/docs/k6/latest/set-up/install-k6/)
- **Node.js** 18+
- Backend running on `localhost:5000` with MongoDB connected

### Run the Full Test Suite

```powershell
# 1. Start the backend (separate terminal)
cd backend
npm start
# Wait for "MongoDB connected"

# 2. Run all tests (~5 minutes)
cd tests\performance
node run-lab10.js

# 3. Generate the report
node make-report.js
```

### Run a Retest (after improvement)

```powershell
node run-lab10.js retest
node make-report.js
```

## File Structure

```
tests/performance/
├── README.md              ← you are here
├── test-plan.md           ← test plan document
├── performance-test.js    ← k6 test script
├── run-lab10.js           ← automated test runner
├── make-report.js         ← report generator
├── results/               ← test output (auto-generated)
│   ├── results.json
│   ├── performance-summary.csv
│   └── *-results.txt
└── evidence/
    ├── screenshots/       ← put your screenshots here
    └── graphs/            ← SVG charts + report.html (auto-generated)

docs/
└── performance-analysis.md  ← full analysis document (auto-generated)
```

## What Gets Tested

The **"View Dashboard"** workflow (3 API calls per iteration):
1. `GET /api/tasks` – active tasks
2. `GET /api/tasks/hall-of-shame` – overdue tasks + stats
3. `GET /api/tasks/badges` – gamification badges

## Test Conditions

| Test | VUs | Duration |
|---|---|---|
| Smoke | 1 | 15s |
| Baseline | 1 | 60s |
| Load | 10 | 60s |
| Stress | 20 | 60s |
| Recovery | 1 | 30s (after 30s cooldown) |
