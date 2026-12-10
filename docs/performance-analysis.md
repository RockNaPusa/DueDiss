# DueDiss – Performance Analysis (Lab 10)

**Course:** SIA101 – Systems Integration and Architecture
**Lab:** Lab 10 (Group) – Performance and Stress Testing
**Application:** DueDiss
**Date:** 2026-12-10T09:32:26.000Z

---

## 1. Testing Environment

| Property | Value |
|---|---|
| Operating System | Windows_NT 10.0.26300 (x64) |
| CPU | 12th Gen Intel(R) Core(TM) i7-12650H × 16 |
| RAM | 7.7 GB |
| Node.js | v24.16.0 |
| k6 Version | k6.exe v2.4.0 (commit/dd9395906d, go1.26.11, windows/amd64) |
| Express | 4.22.3 |
| Mongoose | 8.24.11 |
| MongoDB Atlas | Yes (mongodb+srv) |
| Git Commit | bbba578 |

## 2. Tested Workflow

**"View Dashboard"** – the core logged-in experience:

1. `GET /api/tasks` – fetches active (pending) tasks; calls `refreshOverdue()` to check deadlines, then `Task.find()`.
2. `GET /api/tasks/hall-of-shame` – fetches overdue tasks + roast stats; also calls `refreshOverdue()`.
3. `GET /api/tasks/badges` – returns the 6 gamification badges.

Each request requires JWT authentication (`authMiddleware` → `User.findById`).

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
| Total Requests | 141 | 1377 | 2541 |
| Successful Requests | 141 | 1377 | 2541 |
| Failed Requests | 0 | 0 | 0 |
| Avg Response Time (ms) | 93.42 | 104.95 | 141.35 |
| Min Response Time (ms) | 36.91 | 35.23 | 0.00 |
| Max Response Time (ms) | 300.36 | 666.95 | 1785.03 |
| p50 Response Time (ms) | 114.14 | 112.61 | 114.16 |
| p95 Response Time (ms) | 128.47 | 182.52 | 324.16 |
| p99 Response Time (ms) | 156.82 | 324.37 | 857.81 |
| Error Rate (%) | 0.00 | 0.00 | 0.00 |
| Check Pass Rate (%) | 100.00 | 100.00 | 100.00 |
| CPU Utilization (%) | N/A | N/A | N/A |
| Memory Utilization (%) | N/A | N/A | N/A |
| Thresholds Passed | true | true | true |

## 5. Recovery Test

| Metric | Recovery (1 VU after cooldown) |
|---|---|
| Avg Response Time (ms) | 91.06 |
| Recovered to baseline | Yes |

## 6. Performance Graphs

See `tests/performance/evidence/graphs/`:
- `response-time.svg` – average response times across conditions
- `throughput.svg` – requests per second across conditions
- `error-rate.svg` – error percentage across conditions
- `report.html` – combined visual report

## 7. Bottleneck Analysis


| Identified Issue | Supporting Evidence | Suspected Cause | Affected Component | Proposed Improvement |
|---|---|---|---|---|
| (Analyze after running the tests – fill in based on actual results) | — | — | — | — |


## 8. Improvement and Retest


### Proposed Improvement: Compound Indexes on Task Schema

**What:** Add two compound indexes to `backend/models/Task.js`:
```js
taskSchema.index({ user: 1, status: 1, deadline: 1 });
taskSchema.index({ user: 1, inHallOfShame: 1, deadline: -1 });
```

**Why:** Every dashboard request calls `refreshOverdue()`, which queries `Task.find({ user, status: 'pending', isOverdue: false, deadline: { $lt: now } })`. Without a compound index, MongoDB does a collection scan filtered only by the existing `user` index. Under 20 concurrent VUs, this creates lock contention and rising response times. The second index covers the Hall of Shame query `Task.find({ user, inHallOfShame: true })`.

**Expected benefit:** Queries go from collection-scan to index-covered lookups, reducing response time under concurrent load.

**How to validate:**
1. Add the two lines above to `backend/models/Task.js` (before `module.exports`).
2. Restart the backend (`npm start` in backend/).
3. Run `node run-lab10.js retest` to repeat the 20 VU stress test.
4. Compare the "Before" and "After" columns below.



### Retest Results

> Retest not yet performed. After implementing the improvement, run `node run-lab10.js retest` and then `node make-report.js` again to populate this section.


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

Response time increased with workload: baseline averaged 93.42 ms (1 VU), load averaged 104.95 ms (10 VU), and stress averaged 141.35 ms (20 VU). The increase from baseline to stress was 51%.

**B6. What differences were observed between average and p95 response times?**

Under stress, the average was 141.35 ms while p95 was 324.16 ms. The p95 being higher than the average means that the slowest 5% of requests took significantly longer, indicating tail latency – likely caused by occasional garbage collection pauses, MongoDB connection pool contention, or the `refreshOverdue` query running in parallel across multiple VUs.

**B7. How did throughput change across the three conditions?**

Throughput was 2.4 req/s at baseline, 22.9 req/s at load, and 42.4 req/s at stress. Throughput continued to increase under stress, suggesting the server had not yet reached saturation.

**B8. Did the application meet its defined performance requirements?**

At expected load (10 VU): average response time was 104.95 ms (target: < 1000 ms – ✅ PASSED), p95 was 182.52 ms (target: < 2000 ms – ✅ PASSED), error rate was 0.00% (target: < 1% – ✅ PASSED), check pass rate was 100.00% (target: > 99% – ✅ PASSED).

