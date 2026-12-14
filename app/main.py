"""Toy "game backend" for performance testing practice.

Each endpoint models a different kind of server behaviour, so you can see
how it shows up under load:

- /ping          - almost free; measures pure framework + network overhead
- /lobby         - I/O-bound: waits 50 ms (like a DB or another service call)
- /battle/calc   - CPU-bound: real computation, saturates a CPU core (GIL!)
- /match/join    - leaks memory on purpose; shows up only in long (soak) tests
- /stats         - process RSS and leak size, to watch during a test
- /metrics       - Prometheus metrics (requests, latency, process memory/CPU)

With several workers (`uvicorn --workers N`) set PROMETHEUS_MULTIPROC_DIR to an
empty directory before starting, so /metrics aggregates all processes.
"""

import asyncio
import math
import os
import time

from contextlib import asynccontextmanager

import psutil
from fastapi import FastAPI, Request, Response
from prometheus_client import (
    CONTENT_TYPE_LATEST,
    CollectorRegistry,
    Counter,
    Gauge,
    Histogram,
    generate_latest,
    multiprocess,
)

MULTIPROC = bool(os.environ.get("PROMETHEUS_MULTIPROC_DIR"))

# Server-side RED metrics: the same questions k6 answers from outside,
# measured inside the server (no network, no generator overhead).
REQUESTS = Counter(
    "app_requests_total", "Requests handled", ["handler", "method", "status"]
)
LATENCY = Histogram(
    "app_request_duration_seconds",
    "Time spent inside the server per request",
    ["handler"],
    buckets=(0.005, 0.01, 0.015, 0.025, 0.05, 0.06, 0.075, 0.1, 0.15, 0.2, 0.3, 0.5, 1, 2.5, 5, 10),
)
IN_PROGRESS = Gauge(
    "app_requests_in_progress", "Requests being processed now",
    multiprocess_mode="livesum",
)
# Per-process resources (USE from the inside). `pid` label in multiprocess mode.
RSS = Gauge("app_process_rss_bytes", "Resident memory", multiprocess_mode="liveall")
CPU = Gauge("app_process_cpu_percent", "CPU usage, 100 = one full core",
            multiprocess_mode="liveall")
LEAK = Gauge("app_leak_bytes", "Size of the intentional leak", multiprocess_mode="liveall")


async def _sample_process():
    _process.cpu_percent()  # first call only sets the baseline
    while True:
        await asyncio.sleep(1)
        RSS.set(_process.memory_info().rss)
        CPU.set(_process.cpu_percent())
        LEAK.set(len(_leak) * 10_240)


@asynccontextmanager
async def lifespan(app: FastAPI):
    task = asyncio.create_task(_sample_process())
    yield
    task.cancel()
    if MULTIPROC:
        multiprocess.mark_process_dead(os.getpid())


app = FastAPI(title="perf-sandbox", lifespan=lifespan)


@app.middleware("http")
async def measure(request: Request, call_next):
    if request.url.path == "/metrics":
        return await call_next(request)
    IN_PROGRESS.inc()
    start = time.perf_counter()
    status = "500"
    try:
        response = await call_next(request)
        status = str(response.status_code)
        return response
    finally:
        route = request.scope.get("route")
        handler = route.path if route else "unknown"
        LATENCY.labels(handler).observe(time.perf_counter() - start)
        REQUESTS.labels(handler, request.method, status).inc()
        IN_PROGRESS.dec()

_process = psutil.Process(os.getpid())
_leak: list[bytes] = []  # grows forever: intentional memory leak
_started = time.time()


@app.get("/ping")
async def ping():
    return {"ok": True}


@app.get("/lobby")
async def lobby():
    # Non-blocking wait: the event loop serves other requests meanwhile.
    # Throughput here is limited by concurrency, not by CPU (Little's law).
    await asyncio.sleep(0.05)
    return {"players_online": 1234}


@app.post("/battle/calc")
def battle_calc(ships: int = 12):
    # Plain `def` -> FastAPI runs it in a thread pool (40 threads by default).
    # But it is pure Python CPU work, so the GIL lets only one thread compute
    # at a time: past a certain load, latency grows linearly with queue length.
    total = 0.0
    for i in range(ships * 2_000):  # ~15 ms per call on a laptop core
        total += math.sqrt(i) * math.sin(i)
    return {"ships": ships, "damage": round(total, 2)}


@app.post("/match/join")
async def match_join():
    _leak.append(b"x" * 10_240)  # 10 KB per call, never freed
    return {"queued": len(_leak)}


@app.get("/stats")
async def stats():
    return {
        "uptime_s": round(time.time() - _started, 1),
        "rss_mb": round(_process.memory_info().rss / 1024 / 1024, 1),
        "leak_items": len(_leak),
        "leak_mb": round(len(_leak) * 10_240 / 1024 / 1024, 1),
    }


@app.get("/metrics")
def metrics():
    if MULTIPROC:
        registry = CollectorRegistry()
        multiprocess.MultiProcessCollector(registry)
        data = generate_latest(registry)
    else:
        data = generate_latest()
    return Response(data, media_type=CONTENT_TYPE_LATEST)
