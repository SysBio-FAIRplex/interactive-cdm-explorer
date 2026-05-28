// Shared constants and utilities for the connection tracer animation

export const HOP_DURATION = 2500;   // ms per level: 3s draw + 2s hold
export const HOLD_DURATION = 1500;  // ms to hold all chain edges visible before auto-cancel

export const TRACER_ACTIVE_COLOR = '#3b82f6';  // electric blue — active level
export const TRACER_DRAWN_COLOR = '#f59e0b';   // amber — completed levels

// Idempotent CSS keyframe injection
let _styleInjected = false;
export function ensureTracerStyle() {
  if (_styleInjected) return;
  _styleInjected = true;
  const style = document.createElement('style');
  style.textContent = `
    @keyframes draw-edge {
      0%   { stroke-dashoffset: var(--path-len); opacity: 0.7; }
      60%  { stroke-dashoffset: 0; opacity: 1; }
      100% { stroke-dashoffset: 0; opacity: 1; }
    }
    @keyframes fade-in {
      from { opacity: 0; }
      to   { opacity: 1; }
    }
    @keyframes pulse-glow {
      0%, 100% { filter: drop-shadow(0 0 6px rgba(59, 130, 246, 0.8)); }
      50%      { filter: drop-shadow(0 0 14px rgba(59, 130, 246, 1)); }
    }
  `;
  document.head.appendChild(style);
}

// SVG path length measurement using a reusable temp element
let _measurePath = null;
export function getPathLength(d) {
  if (!_measurePath) {
    _measurePath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  }
  _measurePath.setAttribute('d', d);
  return _measurePath.getTotalLength();
}
