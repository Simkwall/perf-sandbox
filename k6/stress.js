// STRESS: above normal load, in steps.
// Question: how does the server degrade, and does it recover when load drops?
// Short ramps (10s) and long holds (2m) so every step is a clear plateau on the graphs.
import { playerSession, defaultThresholds } from './lib/player.js';

export const options = {
  stages: [
    { duration: '10s', target: 20 },
    { duration: '2m', target: 20 },    // normal
    { duration: '10s', target: 60 },
    { duration: '2m', target: 60 },    // 3x normal
    { duration: '10s', target: 100 },
    { duration: '2m', target: 100 },   // 5x normal
    { duration: '10s', target: 20 },
    { duration: '1m30s', target: 20 }, // back to normal: does latency recover?
    { duration: '10s', target: 0 },
  ],
  thresholds: defaultThresholds,
};

export default playerSession;
