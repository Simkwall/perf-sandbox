// OPEN vs CLOSED workload model on the same endpoint, one after another.
//
// closed (constant-vus): 30 VUs loop "request -> wait for response -> repeat".
//   If the server slows down, VUs send fewer requests: the test quietly
//   reduces load and latency looks better than reality (coordinated omission).
//
// open (constant-arrival-rate): 150 req/s arrive no matter what.
//   If the server can't keep up, requests queue and latency explodes:
//   this is what real players do (they don't wait for each other).
//
// Compare http_reqs (rate) and p(95) per scenario in the summary.
import http from 'k6/http';
import { BASE } from './lib/player.js';

export const options = {
  scenarios: {
    closed: {
      executor: 'constant-vus',
      vus: 30,
      duration: '40s',
      tags: { model: 'closed' },
    },
    open: {
      executor: 'constant-arrival-rate',
      rate: 150, // above the server's capacity (~100-120 req/s on this laptop)
      timeUnit: '1s',
      duration: '40s',
      preAllocatedVUs: 50,
      maxVUs: 400,
      startTime: '45s', // after closed finishes
      tags: { model: 'open' },
    },
  },
  thresholds: {
    // dummy thresholds just to get per-scenario lines in the summary
    'http_req_duration{model:closed}': ['p(95)>=0'],
    'http_req_duration{model:open}': ['p(95)>=0'],
    'http_reqs{model:closed}': ['count>=0'],
    'http_reqs{model:open}': ['count>=0'],
  },
};

export default function () {
  http.post(`${BASE}/battle/calc?ships=12`);
}
