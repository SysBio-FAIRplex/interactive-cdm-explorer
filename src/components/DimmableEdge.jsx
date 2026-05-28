import { useState, useCallback, useMemo } from 'react';
import { BaseEdge, EdgeLabelRenderer } from '@xyflow/react';
import { ensureTracerStyle, getPathLength, HOP_DURATION, TRACER_ACTIVE_COLOR, TRACER_DRAWN_COLOR } from '../utils/tracerStyle';

// Per-source-table lateral offset so edges from different tables
// never overlap along shared corridors.
const LANE_SPACING = 4;
const _laneCache = {};
function tableLaneOffset(tableName) {
  if (_laneCache[tableName] !== undefined) return _laneCache[tableName];
  let hash = 0;
  for (let i = 0; i < tableName.length; i++) {
    hash = ((hash << 5) - hash + tableName.charCodeAt(i)) | 0;
  }
  _laneCache[tableName] = (((hash % 7) + 7) % 7 - 3) * LANE_SPACING;
  return _laneCache[tableName];
}

const DEFAULT_MAX_STEM = 40;
const BORDER_RADIUS = 12;

/**
 * Build a step path with capped stem lengths.
 * Source exits from top, target enters from bottom.
 * Stems are clamped to maxStemSource / maxStemTarget — edges MUST pivot at that distance.
 * Middle routing is a simple 5-segment step path through the midpoint.
 */
function buildCappedStepPath(sx, sy, tx, ty, maxStemSource, maxStemTarget, srcFlipped, tgtFlipped) {
  const r = BORDER_RADIUS;

  // Stem endpoints: default source goes UP (-1), target goes DOWN (+1); flipped reverses
  const srcDir = srcFlipped ? 1 : -1;
  const tgtDir = tgtFlipped ? -1 : 1;
  const stemSrcY = sy + srcDir * maxStemSource;
  const stemTgtY = ty + tgtDir * maxStemTarget;

  // Midpoint X for the horizontal-vertical-horizontal routing
  const midX = (sx + tx) / 2;

  // Degenerate case: source and target nearly aligned vertically
  if (Math.abs(sx - tx) < 1) {
    return {
      path: `M ${sx} ${sy} L ${sx} ${stemSrcY} L ${tx} ${stemTgtY} L ${tx} ${ty}`,
      labelX: sx,
      labelY: (stemSrcY + stemTgtY) / 2,
    };
  }

  const dx = tx - sx;
  const signX = dx > 0 ? 1 : -1;

  // Clamp radius to half the available space in each dimension
  const rX = Math.min(r, Math.abs(dx) / 2, Math.abs(midX - sx), Math.abs(midX - tx));
  const rSrc = Math.min(r, maxStemSource / 2);
  const rTgt = Math.min(r, maxStemTarget / 2);
  const rMid = Math.min(r, Math.abs(stemSrcY - stemTgtY) / 2);

  // Stem corner direction: arc bends back toward the node
  const rSrcSign = srcDir; // +1 when flipped (stem goes down), -1 normal (stem goes up)
  const rTgtSign = tgtDir; // +1 normal (stem goes down), -1 when flipped (stem goes up)

  // Build 5-segment step path with rounded corners
  const path = [
    `M ${sx} ${sy}`,
    // Source stem
    `L ${sx} ${stemSrcY - rSrcSign * rSrc}`,
    `Q ${sx} ${stemSrcY} ${sx + signX * rX} ${stemSrcY}`,
    // Horizontal to midX
    `L ${midX - signX * rX} ${stemSrcY}`,
    `Q ${midX} ${stemSrcY} ${midX} ${stemSrcY + (stemTgtY > stemSrcY ? rMid : -rMid)}`,
    // Vertical at midX
    `L ${midX} ${stemTgtY - (stemTgtY > stemSrcY ? rMid : -rMid)}`,
    `Q ${midX} ${stemTgtY} ${midX + signX * rX} ${stemTgtY}`,
    // Horizontal to target X
    `L ${tx - signX * rX} ${stemTgtY}`,
    `Q ${tx} ${stemTgtY} ${tx} ${stemTgtY + rTgtSign * rTgt}`,
    // Target stem
    `L ${tx} ${ty}`,
  ].join(' ');

  return {
    path,
    labelX: midX,
    labelY: (stemSrcY + stemTgtY) / 2,
  };
}

