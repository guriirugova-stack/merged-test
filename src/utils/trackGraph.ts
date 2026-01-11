/**
 * Track Graph Routing System
 * 
 * Builds a graph of "track nodes" offset from wall faces,
 * then uses Dijkstra's algorithm to find the shortest path along walls.
 * 
 * This replaces the fragile perimeter-walk approach with a robust graph-based solution.
 */

import type { PathPoint, WallSegment } from './pathfinding';

// Constants
const SERVICE_OFFSET = 20; // cm from wall face for pipe/wire routing
const MERGE_TOLERANCE = 15; // cm - nodes closer than this merge at corners
const LONG_BRANCH_WARNING = 150; // cm - warn if perpendicular branch is longer

export interface TrackNode {
  id: string;
  x: number;
  y: number;
  wallIndex?: number; // Which wall this node is offset from
  isCorner: boolean; // True if merged from multiple walls
}

export interface TrackEdge {
  from: string;
  to: string;
  length: number;
  wallIndex?: number;
}

export interface TrackGraph {
  nodes: Map<string, TrackNode>;
  edges: Map<string, TrackEdge[]>; // Adjacency list
}

export interface TrackRoutingResult {
  path: PathPoint[];
  warning?: string;
  usedFallback: boolean;
}

/**
 * Calculate the distance between two points
 */
function distance(a: PathPoint, b: PathPoint): number {
  return Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
}

/**
 * Generate a unique node ID from coordinates
 */
function nodeId(x: number, y: number): string {
  return `${Math.round(x)},${Math.round(y)}`;
}

/**
 * Calculate the room centroid from walls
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
 * Uses room centroid to determine which side is "inside" the room
 */
function getWallOffsetPoint(
  wallStart: PathPoint,
  wallEnd: PathPoint,
  t: number,
  thickness: number,
  roomCentroid: PathPoint
): PathPoint {
  const dx = wallEnd.x - wallStart.x;
  const dy = wallEnd.y - wallStart.y;
  const length = Math.sqrt(dx * dx + dy * dy);
  
  if (length === 0) return wallStart;
  
  // Unit perpendicular vector
  const perpX = -dy / length;
  const perpY = dx / length;
  
  // Point on wall centerline
  const onWall = {
    x: wallStart.x + t * dx,
    y: wallStart.y + t * dy
  };
  
  const offset = (thickness / 2) + SERVICE_OFFSET;
  
  // Determine which side is "inside" the room using centroid
  const testPoint1 = { x: onWall.x + perpX * offset, y: onWall.y + perpY * offset };
  const testPoint2 = { x: onWall.x - perpX * offset, y: onWall.y - perpY * offset };
  const dist1 = distance(roomCentroid, testPoint1);
  const dist2 = distance(roomCentroid, testPoint2);
  const multiplier = dist1 < dist2 ? 1 : -1;
  
  return {
    x: onWall.x + perpX * offset * multiplier,
    y: onWall.y + perpY * offset * multiplier
  };
}

/**
 * Build track nodes from walls
 * Creates nodes at wall start, end, and optionally midpoints
 */
function buildTrackNodes(walls: WallSegment[], roomCentroid: PathPoint): TrackNode[] {
  const nodes: TrackNode[] = [];
  
  for (let wallIndex = 0; wallIndex < walls.length; wallIndex++) {
    const wall = walls[wallIndex];
    const wallLength = distance(wall.start, wall.end);
    
    // Create node at wall start (t=0)
    const startOffset = getWallOffsetPoint(wall.start, wall.end, 0, wall.thickness, roomCentroid);
    nodes.push({
      id: nodeId(startOffset.x, startOffset.y),
      x: startOffset.x,
      y: startOffset.y,
      wallIndex,
      isCorner: false
    });
    
    // Create node at wall end (t=1)
    const endOffset = getWallOffsetPoint(wall.start, wall.end, 1, wall.thickness, roomCentroid);
    nodes.push({
      id: nodeId(endOffset.x, endOffset.y),
      x: endOffset.x,
      y: endOffset.y,
      wallIndex,
      isCorner: false
    });
    
    // Add midpoints for long walls (every 100cm)
    if (wallLength > 150) {
      const numMidpoints = Math.floor(wallLength / 100);
      for (let i = 1; i <= numMidpoints; i++) {
        const t = i / (numMidpoints + 1);
        const midOffset = getWallOffsetPoint(wall.start, wall.end, t, wall.thickness, roomCentroid);
        nodes.push({
          id: nodeId(midOffset.x, midOffset.y),
          x: midOffset.x,
          y: midOffset.y,
          wallIndex,
          isCorner: false
        });
      }
    }
  }
  
  return nodes;
}

