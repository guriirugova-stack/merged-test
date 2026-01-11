/**
 * Wall-Hugging Path Generation
 * 
 * Routes pipes and wires along walls instead of crossing through the room.
 * Uses a track graph system for robust, realistic MEP layouts.
 */

import type { Point, Wall } from '@/types/floorPlan';
import type { WallSegment, PathPoint } from './pathfinding';
import { findPath } from './pathfinding';
import { 
  buildTrackGraph, 
  routeWithFallback, 
  routeOnTrackGraph,
  projectToNearestTrack,
  type TrackGraph 
} from './trackGraph';

const SERVICE_OFFSET = 20; // cm from wall face for pipe/wire routing

// Cache for track graph to avoid rebuilding on every route
let cachedGraph: TrackGraph | null = null;
let cachedWallsHash: string = '';

/**
 * Get or build the track graph for the given walls
 */
function getTrackGraph(walls: WallSegment[]): TrackGraph {
  const wallsHash = JSON.stringify(walls.map(w => 
    `${w.start.x},${w.start.y}-${w.end.x},${w.end.y}`
  ));
  
  if (cachedGraph && cachedWallsHash === wallsHash) {
    return cachedGraph;
  }
  
  cachedGraph = buildTrackGraph(walls);
  cachedWallsHash = wallsHash;
  return cachedGraph;
}

/**
 * Clear the track graph cache (call when walls change)
 */
export function clearTrackGraphCache(): void {
  cachedGraph = null;
  cachedWallsHash = '';
}

/**
 * Project a point onto a wall line segment
 */
export function projectPointOntoWall(
  point: PathPoint,
  wallStart: PathPoint,
  wallEnd: PathPoint
): { projected: PathPoint; t: number; distance: number } {
  const dx = wallEnd.x - wallStart.x;
  const dy = wallEnd.y - wallStart.y;
  const lengthSq = dx * dx + dy * dy;
  
  if (lengthSq === 0) {
    return { projected: wallStart, t: 0, distance: Math.sqrt((point.x - wallStart.x) ** 2 + (point.y - wallStart.y) ** 2) };
  }
  
  let t = ((point.x - wallStart.x) * dx + (point.y - wallStart.y) * dy) / lengthSq;
  t = Math.max(0, Math.min(1, t));
  
  const projected = {
    x: wallStart.x + t * dx,
    y: wallStart.y + t * dy
  };
  
  const distance = Math.sqrt((point.x - projected.x) ** 2 + (point.y - projected.y) ** 2);
  
  return { projected, t, distance };
}

/**
 * Find the nearest wall to a point
 */
export function findNearestWall(
  point: PathPoint,
  walls: WallSegment[]
): { wall: WallSegment; wallIndex: number; distance: number; t: number } | null {
  let nearest: { wall: WallSegment; wallIndex: number; distance: number; t: number } | null = null;
  
  for (let i = 0; i < walls.length; i++) {
    const wall = walls[i];
    const { t, distance } = projectPointOntoWall(point, wall.start, wall.end);
    
    if (!nearest || distance < nearest.distance) {
      nearest = { wall, wallIndex: i, distance, t };
    }
  }
  
  return nearest;
}

/**
 * Calculate room centroid from walls
 */
function calculateRoomCentroid(walls: WallSegment[]): PathPoint {
  if (walls.length === 0) return { x: 0, y: 0 };
  
  let sumX = 0;
  let sumY = 0;
  let count = 0;
  
  for (const wall of walls) {
    sumX += wall.start.x + wall.end.x;
    sumY += wall.start.y + wall.end.y;
    count += 2;
  }
  
  return { x: sumX / count, y: sumY / count };
}

/**
 * Get the offset point along a wall (at SERVICE_OFFSET distance from wall face)
 */
function getWallOffsetPoint(
  wallStart: PathPoint,
  wallEnd: PathPoint,
  t: number,
  thickness: number,
  roomCentroid?: PathPoint
): PathPoint {
  const dx = wallEnd.x - wallStart.x;
  const dy = wallEnd.y - wallStart.y;
  const length = Math.sqrt(dx * dx + dy * dy);
  
  if (length === 0) return wallStart;
  
  const perpX = -dy / length;
  const perpY = dx / length;
  
  const onWall = {
    x: wallStart.x + t * dx,
    y: wallStart.y + t * dy
  };
  
  const offset = (thickness / 2) + SERVICE_OFFSET;
  
  let multiplier = 1;
  if (roomCentroid) {
    const testPoint1 = { x: onWall.x + perpX * offset, y: onWall.y + perpY * offset };
    const testPoint2 = { x: onWall.x - perpX * offset, y: onWall.y - perpY * offset };
    const dist1 = Math.sqrt((roomCentroid.x - testPoint1.x) ** 2 + (roomCentroid.y - testPoint1.y) ** 2);
    const dist2 = Math.sqrt((roomCentroid.x - testPoint2.x) ** 2 + (roomCentroid.y - testPoint2.y) ** 2);
    multiplier = dist1 < dist2 ? 1 : -1;
  }
  
  return {
    x: onWall.x + perpX * offset * multiplier,
    y: onWall.y + perpY * offset * multiplier
  };
}

