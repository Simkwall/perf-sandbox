// SPIKE: sudden jump with almost no ramp-up (patch day, event start, everyone
// logs in at once). Question: does the server survive a burst and recover?
import { playerSession, defaultThresholds } from './lib/player.js';

export const options = {
  stages: [
    { duration: '20s', target: 5 },   // quiet
    { duration: '5s', target: 150 },  // spike!
    { duration: '30s', target: 150 },
    { duration: '5s', target: 5 },    // back down
    { duration: '30s', target: 5 },   // did latency return to normal?
  ],
  thresholds: defaultThresholds,
};

export default playerSession;
