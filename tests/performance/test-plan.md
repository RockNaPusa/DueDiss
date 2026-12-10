# DueDiss – Performance Test Plan (Lab 10)

**Course:** SIA101 – Systems Integration and Architecture  
**Lab:** Lab 10 (Group) – Performance and Stress Testing  
**Application:** DueDiss  

---

## 1. Objectives

- Verify that the DueDiss "View Dashboard" workflow meets defined response time, throughput, and reliability targets under expected and stressed conditions.
- Identify performance bottlenecks in the integrated backend (Express + MongoDB + JWT auth).
- Establish a baseline for future optimization and regression testing.

## 2. Tool Selection and Justification

| Criterion | Grafana k6 |
|---|---|
| License | Open-source (AGPL-3.0), free for local use |
| Script language | JavaScript (ES6 modules) – same as our Express backend |
| Execution | CLI-based, single binary, no JVM or GUI required |
| Output | Structured JSON + built-in summary with percentiles |
| Thresholds | Built-in pass/fail criteria in the script |
| Custom metrics | Trend, Counter, Rate, Gauge |
| CI integration | Exit code reflects threshold pass/fail |

**Why k6 over alternatives:**
- **vs. JMeter:** k6 scripts are code (version-controlled, reviewable), not XML GUI exports. Lighter footprint.
- **vs. Postman:** Postman's collection runner lacks true concurrent virtual users and threshold-based pass/fail.
- **vs. Artillery:** k6 has better built-in threshold support and a larger community.

## 3. Tested Workflow

**"View Dashboard"** – the primary logged-in user experience:

```
[Browser] → GET /api/tasks           → [authMiddleware → User.findById]
                                        → [refreshOverdue → Task.find + Task.findOneAndUpdate]
                                        → [Task.find → response]

[Browser] → GET /api/tasks/hall-of-shame → [authMiddleware → User.findById]
                                            → [refreshOverdue → Task.find + Task.findOneAndUpdate]
                                            → [Task.find(inHallOfShame) → response]

[Browser] → GET /api/tasks/badges     → [authMiddleware → User.findById]
                                        → [BADGES array → response]
```

### Dependencies

| Component | Role | Failure Impact |
|---|---|---|
| Express.js (port 5000) | HTTP server, routing, middleware | Total failure – no responses |
| MongoDB Atlas | Data storage for users and tasks | 500 errors on all data endpoints |
| JWT (jsonwebtoken) | Authentication | 401 on every protected route |
| authMiddleware | Token verification + User.findById | 401 if slow or fails |
| taskService.refreshOverdue | Deadline enforcement | Stale overdue status |

### Not Tested (out of scope)

- Gemini API, Giphy API, Cloudinary, ML API – not called during dashboard viewing
- Frontend (React/Vite) rendering performance
- Task creation, completion, or deletion flows

## 4. Performance Requirements

| Metric | Target | Rationale |
|---|---|---|
| Avg Response Time | < 1000 ms | Users expect sub-second page loads |
| p95 Response Time | < 2000 ms | 95% of requests should feel responsive |
| Error Rate | < 1% | Reliability for student-facing app |
| Check Pass Rate | > 99% | Business logic must remain correct under load |
| Recovery | Return to baseline within 30s | System must self-heal after stress |

## 5. Safety Conditions

- BASE_URL restricted to `localhost` or `127.0.0.1` (HTTP only)
- Maximum 20 virtual users (VU ceiling enforced in script)
- No calls to external APIs (Gemini, Giphy, Cloudinary, ML)
- Test user is a dedicated account (`perftest_k6@example.com`)
- Backend `.env` secrets are never logged or exposed

## 6. Test Execution Plan

| # | Test | VUs | Duration | Purpose | Pass Criteria |
|---|---|---|---|---|---|
| 1 | Smoke | 1 | 15s | Verify script works, endpoints respond correctly | All checks pass, no errors |
| 2 | Baseline | 1 | 60s | Establish single-user reference measurements | Thresholds met |
| 3 | Load | 10 | 60s | Simulate expected concurrent usage | Avg < 1000ms, p95 < 2000ms, errors < 1% |
| 4 | Stress | 20 | 60s | Push beyond expected load, observe degradation | Record behavior (may exceed thresholds) |
| 5 | Recovery | 1 | 30s (after 30s cooldown) | Verify system returns to normal | Avg within 1.5× baseline |

### Execution Commands

```powershell
# Terminal 1: Start backend
cd backend
npm start
# Wait for "MongoDB connected"

# Terminal 2: Run test suite
cd tests\performance
node run-lab10.js
# Takes ~5 minutes, ends with "DONE"

# Generate report
node make-report.js
```

## 7. Measurements Collected

| Category | Metrics |
|---|---|
| Response time | avg, min, max, p50, p95, p99 (milliseconds) |
| Throughput | total requests, requests/second |
| Errors | failed requests, HTTP error rate (%) |
| Business correctness | k6 checks pass rate (status codes, response structure) |
| Resource utilization | CPU % and RAM % (whole-machine, sampled every 1s) |
| Custom | workflow_duration (total time for all 3 requests) |

Metrics that cannot be collected (e.g., database query times, connection pool stats) are reported as "Not Available" or "Not Monitored."
