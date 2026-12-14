// STRESS: above normal load, in steps.
// Question: how does the server degrade, and does it recover when load drops?
import { playerSession, defaultThresholds } from './lib/player.js';

export const options = {
  stages: [
    { duration: '20s', target: 20 },
    { duration: '40s', target: 20 },  // normal
    { duration: '20s', target: 60 },
    { duration: '40s', target: 60 },  // 3x normal
    { duration: '20s', target: 100 },
    { duration: '40s', target: 100 }, // 5x normal
    { duration: '30s', target: 0 },   // recovery
  ],
  thresholds: defaultThresholds,
};

export default playerSession;
