// BREAKPOINT / CAPACITY: keep increasing the ARRIVAL RATE until it breaks.
// Question: where is the ceiling (max RPS within SLO) and where is the knee?
// Uses an OPEN model (ramping-arrival-rate): new requests arrive on schedule
// regardless of how slow the server is, so the server can't "slow down" the test.
// abortOnFail stops the test as soon as the SLO is broken: that point is the answer.
import http from 'k6/http';
import { check } from 'k6';
import { BASE } from './lib/player.js';

export const options = {
  scenarios: {
    battle: {
      executor: 'ramping-arrival-rate',
      startRate: 5,
      timeUnit: '1s',
      preAllocatedVUs: 50,
      maxVUs: 1000,
      // 5 -> MAX_RATE req/s. Upper bound must be well above the expected ceiling,
      // otherwise the test just ends "green" and the ceiling stays unknown.
      stages: [{ duration: '3m', target: Number(__ENV.MAX_RATE || 300) }],
    },
  },
  thresholds: {
    http_req_failed: [{ threshold: 'rate<0.01', abortOnFail: true }],
    http_req_duration: [{ threshold: 'p(95)<300', abortOnFail: true, delayAbortEval: '10s' }],
  },
};

export default function () {
  const r = http.post(`${BASE}/battle/calc?ships=12`, null, { tags: { name: 'battle' } });
  check(r, { 'battle 200': (x) => x.status === 200 });
}
