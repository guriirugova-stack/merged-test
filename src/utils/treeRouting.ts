/**
 * Tree-Based MEP Routing Algorithm
 * 
 * Implements realistic routing topologies:
 * - Drainage: Gravity-based tree structure flowing to drain stack
 * - Water Supply: Manifold distribution with trunk + branch layout
 * - Electrical: Radial tree from panel (no daisy-chaining)
 * 
 * Uses the track graph system for wall-hugging paths.
 */

import { v4 as uuidv4 } from 'uuid';
import type { 
  Point, 
  Fixture, 
  PlumbingRoute, 
  ElectricalRoute,
  InfrastructureNode,
  PlumbingConnection,
  ElectricalConnection
} from '@/types/floorPlan';
import type { WallSegment, PathPoint } from './pathfinding';
import { findPath, calculatePathLength } from './pathfinding';
import { 
  generateWallHuggingPath, 
  generateCollectorPath,
  generateBranchToCollector,
  findNearestWall,
  clearTrackGraphCache
} from './wallHuggingPath';

// ============================================
// INFRASTRUCTURE NODE GENERATION
// ============================================

export interface InfrastructureLayout {
  drainStack: InfrastructureNode;
  drainCollector: InfrastructureNode;
  waterManifold: InfrastructureNode;
  electricalPanel: InfrastructureNode;
}

/**
 * Generate infrastructure nodes based on existing main connection points
 * and fixture positions
 */
export function generateInfrastructureNodes(
  fixtures: Fixture[],
  walls: WallSegment[],
  mainConnections: {
    waterSupply: { x: number; y: number };
    drainage: { x: number; y: number };
    electrical: { x: number; y: number };
  }
): InfrastructureNode[] {
  const nodes: InfrastructureNode[] = [];
  
  // 1. Drain Stack - at existing drainage connection point
  const drainStack: InfrastructureNode = {
    id: uuidv4(),
    type: 'drain-stack',
    x: mainConnections.drainage.x,
    y: mainConnections.drainage.y,
    label: 'Drain Stack'
  };
  nodes.push(drainStack);
  
  // 2. Water Manifold - at existing water supply point
  const waterManifold: InfrastructureNode = {
    id: uuidv4(),
    type: 'water-manifold',
    x: mainConnections.waterSupply.x,
    y: mainConnections.waterSupply.y,
    label: 'Water Manifold',
    supplyType: 'both'
  };
  nodes.push(waterManifold);
  
  // 3. Electrical Panel - at existing electrical point
  const electricalPanel: InfrastructureNode = {
    id: uuidv4(),
    type: 'electrical-panel',
    x: mainConnections.electrical.x,
    y: mainConnections.electrical.y,
    label: 'Electrical Panel'
  };
  nodes.push(electricalPanel);
  
  // 4. Drain Collector - generated path along walls to drain stack
  const fixturesWithDrainage = fixtures.filter(f => 
    f.plumbingConnections.some(c => c.type === 'drainage')
  );
  
  if (fixturesWithDrainage.length > 0) {
    const fixturePositions = fixturesWithDrainage.map(f => ({ x: f.cx, y: f.cy }));
    const collectorPath = generateCollectorPath(
      fixturePositions,
      { x: drainStack.x, y: drainStack.y },
      walls
    );
    
    const drainCollector: InfrastructureNode = {
      id: uuidv4(),
      type: 'drain-collector',
      x: collectorPath[0]?.x ?? drainStack.x,
      y: collectorPath[0]?.y ?? drainStack.y,
      label: 'Drain Collector',
      collectorPath: collectorPath,
      connectedToNodeId: drainStack.id
    };
    nodes.push(drainCollector);
  }
  
  return nodes;
}

// ============================================
// DRAINAGE ROUTING (Gravity-based tree)
// ============================================

/**
 * Get fixture drainage priority (lower = routes first)
 * Toilets have highest priority (shortest path to stack)
 */
function getDrainagePriority(fixtureType: string): number {
  const priorities: Record<string, number> = {
    'toilet': 1,
    'bidet': 2,
    'sink': 3,
    'kitchen-sink': 3,
    'shower': 4,
    'bathtub': 5,
    'dishwasher': 6
  };
  return priorities[fixtureType] ?? 10;
}

/**
 * Get pipe size based on fixture type
 */