/**
 * Merge nodes that are close together (at corners)
 */
function mergeCloseNodes(nodes: TrackNode[]): TrackNode[] {
  const merged: TrackNode[] = [];
  const used = new Set<string>();
  
  for (const node of nodes) {
    if (used.has(node.id)) continue;
    
    // Find all nodes within tolerance
    const cluster = nodes.filter(n => 
      !used.has(n.id) && 
      distance(node, n) < MERGE_TOLERANCE
    );
    
    if (cluster.length === 0) continue;
    
    // Merge cluster into single node
    const avgX = cluster.reduce((s, n) => s + n.x, 0) / cluster.length;
    const avgY = cluster.reduce((s, n) => s + n.y, 0) / cluster.length;
    
    // Collect all wall indices from cluster
    const wallIndices = new Set<number>();
    cluster.forEach(n => {
      if (n.wallIndex !== undefined) wallIndices.add(n.wallIndex);
    });
    
    merged.push({
      id: nodeId(avgX, avgY),
      x: avgX,
      y: avgY,
      wallIndex: wallIndices.size === 1 ? [...wallIndices][0] : undefined,
      isCorner: cluster.length > 1 || wallIndices.size > 1
    });
    
    cluster.forEach(n => used.add(n.id));
  }
  
  return merged;
}

/**
 * Build edges connecting adjacent track nodes
 */
function buildTrackEdges(nodes: TrackNode[], walls: WallSegment[]): Map<string, TrackEdge[]> {
  const edges: Map<string, TrackEdge[]> = new Map();
  
  // Initialize adjacency list
  for (const node of nodes) {
    edges.set(node.id, []);
  }
  
  // Connect nodes on the same wall
  for (let wallIndex = 0; wallIndex < walls.length; wallIndex++) {
    const wallNodes = nodes.filter(n => n.wallIndex === wallIndex || n.isCorner);
    
    // Sort nodes along wall direction
    const wall = walls[wallIndex];
    const dx = wall.end.x - wall.start.x;
    const dy = wall.end.y - wall.start.y;
    const wallLength = Math.sqrt(dx * dx + dy * dy);
    
    if (wallLength === 0) continue;
    
    // Project nodes onto wall line and sort
    const projectedNodes = wallNodes
      .map(node => {
        const t = ((node.x - wall.start.x) * dx + (node.y - wall.start.y) * dy) / (wallLength * wallLength);
        return { node, t };
      })
      .filter(pn => pn.t >= -0.1 && pn.t <= 1.1) // Only nodes on or near this wall
      .sort((a, b) => a.t - b.t);
    
    // Connect adjacent nodes
    for (let i = 0; i < projectedNodes.length - 1; i++) {
      const from = projectedNodes[i].node;
      const to = projectedNodes[i + 1].node;
      const edgeLength = distance(from, to);
      
      // Skip very short edges
      if (edgeLength < 5) continue;
      
      const edge: TrackEdge = {
        from: from.id,
        to: to.id,
        length: edgeLength,
        wallIndex
      };
      
      edges.get(from.id)?.push(edge);
      edges.get(to.id)?.push({ ...edge, from: to.id, to: from.id });
    }
  }
  
  // Connect corner nodes to nearby nodes from other walls
  const cornerNodes = nodes.filter(n => n.isCorner);
  for (const corner of cornerNodes) {
    for (const other of nodes) {
      if (corner.id === other.id) continue;
      
      const dist = distance(corner, other);
      if (dist < MERGE_TOLERANCE * 2 && dist > 5) {
        // Check if edge already exists
        const existing = edges.get(corner.id)?.find(e => e.to === other.id);
        if (!existing) {
          const edge: TrackEdge = {
            from: corner.id,
            to: other.id,
            length: dist
          };
          edges.get(corner.id)?.push(edge);
          edges.get(other.id)?.push({ ...edge, from: other.id, to: corner.id });
        }
      }
    }
  }
  
  return edges;
}

/**
 * Build the complete track graph from walls
 */
export function buildTrackGraph(walls: WallSegment[]): TrackGraph {
  if (walls.length === 0) {
    return { nodes: new Map(), edges: new Map() };
  }
  
  const roomCentroid = calculateRoomCentroid(walls);
  
  // Build raw nodes
  const rawNodes = buildTrackNodes(walls, roomCentroid);
  
  // Merge close nodes at corners
  const mergedNodes = mergeCloseNodes(rawNodes);
  
  // Create node map
  const nodeMap = new Map<string, TrackNode>();
  for (const node of mergedNodes) {
    nodeMap.set(node.id, node);
  }
  
  // Build edges
  const edges = buildTrackEdges(mergedNodes, walls);
  
  return { nodes: nodeMap, edges };
}

