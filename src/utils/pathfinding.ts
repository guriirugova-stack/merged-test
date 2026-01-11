// A* Pathfinding Algorithm for Plumbing and Electrical Routing
// Uses proper line-segment collision detection with walls

import type { Point, Wall } from '@/types/floorPlan';

interface Node {
  x: number;
  y: number;
  g: number; // Cost from start
  h: number; // Heuristic cost to end
  f: number; // Total cost (g + h)
  parent: Node | null;
}

export interface WallSegment {
  start: { x: number; y: number };
  end: { x: number; y: number };
  thickness: number;
}

const GRID_SIZE = 8; // 8cm resolution for pathfinding (finer grid)
const WALL_CLEARANCE = 8; // Minimum clearance from walls in cm

export interface PathPoint {
  x: number;
  y: number;
}

function heuristic(a: PathPoint, b: PathPoint): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y); // Manhattan distance
}

// Line segment intersection detection
// Returns true if line segment AB intersects with line segment CD
function lineSegmentsIntersect(
  ax: number, ay: number, bx: number, by: number,
  cx: number, cy: number, dx: number, dy: number
): boolean {
  const denominator = ((bx - ax) * (dy - cy)) - ((by - ay) * (dx - cx));
  
  if (denominator === 0) {
    return false; // Lines are parallel
  }
  
  const numerator1 = ((ay - cy) * (dx - cx)) - ((ax - cx) * (dy - cy));
  const numerator2 = ((ay - cy) * (bx - ax)) - ((ax - cx) * (by - ay));
  
  const r = numerator1 / denominator;
  const s = numerator2 / denominator;
  
  return (r >= 0 && r <= 1) && (s >= 0 && s <= 1);
}

// Check if a path segment intersects with a wall (with thickness consideration)
function pathIntersectsWall(
  pathStart: PathPoint,
  pathEnd: PathPoint,
  wallStart: PathPoint,
  wallEnd: PathPoint,
  wallThickness: number
): boolean {
  // Calculate wall perpendicular direction
  const wallDx = wallEnd.x - wallStart.x;
  const wallDy = wallEnd.y - wallStart.y;
  const wallLength = Math.sqrt(wallDx * wallDx + wallDy * wallDy);
  
  if (wallLength === 0) return false;
  
  // Perpendicular unit vector
  const perpX = -wallDy / wallLength;
  const perpY = wallDx / wallLength;
  
  // Expand wall by thickness/2 + clearance on each side
  const offset = (wallThickness / 2) + WALL_CLEARANCE;
  
  // Create 4 corners of the wall rectangle
  const corners = [
    { x: wallStart.x + perpX * offset, y: wallStart.y + perpY * offset },
    { x: wallStart.x - perpX * offset, y: wallStart.y - perpY * offset },
    { x: wallEnd.x - perpX * offset, y: wallEnd.y - perpY * offset },
    { x: wallEnd.x + perpX * offset, y: wallEnd.y + perpY * offset },
  ];
  
  // Check if path intersects any of the 4 edges of the wall rectangle
  for (let i = 0; i < 4; i++) {
    const c1 = corners[i];
    const c2 = corners[(i + 1) % 4];
    if (lineSegmentsIntersect(
      pathStart.x, pathStart.y, pathEnd.x, pathEnd.y,
      c1.x, c1.y, c2.x, c2.y
    )) {
      return true;
    }
  }
  
  return false;
}

// Check if a point is inside a wall (with thickness)
function pointInsideWall(
  point: PathPoint,
  wallStart: PathPoint,
  wallEnd: PathPoint,
  wallThickness: number
): boolean {
  // Calculate distance from point to wall line segment
  const wallDx = wallEnd.x - wallStart.x;
  const wallDy = wallEnd.y - wallStart.y;
  const wallLengthSq = wallDx * wallDx + wallDy * wallDy;
  
  if (wallLengthSq === 0) return false;
  
  // Project point onto wall line
  let t = ((point.x - wallStart.x) * wallDx + (point.y - wallStart.y) * wallDy) / wallLengthSq;
  t = Math.max(0, Math.min(1, t));
  
  const closestX = wallStart.x + t * wallDx;
  const closestY = wallStart.y + t * wallDy;
  
  const dist = Math.sqrt((point.x - closestX) ** 2 + (point.y - closestY) ** 2);
  
  return dist < (wallThickness / 2 + WALL_CLEARANCE);
}