/**
 * Generate a path that hugs walls from start to end
 * 
 * Uses the track graph system for robust routing:
 * 1. Build a graph of nodes offset from wall faces
 * 2. Route using Dijkstra's shortest path on the graph
 * 3. Fall back to A* with wall-proximity weighting if graph routing fails
 */
export function generateWallHuggingPath(
  start: PathPoint,
  end: PathPoint,
  walls: WallSegment[],
  preferredSide: 'left' | 'right' | 'auto' = 'auto'
): PathPoint[] {
  if (walls.length === 0) {
    return [start, end];
  }
  
  // Quick check: if start and end are very close, just connect directly
  const directDist = Math.sqrt((end.x - start.x) ** 2 + (end.y - start.y) ** 2);
  if (directDist < 30) {
    return [start, end];
  }
  
  // Get or build track graph
  const graph = getTrackGraph(walls);
  
  // Route using track graph with A* fallback
  const result = routeWithFallback(start, end, graph, walls, findPath);
  
  if (result.warning) {
    console.warn('Wall-hugging path warning:', result.warning);
  }
  
  return result.path;
}

/**
 * Generate a collector path along walls
 * Used for main drain collectors that run along the room perimeter
 */
export function generateCollectorPath(
  fixtures: Array<{ x: number; y: number }>,
  drainStackPosition: PathPoint,
  walls: WallSegment[]
): PathPoint[] {
  if (fixtures.length === 0 || walls.length === 0) {
    return [drainStackPosition];
  }
  
  const roomCentroid = calculateRoomCentroid(walls);
  
  // Find the wall nearest to drain stack
  const stackWallInfo = findNearestWall(drainStackPosition, walls);
  if (!stackWallInfo) return [drainStackPosition];
  
  // Get the offset point on the wall for the stack
  const stackOnWall = getWallOffsetPoint(
    stackWallInfo.wall.start,
    stackWallInfo.wall.end,
    stackWallInfo.t,
    stackWallInfo.wall.thickness,
    roomCentroid
  );
  
  // Calculate extent of fixtures to determine collector length
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  
  for (const f of fixtures) {
    minX = Math.min(minX, f.x);
    maxX = Math.max(maxX, f.x);
    minY = Math.min(minY, f.y);
    maxY = Math.max(maxY, f.y);
  }
  
  // Determine collector direction based on wall orientation
  const wallDx = stackWallInfo.wall.end.x - stackWallInfo.wall.start.x;
  const wallDy = stackWallInfo.wall.end.y - stackWallInfo.wall.start.y;
  const wallLength = Math.sqrt(wallDx * wallDx + wallDy * wallDy);
  
  if (wallLength === 0) return [drainStackPosition];
  
  // Collector runs along the wall direction
  const isHorizontalWall = Math.abs(wallDx) > Math.abs(wallDy);
  
  let collectorStart: PathPoint;
  let collectorEnd: PathPoint;
  
  if (isHorizontalWall) {
    // Collector runs horizontally along wall
    const y = stackOnWall.y;
    collectorStart = { x: Math.min(minX - 30, stackOnWall.x), y };
    collectorEnd = { x: Math.max(maxX + 30, stackOnWall.x), y };
  } else {
    // Collector runs vertically along wall
    const x = stackOnWall.x;
    collectorStart = { x, y: Math.min(minY - 30, stackOnWall.y) };
    collectorEnd = { x, y: Math.max(maxY + 30, stackOnWall.y) };
  }
  
  // Ensure collector connects to drain stack
  const distStartToStack = Math.sqrt(
    (collectorStart.x - drainStackPosition.x) ** 2 + 
    (collectorStart.y - drainStackPosition.y) ** 2
  );
  const distEndToStack = Math.sqrt(
    (collectorEnd.x - drainStackPosition.x) ** 2 + 
    (collectorEnd.y - drainStackPosition.y) ** 2
  );
  
  // Path goes: far end -> stack end
  if (distStartToStack < distEndToStack) {
    return [collectorEnd, collectorStart, drainStackPosition];
  } else {
    return [collectorStart, collectorEnd, drainStackPosition];
  }
}

