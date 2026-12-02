import type { GraphCommitRow } from "@/types/ipc";

const LANE_WIDTH = 14;
const ROW_HEIGHT = 30;
const PAD_X = 10;

function laneColor(idx: number): string {
  return `var(--lane-${idx % 6})`;
}

function laneX(col: number): number {
  return PAD_X + col * LANE_WIDTH;
}

interface RailGraphSvgProps {
  row: GraphCommitRow;
  isHead: boolean;
  maxLanes: number;
}

export function RailGraphSvg({ row, isHead, maxLanes }: RailGraphSvgProps) {
  const width = Math.max(maxLanes, row.laneCount, 1) * LANE_WIDTH + PAD_X * 2;
  const midY = ROW_HEIGHT / 2;
  const cx = laneX(row.col);
  const nodeColor = laneColor(row.colorIdx);
  const isMerge = row.parents.length > 1;

  return (
    <svg
      width={width}
      height={ROW_HEIGHT}
      viewBox={`0 0 ${width} ${ROW_HEIGHT}`}
      className="shrink-0 overflow-visible"
      aria-hidden="true"
    >
      {/* Incoming vertical rails (top -> midY) for non-converging lanes */}
      {row.incomingLanes.map((lane) => {
        const isConverging = row.convergingEdges.some((e) => e.fromCol === lane.col);
        if (isConverging) {
          return null;
        }
        const x = laneX(lane.col);
        return (
          <line
            key={`in-${lane.col}`}
            x1={x}
            y1={0}
            x2={x}
            y2={midY}
            stroke={laneColor(lane.colorIdx)}
            strokeWidth="1.75"
          />
        );
      })}

      {/* Converging edges (top -> node cx, midY) */}
      {row.convergingEdges.map((edge, idx) => {
        const x1 = laneX(edge.fromCol);
        const x2 = laneX(edge.toCol);
        const d = `M ${x1} 0 C ${x1} ${midY * 0.65}, ${x2} ${midY * 0.35}, ${x2} ${midY}`;
        return (
          <path
            key={`conv-${idx}`}
            d={d}
            fill="none"
            stroke={laneColor(edge.colorIdx)}
            strokeWidth="1.75"
          />
        );
      })}

      {/* Outgoing vertical pass-through rails (midY -> bottom) */}
      {row.outgoingLanes.map((lane) => {
        const hasEdgeFromHere = row.outgoingEdges.some((e) => e.toCol === lane.col);
        const isSelfStraight = lane.col === row.col && hasEdgeFromHere;
        if (isSelfStraight || row.outgoingEdges.some((e) => e.isMerge && e.toCol === lane.col)) {
          // Drawn via outgoingEdges below if edge targets it; wait - pass-throughs that ALSO receive a merge still need top->bottom
        }
        const isNewlySpawned =
          row.outgoingEdges.some((e) => e.toCol === lane.col) &&
          !row.incomingLanes.some((l) => l.col === lane.col) &&
          lane.col !== row.col;
        if (isNewlySpawned) {
          return null;
        }
        if (lane.col === row.col && !row.outgoingEdges.some((e) => e.toCol === lane.col)) {
          return null;
        }
        const x = laneX(lane.col);
        return (
          <line
            key={`out-${lane.col}`}
            x1={x}
            y1={midY}
            x2={x}
            y2={ROW_HEIGHT}
            stroke={laneColor(lane.colorIdx)}
            strokeWidth="1.75"
          />
        );
      })}

      {/* Outgoing edges from this commit node (midY -> bottom) */}
      {row.outgoingEdges.map((edge, idx) => {
        const x1 = laneX(edge.fromCol);
        const x2 = laneX(edge.toCol);
        if (x1 === x2) {
          return (
            <line
              key={`edge-${idx}`}
              x1={x1}
              y1={midY}
              x2={x2}
              y2={ROW_HEIGHT}
              stroke={laneColor(edge.colorIdx)}
              strokeWidth="1.75"
            />
          );
        }
        const d = `M ${x1} ${midY} C ${x1} ${midY + (ROW_HEIGHT - midY) * 0.65}, ${x2} ${midY + (ROW_HEIGHT - midY) * 0.35}, ${x2} ${ROW_HEIGHT}`;
        return (
          <path
            key={`edge-${idx}`}
            d={d}
            fill="none"
            stroke={laneColor(edge.colorIdx)}
            strokeWidth="1.75"
          />
        );
      })}

      {/* Commit node glyph */}
      {isHead ? (
        <>
          <circle
            cx={cx}
            cy={midY}
            r={5.5}
            fill="var(--bg-canvas)"
            stroke={nodeColor}
            strokeWidth="2"
          />
          <circle cx={cx} cy={midY} r={2.5} fill={nodeColor} />
        </>
      ) : isMerge ? (
        <circle
          cx={cx}
          cy={midY}
          r={4.2}
          fill="var(--bg-canvas)"
          stroke={nodeColor}
          strokeWidth="2"
        />
      ) : (
        <circle cx={cx} cy={midY} r={3.8} fill={nodeColor} />
      )}
    </svg>
  );
}