// Check if a grid position is blocked by any wall
function isBlockedByWalls(x: number, y: number, walls: WallSegment[]): boolean {
  for (const wall of walls) {
    if (pointInsideWall({ x, y }, wall.start, wall.end, wall.thickness)) {
      return true;
    }
  }
  return false;
}

// Check if moving from one point to another crosses any wall
function moveBlockedByWalls(
  from: PathPoint,
  to: PathPoint,
  walls: WallSegment[]
): boolean {
  for (const wall of walls) {
    if (pathIntersectsWall(from, to, wall.start, wall.end, wall.thickness)) {
      return true;
    }
  }
  return false;
}

function getNeighbors(node: Node, gridSize: number): PathPoint[] {
  const neighbors: PathPoint[] = [];
  const directions = [
    { x: gridSize, y: 0 },
    { x: -gridSize, y: 0 },
    { x: 0, y: gridSize },
    { x: 0, y: -gridSize },
    // Diagonal movement
    { x: gridSize, y: gridSize },
    { x: -gridSize, y: gridSize },
    { x: gridSize, y: -gridSize },
    { x: -gridSize, y: -gridSize },
  ];
  
  for (const dir of directions) {
    neighbors.push({ x: node.x + dir.x, y: node.y + dir.y });
  }
  
  return neighbors;
}

function nodeKey(point: PathPoint): string {
  return `${point.x},${point.y}`;
}

// Convert floorplan walls to WallSegments for pathfinding
export function wallsToSegments(walls: Wall[], points: Point[]): WallSegment[] {
  return walls.map(wall => {
    const start = points.find(p => p.id === wall.startPointId);
    const end = points.find(p => p.id === wall.endPointId);
    return {
      start: start ? { x: start.x, y: start.y } : { x: 0, y: 0 },
      end: end ? { x: end.x, y: end.y } : { x: 0, y: 0 },
      thickness: wall.thickness
    };
  }).filter(seg => 
    !(seg.start.x === 0 && seg.start.y === 0 && seg.end.x === 0 && seg.end.y === 0)
  );
}

// Strong preference for wall-hugging (reduce mid-room routing)
function getWallProximityBonus(point: PathPoint, walls: WallSegment[]): number {
  let minDist = Infinity;
  for (const wall of walls) {
    const wallDx = wall.end.x - wall.start.x;
    const wallDy = wall.end.y - wall.start.y;
    const wallLenSq = wallDx * wallDx + wallDy * wallDy;
    if (wallLenSq === 0) continue;
    
    let t = ((point.x - wall.start.x) * wallDx + (point.y - wall.start.y) * wallDy) / wallLenSq;
    t = Math.max(0, Math.min(1, t));
    
    const closestX = wall.start.x + t * wallDx;
    const closestY = wall.start.y + t * wallDy;
    const dist = Math.sqrt((point.x - closestX) ** 2 + (point.y - closestY) ** 2);
    
    if (dist < minDist) minDist = dist;
  }
  
  // Strong bonus for being close to walls (but not too close)
  if (minDist >= 15 && minDist <= 50) {
    return -8; // Strong reduction in cost for wall-hugging paths
  } else if (minDist > 50 && minDist <= 100) {
    return -3; // Moderate bonus for somewhat close to walls
  } else if (minDist > 100) {
    return 5; // Penalty for being far from walls (in middle of room)
  }
  return 0;
}

