// Builds every posed hand and the boot off the main thread (handPoses.prewarmHands) and sends
// back their arrays.
import { buildAll } from './handPoses';

self.onmessage = () => {
  const { built, transfer } = buildAll();
  (self as unknown as Worker).postMessage(built, transfer);
};
