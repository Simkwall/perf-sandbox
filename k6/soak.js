// SOAK / ENDURANCE: normal load for a long time (real projects: hours).
// Question: what breaks only with TIME? Memory leaks, growing queues,
// connection/file descriptor exhaustion, disk filling with logs.
// Watch /stats (rss_mb) in another terminal while this runs.
import { playerSession, defaultThresholds } from './lib/player.js';

export const options = {
  stages: [
    { duration: '30s', target: 20 },
    { duration: __ENV.SOAK || '10m', target: 20 }, // e.g. SOAK=1h
    { duration: '20s', target: 0 },
  ],
  thresholds: defaultThresholds,
};

export default playerSession;