export function findPath(
  start: PathPoint,
  end: PathPoint,
  walls: WallSegment[] = [],
  maxIterations: number = 15000
): PathPoint[] {
  const openSet: Map<string, Node> = new Map();
  const closedSet: Set<string> = new Set();
  
  const startNode: Node = {
    x: Math.round(start.x / GRID_SIZE) * GRID_SIZE,
    y: Math.round(start.y / GRID_SIZE) * GRID_SIZE,
    g: 0,
    h: heuristic(start, end),
    f: heuristic(start, end),
    parent: null
  };
  
  const endPoint: PathPoint = {
    x: Math.round(end.x / GRID_SIZE) * GRID_SIZE,
    y: Math.round(end.y / GRID_SIZE) * GRID_SIZE
  };
  
  openSet.set(nodeKey(startNode), startNode);
  
  let iterations = 0;
  
  while (openSet.size > 0 && iterations < maxIterations) {
    iterations++;
    
    // Find node with lowest f score
    let current: Node | null = null;
    let lowestF = Infinity;
    
    for (const node of openSet.values()) {
      if (node.f < lowestF) {
        lowestF = node.f;
        current = node;
      }
    }
    
    if (!current) break;
    
    // Check if we reached the end (within 1 grid cell)
    const distToEnd = Math.abs(current.x - endPoint.x) + Math.abs(current.y - endPoint.y);
    if (distToEnd <= GRID_SIZE) {
      // Reconstruct path
      const path: PathPoint[] = [];
      let node: Node | null = current;
      while (node) {
        path.unshift({ x: node.x, y: node.y });
        node = node.parent;
      }
      // Add exact end point
      path.push({ x: end.x, y: end.y });
      return simplifyPath(path);
    }
    
    openSet.delete(nodeKey(current));
    closedSet.add(nodeKey(current));
    
    // Check neighbors
    for (const neighbor of getNeighbors(current, GRID_SIZE)) {
      const key = nodeKey(neighbor);
      
      if (closedSet.has(key)) continue;
      
      // Check if position is inside a wall
      if (isBlockedByWalls(neighbor.x, neighbor.y, walls)) continue;
      
      // Check if the move crosses a wall
      if (moveBlockedByWalls(current, neighbor, walls)) continue;
      
      const isDiagonal = neighbor.x !== current.x && neighbor.y !== current.y;
      const baseCost = isDiagonal ? 14 : 10;
      const wallBonus = getWallProximityBonus(neighbor, walls);
      const moveCost = baseCost + wallBonus;
      const g = current.g + moveCost;
      
      const existingNode = openSet.get(key);
      
      if (!existingNode || g < existingNode.g) {
        const h = heuristic(neighbor, endPoint);
        const newNode: Node = {
          x: neighbor.x,
          y: neighbor.y,
          g,
          h,
          f: g + h,
          parent: current
        };
        openSet.set(key, newNode);
      }
    }
  }
  
  // No path found - try L-shaped paths that stay near walls
  // First, try to find an L-shape that doesn't cross walls
  const midpoint = { x: end.x, y: start.y };
  if (!moveBlockedByWalls(start, midpoint, walls) && !moveBlockedByWalls(midpoint, end, walls)) {
    return [start, midpoint, end];
  }
  
  const midpoint2 = { x: start.x, y: end.y };
  if (!moveBlockedByWalls(start, midpoint2, walls) && !moveBlockedByWalls(midpoint2, end, walls)) {
    return [start, midpoint2, end];
  }
  
  // Try direct line only if it doesn't cross walls
  if (!moveBlockedByWalls(start, end, walls)) {
    console.warn('A* using direct line - no L-path available');
    return [start, end];
  }
  
  // Ultimate fallback - direct line with warning (route will be flagged)
  console.warn('A* fallback: direct line crossing walls - route needs attention');
  return [start, end];
}

// Simplify path by removing collinear points
function simplifyPath(path: PathPoint[]): PathPoint[] {
  if (path.length <= 2) return path;
  
  const result: PathPoint[] = [path[0]];
  
  for (let i = 1; i < path.length - 1; i++) {
    const prev = path[i - 1];
    const curr = path[i];
    const next = path[i + 1];
    
    // Check if points are collinear
    const dx1 = curr.x - prev.x;
    const dy1 = curr.y - prev.y;
    const dx2 = next.x - curr.x;
    const dy2 = next.y - curr.y;
    
    // Not collinear, keep this point (use small epsilon for floating point)
    if (Math.abs(dx1 * dy2 - dy1 * dx2) > 0.001) {
      result.push(curr);
    }
  }
  
  result.push(path[path.length - 1]);
  return result;
}