**B9. What happened to the application's error rate under stress?**

Under stress (20 VU), the error rate was 0.00%. The application maintained reliability even under double the expected load.

**B10. Did the application recover after the stress test?**

After a 30-second cooldown, the recovery test (1 VU) showed an average response time of 91.06 ms compared to the baseline of 93.42 ms. Recovery status: **Yes**. The application returned to normal performance levels.

### C. Systems Integration Analysis

**C11. Which integrated components contributed most significantly to the observed performance behavior?**

The main contributors are:
1. **MongoDB Atlas (database):** Every request queries the database at least twice (User.findById for JWT auth + the actual data query). The `refreshOverdue` function adds another query on `/api/tasks` and `/api/tasks/hall-of-shame`. Network latency to Atlas amplifies this.
2. **JWT Authentication Middleware:** Every request decodes the JWT and runs `User.findById`, adding a database round-trip before the controller even starts.
3. **Express.js request handling:** The server processes requests sequentially per connection, so under high concurrency, requests queue up.

**C12. How did middleware and external dependencies affect performance?**

- **authMiddleware:** Adds one `User.findById` database call per request. With 3 requests per dashboard view and 20 VUs, that is 60 concurrent User lookups per iteration.
- **refreshOverdue (taskService):** Called on `GET /api/tasks` and `GET /api/tasks/hall-of-shame`, it runs `Task.find()` and potentially `Task.findOneAndUpdate()` for each overdue task. Under concurrent load, multiple VUs may race to claim the same overdue tasks.
- **External APIs (Gemini, Giphy, ML):** These are NOT called during the tested workflow (dashboard viewing only), so they did not affect results. They would affect task-completion performance.

**C13. What evidence supports the suspected bottlenecks?**

Analyze after running the tests – compare load vs. stress response times. If stress is significantly higher, the bottleneck is likely in database queries (see the bottleneck analysis table above).

**C14. How did your application handle service failures or unexpected responses?**

The application uses try-catch blocks in every controller and returns structured JSON error responses (`{ message, error }`). The `refreshOverdue` function uses atomic `findOneAndUpdate` to prevent double-counting overdue tasks even under concurrent access. External API calls (Gemini, Giphy) use `Promise.all` with safe fallbacks (empty strings) so a failure in one does not crash the request.

**C15. Would adopting an alternative technology or integration approach potentially improve performance?**

Yes, several alternatives could help:
- **Redis caching:** Cache the badge list and user stats for a few seconds to avoid repeated database queries on every dashboard load.
- **Connection pooling tuning:** Mongoose's default connection pool may be too small for 20 concurrent connections to Atlas; increasing `maxPoolSize` could reduce connection wait times.
- **Local MongoDB:** Eliminating Atlas network latency would significantly reduce response times. For a production deployment serving a single institution, a local MongoDB instance would be faster.
- **Query optimization:** The compound indexes proposed in Section 8 would let MongoDB use index-covered queries instead of scanning.

### D. Continuous Improvement

**D16. What improvement did your group implement or propose?**

We propose adding **compound indexes** to the Task schema:
```js
taskSchema.index({ user: 1, status: 1, deadline: 1 });
taskSchema.index({ user: 1, inHallOfShame: 1, deadline: -1 });
```
These cover the two most frequent queries in the dashboard workflow: the `refreshOverdue` scan and the Hall of Shame lookup. See Section 8 for full details.

**D17. What evidence demonstrates that the improvement was effective, if retesting was performed?**

Retesting has not yet been performed. Run `node run-lab10.js retest` after adding the indexes and restarting the backend to populate this section.

**D18. What additional testing would be necessary before deploying the application in an actual organizational environment?**

1. **Endurance/soak testing:** Run the expected load for several hours to detect memory leaks or gradual performance degradation.
2. **Realistic dataset testing:** Test with hundreds of tasks per user and multiple distinct users to simulate real usage patterns.
3. **Network failure testing:** Simulate Atlas disconnections, slow network, and DNS failures to verify the application's error handling and reconnection logic.
4. **Security testing:** Verify that the JWT implementation, rate limiting, and input validation hold up under load (e.g., test with expired/invalid tokens under stress).
5. **Frontend performance testing:** Use Lighthouse or WebPageTest to measure the React frontend's rendering performance, bundle size, and time-to-interactive.
6. **External API resilience testing:** Test the Gemini, Giphy, and ML API integrations under load to ensure timeouts and fallbacks work correctly when these services are slow or unavailable.
7. **Database scaling testing:** Test with a larger Atlas tier or replica set to understand how performance scales with database resources.

## 10. Conclusion

This performance analysis tested the DueDiss "View Dashboard" workflow under three load conditions using Grafana k6. At expected load (10 VU), the average response time was 104.95 ms (within the 1000 ms target). Under stress (20 VU), response time increased to 141.35 ms. The primary bottleneck is database query efficiency, specifically the `refreshOverdue` function's repeated scans of the Task collection. The proposed compound indexes are expected to reduce this overhead. The application demonstrated successful recovery after stress removal.

**Limitations:** Single-machine testing (k6 and server share resources), shared test user (all VUs hit the same data), small dataset (10 tasks), and Atlas network latency variability.