function getDrainPipeSize(fixtureType: string): number {
  const pipeSizes: Record<string, number> = {
    'toilet': 100,      // 100mm for WC
    'bathtub': 50,      // 50mm
    'shower': 50,       // 50mm
    'sink': 40,         // 40mm
    'kitchen-sink': 50, // 50mm
    'bidet': 40,        // 40mm
    'dishwasher': 40    // 40mm
  };
  return pipeSizes[fixtureType] ?? 40;
}

/**
 * Helper to compute connection world position
 */
function getConnectionWorldPos(
  fixture: Fixture,
  conn: PlumbingConnection | ElectricalConnection
): PathPoint {
  const rad = (fixture.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rotatedX = conn.localX * cos - conn.localY * sin;
  const rotatedY = conn.localX * sin + conn.localY * cos;
  return { x: fixture.cx + rotatedX, y: fixture.cy + rotatedY };
}

/**
 * Calculate drainage slope based on distance from fixture to drain stack
 * Standard slope is 2% (2cm drop per 100cm run)
 */
function calculateDrainageSlope(
  routeLength: number,
  fixtureHeightFromFloor: number = 0
): { slopePercent: number; elevationStart: number; elevationEnd: number } {
  // Standard 2% slope for residential drainage
  const slopePercent = 2.0;
  
  // Elevation at fixture (start of route)
  const elevationStart = fixtureHeightFromFloor;
  
  // Calculate drop based on route length
  const drop = (routeLength / 100) * (slopePercent / 100) * 100; // cm
  const elevationEnd = Math.max(0, elevationStart - drop);
  
  return { slopePercent, elevationStart, elevationEnd };
}

/**
 * Route all drainage connections using tree topology
 */
export function routeDrainage(
  fixtures: Fixture[],
  infrastructureNodes: InfrastructureNode[],
  walls: WallSegment[]
): PlumbingRoute[] {
  const routes: PlumbingRoute[] = [];
  
  const drainStack = infrastructureNodes.find(n => n.type === 'drain-stack');
  const drainCollector = infrastructureNodes.find(n => n.type === 'drain-collector');
  
  if (!drainStack) return routes;
  
  // Get fixtures with drainage, sorted by priority
  const fixturesWithDrain = fixtures
    .filter(f => f.plumbingConnections.some(c => c.type === 'drainage'))
    .sort((a, b) => getDrainagePriority(a.type) - getDrainagePriority(b.type));
  
  // If we have a collector, route fixtures to collector, then collector to stack
  const collectorPath = drainCollector?.collectorPath ?? [{ x: drainStack.x, y: drainStack.y }];
  
  // Generate collector route (main horizontal line to stack)
  if (drainCollector && collectorPath.length > 1) {
    const collectorPoints: Point[] = collectorPath.map(p => ({ 
      id: uuidv4(), 
      x: p.x, 
      y: p.y 
    }));
    
    const collectorLength = calculatePathLength(collectorPath);
    const collectorSlope = calculateDrainageSlope(collectorLength, 10);
    
    routes.push({
      id: uuidv4(),
      fixtureId: '', // No fixture - this is infrastructure
      connectionId: '',
      points: collectorPoints,
      type: 'drainage',
      pipeSize: 110, // Main collector is larger
      length: collectorLength,
      isCollectorSegment: true,
      targetNodeId: drainStack.id,
      slopePercent: collectorSlope.slopePercent,
      flowDirection: 'start-to-end',
      elevationStart: collectorSlope.elevationStart,
      elevationEnd: collectorSlope.elevationEnd
    });
  }
  
  // Route each fixture to the collector or directly to stack
  // IMPORTANT: Toilets route DIRECTLY to drain stack (shortest path, largest diameter)
  for (const fixture of fixturesWithDrain) {
    const drainConnections = fixture.plumbingConnections.filter(c => c.type === 'drainage');
    const isToilet = fixture.type === 'toilet';
    
    for (const conn of drainConnections) {
      const fixturePos = getConnectionWorldPos(fixture, conn);
      
      let path: PathPoint[];
      let targetNodeId: string;
      
      if (isToilet) {
        // Toilets ALWAYS route directly to drain stack (priority rule)
        // This ensures shortest path, largest diameter, minimum bends
        path = generateWallHuggingPath(fixturePos, { x: drainStack.x, y: drainStack.y }, walls);
        targetNodeId = drainStack.id;
      } else if (drainCollector && collectorPath.length > 1) {
        // Other fixtures route to collector via short branch
        path = generateBranchToCollector(fixturePos, collectorPath, walls);
        targetNodeId = drainCollector.id;
      } else {
        // Fallback: route directly to drain stack using wall-hugging
        path = generateWallHuggingPath(fixturePos, { x: drainStack.x, y: drainStack.y }, walls);
        targetNodeId = drainStack.id;
      }
      
      const points: Point[] = path.map(p => ({ id: uuidv4(), x: p.x, y: p.y }));
      const routeLength = calculatePathLength(path);
      const fixtureHeight = conn.heightFromFloor ?? 0;
      const slope = calculateDrainageSlope(routeLength, fixtureHeight);
      
      routes.push({
        id: uuidv4(),
        fixtureId: fixture.id,
        connectionId: conn.id,
        points,
        type: 'drainage',
        pipeSize: getDrainPipeSize(fixture.type),
        length: routeLength,
        isBranchRoute: true,
        targetNodeId: targetNodeId,
        slopePercent: slope.slopePercent,
        flowDirection: 'start-to-end',
        elevationStart: slope.elevationStart,
        elevationEnd: slope.elevationEnd
      });
    }
  }
  
  return routes;
}

// ============================================
// WATER SUPPLY ROUTING (Manifold distribution)
// ============================================

/**
 * Route all water supply connections using manifold topology
 */
export function routeWaterSupply(
  fixtures: Fixture[],
  infrastructureNodes: InfrastructureNode[],
  walls: WallSegment[]
): PlumbingRoute[] {
  const routes: PlumbingRoute[] = [];
  
  const waterManifold = infrastructureNodes.find(n => n.type === 'water-manifold');
  if (!waterManifold) return routes;
  
  const manifoldPos: PathPoint = { x: waterManifold.x, y: waterManifold.y };
  
  // Get fixtures with water supply
  const fixturesWithSupply = fixtures.filter(f => 
    f.plumbingConnections.some(c => c.type === 'water-supply')
  );
  
  // Route each fixture from manifold
  for (const fixture of fixturesWithSupply) {
    const supplyConnections = fixture.plumbingConnections.filter(c => c.type === 'water-supply');
    
    for (const conn of supplyConnections) {
      const fixturePos = getConnectionWorldPos(fixture, conn);
      
      // Route from manifold to fixture using wall-hugging
      const path = generateWallHuggingPath(manifoldPos, fixturePos, walls);
      const points: Point[] = path.map(p => ({ id: uuidv4(), x: p.x, y: p.y }));
      
      routes.push({
        id: uuidv4(),
        fixtureId: fixture.id,
        connectionId: conn.id,
        points,
        type: 'water-supply',
        pipeSize: 15, // Standard supply pipe
        length: calculatePathLength(path),
        sourceNodeId: waterManifold.id
      });
    }
  }
  
  return routes;
}

// ============================================
// ELECTRICAL ROUTING (Radial tree from panel)
// ============================================

/**
 * Route all electrical connections using radial tree topology
 * Each device gets its own home run to the panel (no daisy-chaining)
 */
export function routeElectrical(
  fixtures: Fixture[],
  infrastructureNodes: InfrastructureNode[],
  walls: WallSegment[]
): ElectricalRoute[] {
  const routes: ElectricalRoute[] = [];
  
  const electricalPanel = infrastructureNodes.find(n => n.type === 'electrical-panel');
  if (!electricalPanel) return routes;
  
  const panelPos: PathPoint = { x: electricalPanel.x, y: electricalPanel.y };
  
  // Get fixtures with electrical connections
  const fixturesWithElectrical = fixtures.filter(f => f.electricalConnections.length > 0);
  
  // Route each electrical connection from panel (radial - each has own circuit)
  for (const fixture of fixturesWithElectrical) {
    for (const conn of fixture.electricalConnections) {
      const fixturePos = getConnectionWorldPos(fixture, conn);
      
      // Route from panel to fixture using wall-hugging
      const path = generateWallHuggingPath(panelPos, fixturePos, walls);
      const points: Point[] = path.map(p => ({ id: uuidv4(), x: p.x, y: p.y }));
      
      routes.push({
        id: uuidv4(),
        fixtureId: fixture.id,
        connectionId: conn.id,
        points,
        wireGauge: getWireGauge(conn.wattage),
        length: calculatePathLength(path),
        sourceNodeId: electricalPanel.id
      });
    }
  }
  
  return routes;
}

/**
 * Determine wire gauge based on wattage
 */
function getWireGauge(wattage: number): number {
  // At 230V (EU standard)
  if (wattage > 3000) return 10;  // 10 AWG for high-power
  if (wattage > 1500) return 12;  // 12 AWG
  return 14;                       // 14 AWG standard
}

// ============================================
// COMPLETE MEP ROUTING
// ============================================

export interface TreeRoutingResult {
  infrastructureNodes: InfrastructureNode[];
  plumbingRoutes: PlumbingRoute[];
  electricalRoutes: ElectricalRoute[];
}

/**
 * Generate complete MEP routing with tree topology
 */
export function generateTreeRouting(
  fixtures: Fixture[],
  walls: WallSegment[],
  mainConnections: {
    waterSupply: { x: number; y: number };
    drainage: { x: number; y: number };
    electrical: { x: number; y: number };
  },
  existingNodes?: InfrastructureNode[]
): TreeRoutingResult {
  // Clear the track graph cache when walls change to ensure fresh routing
  clearTrackGraphCache();
  
  // Use existing nodes or generate new ones
  const infrastructureNodes = existingNodes?.length 
    ? existingNodes 
    : generateInfrastructureNodes(fixtures, walls, mainConnections);
  
  // Route all systems using tree topology
  const drainageRoutes = routeDrainage(fixtures, infrastructureNodes, walls);
  const supplyRoutes = routeWaterSupply(fixtures, infrastructureNodes, walls);
  const electricalRoutes = routeElectrical(fixtures, infrastructureNodes, walls);
  
  return {
    infrastructureNodes,
    plumbingRoutes: [...drainageRoutes, ...supplyRoutes],
    electricalRoutes
  };
}

// ============================================
// TOPOLOGY VALIDATION
// ============================================

export interface TopologyValidation {
  isValid: boolean;
  errors: string[];
  warnings: string[];
}

/**
 * Validate that routes follow proper tree topology
 */
export function validateTopology(
  plumbingRoutes: PlumbingRoute[],
  electricalRoutes: ElectricalRoute[],
  infrastructureNodes: InfrastructureNode[]
): TopologyValidation {
  const errors: string[] = [];
  const warnings: string[] = [];
  
  // Check drainage - must all flow to drain stack
  const drainStack = infrastructureNodes.find(n => n.type === 'drain-stack');
  const drainCollector = infrastructureNodes.find(n => n.type === 'drain-collector');
  
  const drainageRoutes = plumbingRoutes.filter(r => r.type === 'drainage');
  for (const route of drainageRoutes) {
    if (route.isCollectorSegment) continue; // Skip collector itself
    
    if (!route.targetNodeId) {
      warnings.push(`Drainage route for fixture ${route.fixtureId} has no target node`);
    } else if (route.targetNodeId !== drainStack?.id && route.targetNodeId !== drainCollector?.id) {
      errors.push(`Drainage route for fixture ${route.fixtureId} does not flow to collector or stack`);
    }
  }
  
  // Check water supply - must all originate from manifold
  const waterManifold = infrastructureNodes.find(n => n.type === 'water-manifold');
  const supplyRoutes = plumbingRoutes.filter(r => r.type === 'water-supply');
  
  for (const route of supplyRoutes) {
    if (!route.sourceNodeId) {
      warnings.push(`Water supply route for fixture ${route.fixtureId} has no source node`);
    } else if (route.sourceNodeId !== waterManifold?.id) {
      errors.push(`Water supply route for fixture ${route.fixtureId} does not originate from manifold`);
    }
  }
  
  // Check electrical - must all originate from panel
  const electricalPanel = infrastructureNodes.find(n => n.type === 'electrical-panel');
  
  for (const route of electricalRoutes) {
    if (!route.sourceNodeId) {
      warnings.push(`Electrical route for fixture ${route.fixtureId} has no source node`);
    } else if (route.sourceNodeId !== electricalPanel?.id) {
      errors.push(`Electrical route for fixture ${route.fixtureId} does not originate from panel`);
    }
  }
  
  return {
    isValid: errors.length === 0,
    errors,
    warnings
  };
}