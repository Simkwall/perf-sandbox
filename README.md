# perf-sandbox

A load-testing study of a small game-style backend in Python (FastAPI) with k6.
The goal is not the service itself but the questions a performance engineer gets asked:

1. **How much load does it hold, and what is the limit?**
2. **Does the test model change the answer?** (closed vs open workload)
3. **What only shows up over time?** (memory growth in long runs)

## Setup

| Endpoint | Behaviour | Models |
|---|---|---|
| `GET /lobby` | async wait 50 ms | I/O-bound request: waiting does not block other requests |
| `POST /battle/calc` | pure Python CPU work, ~15 ms | CPU-bound request: competes for the GIL |
| `POST /match/join` | keeps 10 KB per call (planted leak) | a leak that only long runs reveal |
| `GET /stats` | uptime, RSS, leak size | server-side view during a test |
| `GET /ping` | returns immediately | framework overhead |

The player scenario (`k6/lib/player.js`) is lobby → battle → match join with think time,
tagged per request so each endpoint gets its own thresholds (SLO): error rate < 1%,
`lobby` p95 < 150 ms, `battle` p95 < 300 ms, checks > 99%.

**Caveat:** server and load generator run on the same Windows laptop (i5-13450HX, 16 threads),
so k6 competes with the server for CPU. Absolute numbers are indicative; the comparisons
between runs on the same machine are what matter.

## Findings

### 1. Capacity: one process stops at ~110-120 req/s

`breakpoint.js` (open model, `ramping-arrival-rate` 5 → 300 req/s on `/battle/calc`,
abort on SLO breach): the p95 < 300 ms threshold broke after ~70 s at ~120 req/s offered.
0 errors: the server did not fail, it queued. Latency grew because requests waited
for CPU, not because they failed.

Hypothesis: the handler is a plain `def`, so FastAPI runs it in a thread pool, but pure Python
CPU work serializes on the GIL. Adding threads does not add throughput; adding processes should.

Check: `uvicorn --workers 4`, ramp to 600 req/s. **Did not break**: 0 errors, median 9 ms,
p95 175 ms. The ceiling moved from ~120 to at least 600 req/s.

### 2. A closed-model test hides overload

`open-vs-closed.js`, same endpoint, one process:

| model | load | throughput | p95 | max | dropped |
|---|---|---|---|---|---|
| closed, 30 VUs | whatever the server allows | ~110 req/s | 354 ms | 0.8 s | 0 |
| open, 150 req/s | fixed | capped by server | 8.6 s | 26.8 s | 1139 |

In the closed model each virtual user waits for its response before sending the next one,
so a slow server automatically receives less load and the result looks acceptable.
Real players do not wait for each other: with arrivals fixed above capacity (open model)
the queue grows every second and p95 jumps from 0.35 s to 8.6 s.
**Capacity and SLO checks should use an open model.**

### 3. A leak shows up only in a soak test

Under constant load (`soak.js`, 20 VUs), RSS from `/stats` grew linearly with no plateau,
in step with the leak size. Normal growth (caches, pools) levels off; a leak keeps
growing at a rate proportional to traffic. Short load tests stay green.

### 4. Methodology: a green breakpoint is not proof

The 4-worker run passed with overall p95 175 ms, but that p95 covers the whole ramp.
The last 30 s (500-600 req/s) are only ~30% of all requests, so the calm start dilutes the tail.
"Holds 600 req/s" has to be confirmed with latency over time and a plateau test
(`constant-arrival-rate` at the target rate).

### 5. Stress in steps: throughput depends on the request mix

`k6/stress.js`, one process, closed model: 20 → 60 → 100 VUs (2 min each), then back to 20.
One player session = `/lobby` + `/battle/calc` + `/match/join` with ~1 s of think time.

![Stress run, one server process](docs/img/stress-1-process.png)

| VUs | Total RPS | battle p95 (k6) | CPU of the process |
|---|---|---|---|
| 20 | ~50 | ~0.18 s | ~15% |
| 60 | ~115 | ~0.56 s | ~50% |
| 100 | ~157 | ~0.85-0.95 s | up to ~86% |
| back to 20 | ~49 | ~0.2 s | ~11% |

- No HTTP errors at any step, but the battle SLO (p95 < 300 ms) already breaks at 60 VUs.
  The test fails on thresholds, not on errors.
- RPS grows slower than VUs: from 60 VUs on requests queue, so each iteration gets longer
  and the closed model slows its own load down.
- 157 req/s is not above the ~120 req/s ceiling from finding 1: that ceiling is for `/battle/calc` only.
  Here only one request in three is a battle (~52 battle/s). A capacity number means nothing
  without the request mix.
- Latency grows long before 100% CPU: `battle_calc` is a sync handler, requests wait for the GIL,
  including the cheap `/lobby`.
- The process uses about one core, but the per-core host graph shows the load spread over all
  cores: Windows moves the thread between cores. Look at CPU per process, not only per core.
- After the load drops back to 20 VUs, latency recovers within ~30 s.

## Open questions and next steps

- 4 processes gave **more than 4x** the throughput of one. Not explained yet: GIL contention
  between thread-pool threads in a single process is the main suspect. Next: per-core CPU
  (`mpstat -P ALL 1`) for 1 vs 4 workers.
- Soak: a latency hump at minutes 4-6, then stable. Needs a repeat run and host metrics
  to tell server, generator or OS apart.
- Run the generator on a separate machine; collect host metrics (Prometheus, node_exporter, Grafana).
- Regression check in CI: pytest reads the k6 summary and compares p95 and throughput
  against a stored baseline, with a tolerance above run-to-run noise.

## Test types

| Script | Type | Question it answers |
|---|---|---|
| `smoke.js` | smoke | does the script work, is the server alive? |
| `load.js` | average load | does it meet the SLO under normal traffic (measured on the plateau)? |
| `stress.js` | stress | how does it degrade above normal, does it recover? |
| `spike.js` | spike | does it survive a sudden burst? |
| `soak.js` | soak / endurance | what breaks with time (memory, queues, descriptors)? `-e SOAK=1h` |
| `breakpoint.js` | breakpoint / capacity | where is the ceiling? Open model, aborts when the SLO breaks |
| `open-vs-closed.js` | model comparison | why closed-model tests hide overload |

A broken threshold makes k6 exit with code 99, which fails a CI build.

## Run

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --log-level warning
```

In a second terminal:

```powershell
k6 run k6/smoke.js
k6 run -e MAX_RATE=600 k6/breakpoint.js
```

### Metrics in Grafana (Grafana Cloud)

- The app exposes Prometheus metrics at `/metrics`: server-side RPS, errors and latency per handler,
  requests in progress, RSS and CPU per process. With `--workers N` set `PROMETHEUS_MULTIPROC_DIR`
  to an empty directory so all processes are aggregated.
- Grafana Alloy scrapes `/metrics` and Windows host metrics (CPU per core, memory) every 5 s
  and remote-writes them to Grafana Cloud.
- `run-k6.ps1` runs a k6 script with Prometheus remote write (credentials from `.env`, not in git).
  Trends are sent as native histograms, so p95/p99 are computed per time window, not since test start.
  Each run gets a `testid` label.
- Dashboard: `grafana/perf-sandbox-dashboard.json` (k6 outside, server inside, host).

```powershell
.\run-k6.ps1 k6/stress.js
```

`BASE_URL` overrides the target: `k6 run -e BASE_URL=http://host:8000 k6/load.js`.
Live dashboard: set `K6_WEB_DASHBOARD=true` and open http://127.0.0.1:5665.