/**
 * Find the nearest track node to a point
 */
export function findNearestTrackNode(point: PathPoint, graph: TrackGraph): TrackNode | null {
  let nearest: TrackNode | null = null;
  let nearestDist = Infinity;
  
  for (const node of graph.nodes.values()) {
    const dist = distance(point, node);
    if (dist < nearestDist) {
      nearestDist = dist;
      nearest = node;
    }
  }
  
  return nearest;
}

/**
 * Dijkstra's algorithm on the track graph
 */
function dijkstra(
  graph: TrackGraph,
  startId: string,
  endId: string
): PathPoint[] {
  const dist = new Map<string, number>();
  const prev = new Map<string, string | null>();
  const visited = new Set<string>();
  
  // Initialize distances
  for (const nodeId of graph.nodes.keys()) {
    dist.set(nodeId, Infinity);
    prev.set(nodeId, null);
  }
  dist.set(startId, 0);
  
  // Priority queue (simple implementation)
  const queue = [startId];
  
  while (queue.length > 0) {
    // Find node with minimum distance
    queue.sort((a, b) => (dist.get(a) ?? Infinity) - (dist.get(b) ?? Infinity));
    const current = queue.shift()!;
    
    if (visited.has(current)) continue;
    visited.add(current);
    
    if (current === endId) break;
    
    // Check neighbors
    const edges = graph.edges.get(current) ?? [];
    for (const edge of edges) {
      if (visited.has(edge.to)) continue;
      
      const newDist = (dist.get(current) ?? Infinity) + edge.length;
      if (newDist < (dist.get(edge.to) ?? Infinity)) {
        dist.set(edge.to, newDist);
        prev.set(edge.to, current);
        queue.push(edge.to);
      }
    }
  }
  
  // Reconstruct path
  const path: PathPoint[] = [];
  let current: string | null = endId;
  
  while (current !== null) {
    const node = graph.nodes.get(current);
    if (node) {
      path.unshift({ x: node.x, y: node.y });
    }
    current = prev.get(current) ?? null;
  }
  
  // If path doesn't start at startId, no path was found
  if (path.length > 0) {
    const startNode = graph.nodes.get(startId);
    if (startNode && distance(path[0], startNode) > MERGE_TOLERANCE) {
      return []; // No path found
    }
  }
  
  return path;
}

/**
 * Route on the track graph from start to end
 */
export function routeOnTrackGraph(
  start: PathPoint,
  end: PathPoint,
  graph: TrackGraph
): TrackRoutingResult {
  if (graph.nodes.size === 0) {
    return { path: [start, end], warning: 'No track graph available', usedFallback: true };
  }
  
  // Find nearest track nodes to start and end
  const startNode = findNearestTrackNode(start, graph);
  const endNode = findNearestTrackNode(end, graph);
  
  if (!startNode || !endNode) {
    return { path: [start, end], warning: 'Could not find track nodes', usedFallback: true };
  }
  
  // Create branches from actual points to track nodes
  const startBranch: PathPoint[] = [start];
  if (distance(start, startNode) > 5) {
    startBranch.push({ x: startNode.x, y: startNode.y });
  }
  
  const endBranch: PathPoint[] = [];
  if (distance(end, endNode) > 5) {
    endBranch.push({ x: endNode.x, y: endNode.y });
  }
  endBranch.push(end);
  
  // If start and end are on the same node or very close, simple path
  if (startNode.id === endNode.id || distance(startNode, endNode) < 10) {
    return { 
      path: simplifyPath([...startBranch, ...endBranch]), 
      usedFallback: false 
    };
  }
  
  // Dijkstra shortest path on graph
  const graphPath = dijkstra(graph, startNode.id, endNode.id);
  
  if (graphPath.length === 0) {
    // No path on graph found
    return { 
      path: [start, end], 
      warning: 'No graph path found, using direct line', 
      usedFallback: true 
    };
  }
  
  // Combine paths
  const fullPath: PathPoint[] = [
    ...startBranch,
    ...graphPath.slice(1, -1), // Skip duplicates at joins
    ...endBranch
  ];
  
  // Check for long branches (warn but don't fail)
  const startBranchLen = distance(start, startNode);
  const endBranchLen = distance(end, endNode);
  
  let warning: string | undefined;
  if (startBranchLen > LONG_BRANCH_WARNING || endBranchLen > LONG_BRANCH_WARNING) {
    const longestBranch = Math.max(startBranchLen, endBranchLen);
    warning = `Long perpendicular branch (${Math.round(longestBranch)}cm) - consider moving fixture closer to wall`;
  }
  
  return { path: simplifyPath(fullPath), warning, usedFallback: false };
}

