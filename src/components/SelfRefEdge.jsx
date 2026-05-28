import { useState, useCallback, useMemo } from 'react';
import { useInternalNode } from '@xyflow/react';
import { ensureTracerStyle, getPathLength, HOP_DURATION, TRACER_ACTIVE_COLOR, TRACER_DRAWN_COLOR } from '../utils/tracerStyle';

const GAP_BASE = 14;
const GAP_PER_INDEX = 12;
const CORNER_R = 8;
const ARROW_SIZE = 5;
const TERMINAL_ARROW_SIZE = 8;
const ARROW_SPACING = 40;
const DRAW_PHASE_MS = HOP_DURATION * 0.6; // 60% of hop is draw phase

// Compute evenly-spaced arrow positions along a polyline
function arrowsAlongPolyline(segments, spacing) {
  // Build cumulative lengths
  let totalLen = 0;
  const cumLens = [0];
  for (const seg of segments) {
    const dx = seg.x2 - seg.x1;
    const dy = seg.y2 - seg.y1;
    totalLen += Math.sqrt(dx * dx + dy * dy);
    cumLens.push(totalLen);
  }

  const arrows = [];
  if (totalLen < spacing) return arrows;

  const count = Math.max(1, Math.floor(totalLen / spacing));
  for (let i = 1; i <= count; i++) {
    const dist = (i / (count + 1)) * totalLen;
    // Find which segment this falls on
    for (let s = 0; s < segments.length; s++) {
      if (dist >= cumLens[s] && dist <= cumLens[s + 1]) {
        const segLen = cumLens[s + 1] - cumLens[s];
        if (segLen === 0) break;
        const t = (dist - cumLens[s]) / segLen;
        const seg = segments[s];
        const x = seg.x1 + (seg.x2 - seg.x1) * t;
        const y = seg.y1 + (seg.y2 - seg.y1) * t;
        const angle = Math.atan2(seg.y2 - seg.y1, seg.x2 - seg.x1) * (180 / Math.PI);
        arrows.push({ x, y, angle });
        break;
      }
    }
  }
  return arrows;
}

