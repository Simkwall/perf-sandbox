// SMOKE: minimal load. Question: does the script work and is the server alive?
// Run on every PR/build, before heavier tests.
import { playerSession, defaultThresholds } from './lib/player.js';

export const options = {
  vus: 2,
  duration: '20s',
  thresholds: defaultThresholds,
};

export default playerSession;
