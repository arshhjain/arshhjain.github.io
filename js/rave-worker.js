/* analyses a song off the main thread, so the page keeps moving while the engine works through it */
import { analyse } from "./rave-engine.js";
self.onmessage = (e) => {
  const { id, L, R } = e.data, A = analyse(L, R, (p) => self.postMessage({ id, p }));
  self.postMessage({ id, A }, Object.values(A).filter((v) => v.buffer).map((v) => v.buffer));
};
