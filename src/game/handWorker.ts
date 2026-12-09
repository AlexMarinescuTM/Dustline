// Builds every posed hand and the boot off the main thread (handPoses.prewarmHands), sending back
// each one's arrays as soon as it is built.
import { buildEach } from './handPoses';

self.onmessage = () => {
  buildEach((part, transfer) => (self as unknown as Worker).postMessage(part, transfer));
};