/**
 * Check if a path crosses through the room (not along walls)
 */
function pathCrossesRoom(path: PathPoint[], walls: WallSegment[]): boolean {
  if (path.length < 2) return false;
  
  const roomCentroid = calculateRoomCentroid(walls);
  
  // Check if any segment passes near the room center
  for (let i = 0; i < path.length - 1; i++) {
    const segStart = path[i];
    const segEnd = path[i + 1];
    
    // Project centroid onto segment
    const dx = segEnd.x - segStart.x;
    const dy = segEnd.y - segStart.y;
    const lenSq = dx * dx + dy * dy;
    
    if (lenSq === 0) continue;
    
    const t = Math.max(0, Math.min(1, 
      ((roomCentroid.x - segStart.x) * dx + (roomCentroid.y - segStart.y) * dy) / lenSq
    ));
    
    const closestX = segStart.x + t * dx;
    const closestY = segStart.y + t * dy;
    const distToCentroid = distance(roomCentroid, { x: closestX, y: closestY });
    
    // If path passes within 50cm of room center for a long segment, it's crossing
    const segLength = Math.sqrt(lenSq);
    if (distToCentroid < 50 && segLength > 100) {
      return true;
    }
  }
  
  return false;
}

/**
 * Route with fallback - try track graph first, then A* with wall bias
 */
export function routeWithFallback(
  start: PathPoint,
  end: PathPoint,
  graph: TrackGraph,
  walls: WallSegment[],
  aStarFallback: (start: PathPoint, end: PathPoint, walls: WallSegment[]) => PathPoint[]
): TrackRoutingResult {
  // Quick check: if start and end are very close, just connect directly
  if (distance(start, end) < 30) {
    return { path: [start, end], usedFallback: false };
  }
  
  // Try track graph first
  const graphResult = routeOnTrackGraph(start, end, graph);
  
  if (!graphResult.usedFallback && graphResult.path.length > 0) {
    // Check if the path doesn't cross through room center
    if (!pathCrossesRoom(graphResult.path, walls)) {
      return graphResult;
    }
  }
  
  // Fallback to A* with wall bias
  const astarPath = aStarFallback(start, end, walls);
  
  if (astarPath.length > 0 && !pathCrossesRoom(astarPath, walls)) {
    return { 
      path: astarPath, 
      usedFallback: true,
      warning: graphResult.warning 
    };
  }
  
  // Last resort - direct line with warning
  console.warn('Using direct line fallback - no valid wall-hugging route found');
  return { 
    path: [start, end], 
    warning: 'No wall-hugging route found - using direct line (may cross room)',
    usedFallback: true 
  };
}

/**
 * Simplify path by removing collinear points
 */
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
    
    // Cross product - if non-zero, not collinear
    const cross = Math.abs(dx1 * dy2 - dy1 * dx2);
    
    // Also check distance - don't remove if segment is too short
    const dist = Math.sqrt(dx1 * dx1 + dy1 * dy1);
    
    if (cross > 5 && dist > 3) {
      result.push(curr);
    }
  }
  
  result.push(path[path.length - 1]);
  return result;
}

/**
 * Project a point onto the nearest wall and get the offset position
 */
export function projectToNearestTrack(
  point: PathPoint,
  walls: WallSegment[]
): PathPoint {
  if (walls.length === 0) return point;
  
  const roomCentroid = calculateRoomCentroid(walls);
  let nearestOffset: PathPoint = point;
  let nearestDist = Infinity;
  
  for (const wall of walls) {
    const dx = wall.end.x - wall.start.x;
    const dy = wall.end.y - wall.start.y;
    const lenSq = dx * dx + dy * dy;
    
    if (lenSq === 0) continue;
    
    let t = ((point.x - wall.start.x) * dx + (point.y - wall.start.y) * dy) / lenSq;
    t = Math.max(0, Math.min(1, t));
    
    const onWall = { x: wall.start.x + t * dx, y: wall.start.y + t * dy };
    const dist = distance(point, onWall);
    
    if (dist < nearestDist) {
      nearestDist = dist;
      nearestOffset = getWallOffsetPoint(wall.start, wall.end, t, wall.thickness, roomCentroid);
    }
  }
  
  return nearestOffset;
}