/**
 * Find the nearest point on a path to a given point
 */
export function findNearestPointOnPath(
  point: PathPoint,
  path: PathPoint[]
): { point: PathPoint; segmentIndex: number; t: number } {
  let nearestPoint = path[0];
  let nearestDistance = Infinity;
  let nearestSegmentIndex = 0;
  let nearestT = 0;
  
  for (let i = 0; i < path.length - 1; i++) {
    const segStart = path[i];
    const segEnd = path[i + 1];
    
    const { projected, t, distance } = projectPointOntoWall(point, segStart, segEnd);
    
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearestPoint = projected;
      nearestSegmentIndex = i;
      nearestT = t;
    }
  }
  
  return { point: nearestPoint, segmentIndex: nearestSegmentIndex, t: nearestT };
}

/**
 * Generate a short branch from fixture to collector
 */
export function generateBranchToCollector(
  fixturePos: PathPoint,
  collectorPath: PathPoint[],
  walls: WallSegment[]
): PathPoint[] {
  if (collectorPath.length === 0) return [fixturePos];
  
  // Find nearest point on collector
  const nearestOnCollector = findNearestPointOnPath(fixturePos, collectorPath);
  
  // Simple perpendicular branch
  const path: PathPoint[] = [fixturePos];
  
  // If fixture is near a wall, try to route along that wall first
  const fixtureWall = findNearestWall(fixturePos, walls);
  if (fixtureWall && fixtureWall.distance < 100) {
    const roomCentroid = calculateRoomCentroid(walls);
    const onWall = getWallOffsetPoint(
      fixtureWall.wall.start,
      fixtureWall.wall.end,
      fixtureWall.t,
      fixtureWall.wall.thickness,
      roomCentroid
    );
    
    // Only add wall point if it helps create a cleaner path
    const distFixtureToCollector = Math.sqrt(
      (fixturePos.x - nearestOnCollector.point.x) ** 2 +
      (fixturePos.y - nearestOnCollector.point.y) ** 2
    );
    const distWallToCollector = Math.sqrt(
      (onWall.x - nearestOnCollector.point.x) ** 2 +
      (onWall.y - nearestOnCollector.point.y) ** 2
    );
    
    if (distWallToCollector < distFixtureToCollector * 0.9) {
      path.push(onWall);
    }
  }
  
  path.push(nearestOnCollector.point);
  
  return simplifyPath(path);
}

/**
 * Simplify path by removing collinear and very close points
 */
function simplifyPath(path: PathPoint[]): PathPoint[] {
  if (path.length <= 2) return path;
  
  const result: PathPoint[] = [path[0]];
  
  for (let i = 1; i < path.length - 1; i++) {
    const prev = path[i - 1];
    const curr = path[i];
    const next = path[i + 1];
    
    const dx1 = curr.x - prev.x;
    const dy1 = curr.y - prev.y;
    const dx2 = next.x - curr.x;
    const dy2 = next.y - curr.y;
    
    const cross = Math.abs(dx1 * dy2 - dy1 * dx2);
    const dist = Math.sqrt(dx1 * dx1 + dy1 * dy1);
    
    // Keep point if not collinear and not too close
    if (cross > 5 && dist > 5) {
      result.push(curr);
    }
  }
  
  result.push(path[path.length - 1]);
  return result;
}

/**
 * Get ordered wall perimeter for routing
 */
export function getWallPerimeterOrder(walls: WallSegment[]): WallSegment[] {
  if (walls.length <= 1) return walls;
  
  const ordered: WallSegment[] = [];
  const remaining = [...walls];
  
  ordered.push(remaining.shift()!);
  
  while (remaining.length > 0) {
    const lastWall = ordered[ordered.length - 1];
    const lastEnd = lastWall.end;
    
    let foundIndex = -1;
    let minDist = Infinity;
    
    for (let i = 0; i < remaining.length; i++) {
      const wall = remaining[i];
      
      const distStart = Math.sqrt(
        (wall.start.x - lastEnd.x) ** 2 + (wall.start.y - lastEnd.y) ** 2
      );
      const distEnd = Math.sqrt(
        (wall.end.x - lastEnd.x) ** 2 + (wall.end.y - lastEnd.y) ** 2
      );
      
      const dist = Math.min(distStart, distEnd);
      if (dist < minDist) {
        minDist = dist;
        foundIndex = i;
      }
    }
    
    if (foundIndex >= 0 && minDist < 20) {
      ordered.push(remaining.splice(foundIndex, 1)[0]);
    } else {
      ordered.push(...remaining);
      break;
    }
  }
  
  return ordered;
}