export default function DimmableEdge({
  id,
  source,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  style = {},
  data,
}) {
  // Local dim state — only used when NOT in global-dim mode
  const [localDimmed, setLocalDimmed] = useState(false);

  // Per-table max stem lengths from edge data
  const maxStemSource = data?.sourceStemLength || DEFAULT_MAX_STEM;
  const maxStemTarget = data?.targetStemLength || DEFAULT_MAX_STEM;
  const srcFlipped = !!data?.sourceFlipped;
  const tgtFlipped = !!data?.targetFlipped;

  // Apply per-source-table lateral offset to separate overlapping edges
  const laneOffset = tableLaneOffset(source);
  const offsetSourceX = sourceX + laneOffset;
  const offsetTargetX = targetX + laneOffset;

  const { path: edgePath, labelX, labelY } = useMemo(() =>
    buildCappedStepPath(offsetSourceX, sourceY, offsetTargetX, targetY, maxStemSource, maxStemTarget, srcFlipped, tgtFlipped),
    [offsetSourceX, sourceY, offsetTargetX, targetY, maxStemSource, maxStemTarget, srcFlipped, tgtFlipped]
  );

  // Memoize path length for draw-stroke animation
  const pathLength = useMemo(() => getPathLength(edgePath), [edgePath]);

  const handleDoubleClick = useCallback((e) => {
    e.stopPropagation();
    if (data?.globalDimmed) {
      // In global-dim mode, toggle via the shared callback
      data.onToggleDim?.(id);
    } else {
      setLocalDimmed((prev) => !prev);
    }
  }, [id, data]);

  const hasGradient = data?.gradientSource && data?.gradientTarget;
  const gradientId = hasGradient ? `grad-${id}` : null;

  // Determine gradient direction based on relative positions
  const gradientCoords = useMemo(() => {
    if (!hasGradient) return null;
    // Gradient flows from source to target
    if (Math.abs(offsetSourceX - offsetTargetX) >= Math.abs(sourceY - targetY)) {
      // Mostly horizontal
      return offsetSourceX <= offsetTargetX
        ? { x1: '0%', y1: '0%', x2: '100%', y2: '0%' }
        : { x1: '100%', y1: '0%', x2: '0%', y2: '0%' };
    }
    // Mostly vertical
    return sourceY <= targetY
      ? { x1: '0%', y1: '0%', x2: '0%', y2: '100%' }
      : { x1: '0%', y1: '100%', x2: '0%', y2: '0%' };
  }, [hasGradient, offsetSourceX, sourceY, offsetTargetX, targetY]);

  // Early return: don't render removed edges at all
  if (data?.personEdgeAction === 'remove') return null;

  // Tracer state
  const isTracerActive = !!data?.isTracerActive;
  const isTracerEdge = !!data?.isTracerEdge;
  const isDrawnEdge = !!data?.isDrawnEdge;
  const isInChain = !!data?.isInChain;

  // Resolve dimmed state: tracer > global > table/person/row > local
  let dimmed;
  if (isTracerActive) {
    // During trace: non-chain edges are heavily dimmed
    dimmed = !isInChain;
  } else if (data?.globalDimmed) {
    dimmed = !data.restoredFromGlobal; // dimmed unless explicitly restored
  } else if (data?.tableDimmed || data?.personEdgeAction === 'dim' || data?.rowDimmed) {
    dimmed = true;
  } else {
    dimmed = localDimmed;
  }

  // Build final style
  const mergedStyle = { ...style };

  if (isTracerEdge) {
    // Active hop — electric blue, thicker, pulsing draw-stroke.
    ensureTracerStyle();
    mergedStyle.stroke = TRACER_ACTIVE_COLOR;
    mergedStyle.strokeWidth = 6;
    mergedStyle.strokeDasharray = `${pathLength}`;
    mergedStyle.strokeDashoffset = pathLength;
    mergedStyle.animation = `draw-edge ${HOP_DURATION}ms ease-out forwards, pulse-glow 1.2s ease-in-out infinite`;
    mergedStyle.opacity = 1;
    mergedStyle.filter = 'drop-shadow(0 0 6px rgba(59, 130, 246, 0.8))';
    mergedStyle.transition = 'none';
    mergedStyle['--path-len'] = `${pathLength}`;
  } else if (isTracerActive && isDrawnEdge) {
    // Already drawn — keep native color, dim to ~35% so the active hop reads.
    // Stroke/gradient is applied by the default path below (no override here).
    mergedStyle.opacity = 0.35;
    mergedStyle.filter = 'none';
    mergedStyle.animation = 'none';
    mergedStyle.transition = 'opacity 0.3s ease';
  } else if (isTracerActive) {
    // Not in chain — completely invisible during a trace
    mergedStyle.opacity = 0;
    mergedStyle.transition = 'opacity 0.15s ease';
  } else {
    // Normal dim logic
    mergedStyle.opacity = dimmed ? 0.12 : 1;
    mergedStyle.transition = 'opacity 0.2s ease';
    mergedStyle.animation = 'none';
  }

  // Bundle: when this edge represents N collapsed edges (same src→tgt row),
  // thicken stroke and render an ×N badge at the path midpoint.
  const bundleCount = Number(data?.bundleCount) || 1;
  if (bundleCount > 1) {
    const baseW = Number(mergedStyle.strokeWidth) || Number(style?.strokeWidth) || 2.5;
    mergedStyle.strokeWidth = baseW + Math.min(bundleCount, 12) * 0.4;
  }

  if (hasGradient && !isTracerEdge) {
    mergedStyle.stroke = `url(#${gradientId})`;
  }

  // Arrow color matches edge stroke
  const arrowStroke = isTracerEdge ? TRACER_ACTIVE_COLOR : (mergedStyle.stroke || style.stroke || '#6b7280');
  const arrowMarkerId = `arrow-${id}`;

  return (
    <g onDoubleClick={handleDoubleClick} style={{ cursor: 'pointer' }}>
      <defs>
        {hasGradient && (
          <linearGradient id={gradientId} {...gradientCoords}>
            <stop offset="0%" stopColor={data.gradientSource} />
            <stop offset="100%" stopColor={data.gradientTarget} />
          </linearGradient>
        )}
        <marker
          id={arrowMarkerId}
          markerWidth="12"
          markerHeight="12"
          refX="10"
          refY="6"
          orient="auto"
          markerUnits="userSpaceOnUse"
        >
          <path d="M 0 0 L 12 6 L 0 12 z" fill={arrowStroke} opacity={mergedStyle.opacity} />
        </marker>
        {/* Hidden copy of the edge path so chevrons can ride it via textPath */}
        <path id={`chev-path-${id}`} d={edgePath} fill="none" stroke="none" />
      </defs>
      {/* Invisible wider path for easier click target */}
      <path
        d={edgePath}
        fill="none"
        stroke="transparent"
        strokeWidth={20}
      />
      <BaseEdge
        id={id}
        path={edgePath}
        style={mergedStyle}
        markerEnd={`url(#${arrowMarkerId})`}
      />
      {/* Directional chevrons riding the edge path. Three improvements over
          v1: (1) dominant-baseline=middle puts the glyph's visual centroid ON
          the path instead of below it; (2) larger glyph (20px) with white
          paint-order stroke for legibility against the edge stroke; (3) two
          chevrons at startOffset 35% and 65% so the path's MIDDLE region is
          always populated regardless of bend layout. textAnchor=middle on
          each lets each glyph center itself at its offset. */}
      {[
        { off: "35%", key: "a" },
        { off: "65%", key: "b" },
      ].map(({ off, key }) => (
        <text
          key={key}
          style={{
            fontSize: '42px',
            fontWeight: 900,
            fill: arrowStroke,
            opacity: mergedStyle.opacity * 0.9,
            pointerEvents: 'none',
            userSelect: 'none',
            paintOrder: 'stroke',
            stroke: 'white',
            strokeWidth: '5px',
            strokeLinejoin: 'round',
          }}
          dominantBaseline="middle"
        >
          <textPath
            href={`#chev-path-${id}`}
            startOffset={off}
            textAnchor="middle"
            method="align"
            spacing="auto"
          >
            ›
          </textPath>
        </text>
      ))}
      {bundleCount > 1 && !isTracerActive && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              pointerEvents: 'none',
              opacity: dimmed ? 0.35 : 1,
              transition: 'opacity 0.2s ease',
            }}
            className="nodrag nopan"
          >
            <div
              className="bg-white border border-gray-300 rounded-full px-1.5 font-mono font-bold text-gray-700 shadow-sm"
              style={{ fontSize: '10px', lineHeight: 1.4 }}
              title={`${bundleCount} edges collapsed into this bundle`}
            >
              ×{bundleCount}
            </div>
          </div>
        </EdgeLabelRenderer>
      )}
    </g>
  );
}