export default function SelfRefEdge({
  id,
  source,
  sourceX,
  sourceY,
  targetX,
  targetY,
  style = {},
  data,
}) {
  const [localDimmed, setLocalDimmed] = useState(false);
  const node = useInternalNode(source);

  const handleDoubleClick = useCallback((e) => {
    e.stopPropagation();
    if (data?.globalDimmed) {
      data.onToggleDim?.(id);
    } else {
      setLocalDimmed((prev) => !prev);
    }
  }, [id, data]);

  // Early return for removed edges
  if (data?.personEdgeAction === 'remove') return null;
  if (!node) return null;

  const selfRefIndex = data?.selfRefIndex || 0;
  const gap = GAP_BASE + selfRefIndex * GAP_PER_INDEX;
  const isFlipped = !!data?.sourceFlipped;

  // Node bounds in canvas space
  const nodeRight = node.internals.positionAbsolute.x + (node.measured?.width || 200);
  const nodeBottom = node.internals.positionAbsolute.y + (node.measured?.height || 100);
  const nodeTop = node.internals.positionAbsolute.y;

  const r = CORNER_R;
  const topY = nodeTop - gap;
  const rightX = nodeRight + gap;
  const bottomY = nodeBottom + gap;

  // Build SVG path with rounded corners
  // Normal: source(top) → up → right → down → target(bottom)
  // Flipped: source(bottom) → down → right → up → target(top)
  const path = isFlipped ? [
    `M ${sourceX} ${sourceY}`,
    `L ${sourceX} ${bottomY - r}`,
    `Q ${sourceX} ${bottomY} ${sourceX + r} ${bottomY}`,
    `L ${rightX - r} ${bottomY}`,
    `Q ${rightX} ${bottomY} ${rightX} ${bottomY - r}`,
    `L ${rightX} ${topY + r}`,
    `Q ${rightX} ${topY} ${rightX - r} ${topY}`,
    `L ${targetX + r} ${topY}`,
    `Q ${targetX} ${topY} ${targetX} ${topY + r}`,
    `L ${targetX} ${targetY}`,
  ].join(' ') : [
    `M ${sourceX} ${sourceY}`,
    `L ${sourceX} ${topY + r}`,
    `Q ${sourceX} ${topY} ${sourceX + r} ${topY}`,
    `L ${rightX - r} ${topY}`,
    `Q ${rightX} ${topY} ${rightX} ${topY + r}`,
    `L ${rightX} ${bottomY - r}`,
    `Q ${rightX} ${bottomY} ${rightX - r} ${bottomY}`,
    `L ${targetX + r} ${bottomY}`,
    `Q ${targetX} ${bottomY} ${targetX} ${bottomY - r}`,
    `L ${targetX} ${targetY}`,
  ].join(' ');

  // Memoize path length for draw-stroke animation
  const pathLength = useMemo(() => getPathLength(path), [path]);

  // Compute arrow positions along the straight segments (ignoring corners)
  const segments = isFlipped ? [
    { x1: sourceX, y1: sourceY, x2: sourceX, y2: bottomY - r },
    { x1: sourceX + r, y1: bottomY, x2: rightX - r, y2: bottomY },
    { x1: rightX, y1: bottomY - r, x2: rightX, y2: topY + r },
    { x1: rightX - r, y1: topY, x2: targetX + r, y2: topY },
    { x1: targetX, y1: topY + r, x2: targetX, y2: targetY },
  ] : [
    { x1: sourceX, y1: sourceY, x2: sourceX, y2: topY + r },
    { x1: sourceX + r, y1: topY, x2: rightX - r, y2: topY },
    { x1: rightX, y1: topY + r, x2: rightX, y2: bottomY - r },
    { x1: rightX - r, y1: bottomY, x2: targetX + r, y2: bottomY },
    { x1: targetX, y1: bottomY - r, x2: targetX, y2: targetY },
  ];
  const arrows = arrowsAlongPolyline(segments, ARROW_SPACING);

  // Terminal arrowhead at the target end
  const termAngle = isFlipped ? -90 : 90; // pointing into target handle
  const termX = targetX;
  const termY = targetY;

  // Tracer state
  const isTracerActive = !!data?.isTracerActive;
  const isTracerEdge = !!data?.isTracerEdge;
  const isDrawnEdge = !!data?.isDrawnEdge;
  const isInChain = !!data?.isInChain;

  // Dim logic: tracer > global > table/person/row > local
  let dimmed;
  if (isTracerActive) {
    dimmed = !isInChain;
  } else if (data?.globalDimmed) {
    dimmed = !data.restoredFromGlobal;
  } else if (data?.tableDimmed || data?.personEdgeAction === 'dim' || data?.rowDimmed) {
    dimmed = true;
  } else {
    dimmed = localDimmed;
  }

  const strokeColor = style.stroke || '#6b7280';

  const mergedStyle = {
    ...style,
    fill: 'none',
  };

  if (isTracerEdge) {
    // Active tracer level — electric blue draw-stroke with pulsing glow
    ensureTracerStyle();
    mergedStyle.stroke = TRACER_ACTIVE_COLOR;
    mergedStyle.strokeWidth = 4;
    mergedStyle.strokeDasharray = `${pathLength}`;
    mergedStyle.strokeDashoffset = pathLength;
    mergedStyle.animation = `draw-edge ${HOP_DURATION}ms ease-out forwards, pulse-glow 1.2s ease-in-out infinite`;
    mergedStyle.opacity = 1;
    mergedStyle.filter = 'drop-shadow(0 0 6px rgba(59, 130, 246, 0.8))';
    mergedStyle['--path-len'] = `${pathLength}`;
  } else if (isTracerActive && isDrawnEdge) {
    // Already drawn — hold solid in amber
    mergedStyle.stroke = TRACER_DRAWN_COLOR;
    mergedStyle.strokeWidth = 3;
    mergedStyle.opacity = 0.85;
    mergedStyle.filter = 'none';
    mergedStyle.animation = 'none';
  } else if (isTracerActive) {
    // Not drawn yet or not in chain — hidden
    mergedStyle.opacity = 0.06;
  } else {
    mergedStyle.opacity = dimmed ? 0.12 : 1;
  }

  const arrowColor = isTracerEdge ? TRACER_ACTIVE_COLOR : (isTracerActive && isDrawnEdge) ? TRACER_DRAWN_COLOR : strokeColor;
  const arrowOpacity = mergedStyle.opacity;

  // Arrowheads fade in after draw completes during tracer
  const arrowFadeStyle = isTracerEdge
    ? { opacity: 0, animation: `fade-in 0.3s ease-out ${DRAW_PHASE_MS}ms forwards` }
    : {};

  // Column name label along the right vertical segment
  const labelX = rightX + 4;
  const labelY = (topY + bottomY) / 2;
  const labelText = data?.sourceColumn || '';

  return (
    <g onDoubleClick={handleDoubleClick} style={{ cursor: 'pointer' }}>
      {/* Invisible wider path for click target */}
      <path d={path} fill="none" stroke="transparent" strokeWidth={20} />
      {/* Main path */}
      <path
        d={path}
        style={mergedStyle}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Repeating arrowheads along the path */}
      {arrows.map((a, i) => (
        <polygon
          key={i}
          points={`0,${-ARROW_SIZE} ${ARROW_SIZE * 2},0 0,${ARROW_SIZE}`}
          transform={`translate(${a.x}, ${a.y}) rotate(${a.angle})`}
          fill={arrowColor}
          opacity={arrowOpacity}
          style={arrowFadeStyle}
        />
      ))}
      {/* Terminal arrowhead at target */}
      <polygon
        points={`0,${-TERMINAL_ARROW_SIZE} ${TERMINAL_ARROW_SIZE * 2},0 0,${TERMINAL_ARROW_SIZE}`}
        transform={`translate(${termX}, ${termY}) rotate(${termAngle})`}
        fill={arrowColor}
        opacity={arrowOpacity}
        style={arrowFadeStyle}
      />
      {/* Column name label */}
      {labelText && (
        <text
          x={labelX}
          y={labelY}
          fill={isTracerEdge ? TRACER_ACTIVE_COLOR : (isTracerActive && isDrawnEdge) ? TRACER_DRAWN_COLOR : strokeColor}
          opacity={arrowOpacity}
          fontSize="10"
          fontFamily="monospace"
          dominantBaseline="middle"
          style={arrowFadeStyle}
        >
          {labelText}
        </text>
      )}
    </g>
  );
}
