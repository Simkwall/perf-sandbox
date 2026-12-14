// LOAD (average load): expected normal traffic.
// Profile: ramp-up -> PLATEAU (steady state, this is where we measure) -> ramp-down.
// Question: does the server meet the SLO under normal load?
import { playerSession, defaultThresholds } from './lib/player.js';

export const options = {
  stages: [
    { duration: '30s', target: 20 }, // ramp-up (also warm-up)
    { duration: '2m', target: 20 },  // plateau
    { duration: '20s', target: 0 },  // ramp-down
  ],
  thresholds: defaultThresholds,
};

export default playerSession;
