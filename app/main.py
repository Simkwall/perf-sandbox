"""Toy "game backend" for performance testing practice.

Each endpoint models a different kind of server behaviour, so you can see
how it shows up under load:

- /ping          - almost free; measures pure framework + network overhead
- /lobby         - I/O-bound: waits 50 ms (like a DB or another service call)
- /battle/calc   - CPU-bound: real computation, saturates a CPU core (GIL!)
- /match/join    - leaks memory on purpose; shows up only in long (soak) tests
- /stats         - process RSS and leak size, to watch during a test
"""

import asyncio
import math
import os
import time

import psutil
from fastapi import FastAPI

app = FastAPI(title="perf-sandbox")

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
