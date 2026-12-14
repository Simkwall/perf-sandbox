// One iteration = one short "player session".
// Every test type below reuses it; only the load PROFILE (options) differs.
import http from 'k6/http';
import { check, sleep, group } from 'k6';

export const BASE = __ENV.BASE_URL || 'http://127.0.0.1:8000';

// Thresholds = pass/fail criteria (our SLO). k6 exits with code 99 if broken,
// which is exactly what fails a CI build.
export const defaultThresholds = {
  http_req_failed: ['rate<0.01'],                    // < 1% errors
  'http_req_duration{name:lobby}': ['p(95)<150'],
  'http_req_duration{name:battle}': ['p(95)<300'],
  checks: ['rate>0.99'],
};

export function playerSession() {
  group('lobby', () => {
    const r = http.get(`${BASE}/lobby`, { tags: { name: 'lobby' } });
    check(r, { 'lobby 200': (x) => x.status === 200 });
  });

  sleep(0.5); // think time: a real player doesn't click non-stop

  group('battle', () => {
    const r = http.post(`${BASE}/battle/calc?ships=12`, null, { tags: { name: 'battle' } });
    check(r, { 'battle 200': (x) => x.status === 200 });
  });

  group('join', () => {
    const r = http.post(`${BASE}/match/join`, null, { tags: { name: 'join' } });
    check(r, { 'join 200': (x) => x.status === 200 });
  });

  sleep(0.5);
}