export function calculatePathLength(path: PathPoint[]): number {
  let length = 0;
  for (let i = 1; i < path.length; i++) {
    const dx = path[i].x - path[i - 1].x;
    const dy = path[i].y - path[i - 1].y;
    length += Math.sqrt(dx * dx + dy * dy);
  }
  return length;
}

// Generate routes for a fixture - uses wall-aware pathfinding
export function generateFixtureRoutes(
  fixture: { x: number; y: number; width: number; depth: number },
  mainSupplyPoint: PathPoint,
  mainDrainPoint: PathPoint,
  mainElectricalPoint: PathPoint,
  walls: WallSegment[] = []
): {
  supplyRoute: PathPoint[];
  drainRoute: PathPoint[];
  electricalRoute: PathPoint[];
} {
  const fixtureCenter: PathPoint = {
    x: fixture.x + fixture.width / 2,
    y: fixture.y + fixture.depth / 2
  };
  
  const supplyRoute = findPath(mainSupplyPoint, fixtureCenter, walls);
  const drainRoute = findPath(fixtureCenter, mainDrainPoint, walls);
  const electricalRoute = findPath(mainElectricalPoint, fixtureCenter, walls);
  
  return { supplyRoute, drainRoute, electricalRoute };
}

// Count turns in a path (for estimating fittings)
export function countPathTurns(path: PathPoint[]): number {
  if (path.length < 3) return 0;
  
  let turns = 0;
  for (let i = 1; i < path.length - 1; i++) {
    const prev = path[i - 1];
    const curr = path[i];
    const next = path[i + 1];
    
    const dx1 = curr.x - prev.x;
    const dy1 = curr.y - prev.y;
    const dx2 = next.x - curr.x;
    const dy2 = next.y - curr.y;
    
    // Check if direction changed
    if (Math.abs(dx1 * dy2 - dy1 * dx2) > 0.001) {
      turns++;
    }
  }
  
  return turns;
}

// Route validation result
export interface RouteValidationResult {
  valid: boolean;
  message?: string;
  severity: 'ok' | 'warning' | 'error';
}

// Validate a manual route for issues
export function validateRoute(
  routePoints: PathPoint[],
  walls: WallSegment[],
  optimalLength?: number
): RouteValidationResult {
  if (routePoints.length < 2) {
    return { valid: false, message: 'Route must have at least 2 points', severity: 'error' };
  }

  // Check 1: Route crosses walls
  for (let i = 0; i < routePoints.length - 1; i++) {
    if (moveBlockedByWalls(routePoints[i], routePoints[i + 1], walls)) {
      return { 
        valid: false, 
        message: 'Route passes through walls. Consider using automatic routing or adjust the path.', 
        severity: 'error' 
      };
    }
  }

  // Check 2: Route length is unreasonably long
  const actualLength = calculatePathLength(routePoints);
  
  if (optimalLength && actualLength > optimalLength * 3) {
    return { 
      valid: true, // Still valid, just a warning
      message: `Route is ${(actualLength / optimalLength).toFixed(1)}x longer than optimal. This may increase material costs.`, 
      severity: 'warning' 
    };
  }

  if (optimalLength && actualLength > optimalLength * 2) {
    return { 
      valid: true, 
      message: 'Route is significantly longer than optimal path.', 
      severity: 'warning' 
    };
  }

  return { valid: true, severity: 'ok' };
}

// Calculate optimal path length for comparison
export function calculateOptimalLength(
  start: PathPoint,
  end: PathPoint,
  walls: WallSegment[]
): number {
  const optimalPath = findPath(start, end, walls);
  return calculatePathLength(optimalPath);
}
