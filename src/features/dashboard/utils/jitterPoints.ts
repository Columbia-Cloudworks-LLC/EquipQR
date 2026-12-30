import type { FleetEfficiencyPoint } from '@/features/teams/services/teamFleetEfficiencyService';

/**
 * A fleet efficiency point augmented with jittered coordinates for chart display.
 * The original data values are preserved; `jitteredX` and `jitteredY` are used
 * for rendering only.
 */
export interface JitteredPoint extends FleetEfficiencyPoint {
  /** Visual offset for overlapping pairs. Never change the axis values. */
  offsetX: number;
  /** Number of points sharing the same original coordinate */
  clusterSize: number;
  /** Index within the cluster (0-based) */
  clusterIndex: number;
  /** Unique key combining original coordinates for cluster grouping */
  clusterKey: string;
}

/**
 * Groups points by their integer coordinates.
 * Returns a Map where keys are "x,y" strings and values are arrays of points at that coordinate.
 */
function groupByCoordinate(points: FleetEfficiencyPoint[]): Map<string, FleetEfficiencyPoint[]> {
  const groups = new Map<string, FleetEfficiencyPoint[]>();
  for (const point of points) {
    const key = `${point.equipmentCount},${point.activeWorkOrdersCount}`;
    const group = groups.get(key);
    if (group) {
      group.push(point);
    } else {
      groups.set(key, [point]);
    }
  }
  return groups;
}

/**
 * Separate pairs by one dot diameter in screen pixels. Larger groups share
 * a single badge at their true coordinates, regardless of the axis range.
 */
export function jitterPoints(points: FleetEfficiencyPoint[]): JitteredPoint[] {
  const result: JitteredPoint[] = [];
  for (const [key, group] of groupByCoordinate(points)) {
    group.sort((a, b) => a.teamId.localeCompare(b.teamId));
    group.forEach((point, index) => {
      result.push({
        ...point,
        offsetX: group.length === 2 ? (index === 0 ? -7 : 7) : 0,
        clusterSize: group.length,
        clusterIndex: index,
        clusterKey: key,
      });
    });
  }
  return result;
}
