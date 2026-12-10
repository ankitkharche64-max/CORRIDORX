import WorkerImpl from 'maplibre-gl/dist/maplibre-gl-worker.mjs';

// Prevent Rollup tree-shaking of MapLibre worker entry when bundled by Vite
if (typeof self !== 'undefined' && !self.worker && typeof WorkerImpl === 'function') {
  self.worker = new WorkerImpl(self);
}
export default WorkerImpl;
