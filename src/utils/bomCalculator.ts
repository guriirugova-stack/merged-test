/**
 * MEP Bill of Materials Calculator
 * 
 * Aggregates pipe lengths by diameter, wire lengths by gauge, 
 * and counts fittings based on route geometry.
 */

import type { PlumbingRoute, ElectricalRoute, Point } from '@/types/floorPlan';

export interface PipeMaterial {
  type: 'water-supply' | 'drainage';
  diameter: number;  // mm
  material: string;
  length: number;    // meters
}

export interface WireMaterial {
  gauge: number;     // AWG
  type: string;
  length: number;    // meters
}

export interface FittingCount {
  type: string;
  material: string;
  diameter?: number;
  count: number;
}

export interface MEPBillOfMaterials {
  pipes: PipeMaterial[];
  wires: WireMaterial[];
  fittings: FittingCount[];
  summary: {
    totalPipeLength: number;
    totalWireLength: number;
    totalElbows: number;
    totalTees: number;
    totalCouplings: number;
  };
  generatedAt: string;
}

/**
 * Calculate angle between three points (in degrees)
 */
function calculateAngle(p1: Point, p2: Point, p3: Point): number {
  const v1 = { x: p1.x - p2.x, y: p1.y - p2.y };
  const v2 = { x: p3.x - p2.x, y: p3.y - p2.y };
  
  const dot = v1.x * v2.x + v1.y * v2.y;
  const mag1 = Math.sqrt(v1.x ** 2 + v1.y ** 2);
  const mag2 = Math.sqrt(v2.x ** 2 + v2.y ** 2);
  
  if (mag1 === 0 || mag2 === 0) return 180;
  
  const cos = Math.max(-1, Math.min(1, dot / (mag1 * mag2)));
  return Math.acos(cos) * (180 / Math.PI);
}

/**
 * Count fittings based on route points
 * - Sharp turns (< 120°) = elbow
 * - Medium turns (120-160°) = 45° elbow
 * - Routes connecting to collectors = tee
 */
function countRouteFittings(
  points: Point[],
  pipeSize: number,
  type: 'water-supply' | 'drainage',
  isBranchRoute?: boolean,
  isCollectorSegment?: boolean
): { elbows90: number; elbows45: number; tees: number; couplings: number } {
  let elbows90 = 0;
  let elbows45 = 0;
  let tees = 0;
  const couplings = 0;

  // Count turns at each intermediate point
  for (let i = 1; i < points.length - 1; i++) {
    const angle = calculateAngle(points[i - 1], points[i], points[i + 1]);
    
    if (angle < 100) {
      elbows90++;
    } else if (angle < 160) {
      elbows45++;
    }
  }

  // Branch routes connect to collectors via tee
  if (isBranchRoute && !isCollectorSegment) {
    tees++;
  }

  return { elbows90, elbows45, tees, couplings };
}

/**
 * Get material type for pipe
 */
function getPipeMaterial(type: 'water-supply' | 'drainage', diameter: number): string {
  if (type === 'drainage') {
    return diameter >= 75 ? 'PVC-U' : 'PVC-U';
  }
  return diameter <= 20 ? 'PEX' : 'Copper';
}

/**
 * Get wire type based on gauge
 */
function getWireType(gauge: number): string {
  if (gauge <= 10) return 'THHN 10 AWG';
  if (gauge <= 12) return 'Romex 12/2';
  return 'Romex 14/2';
}

/**
 * Calculate complete MEP Bill of Materials
 */
export function calculateMEPBillOfMaterials(
  plumbingRoutes: PlumbingRoute[],
  electricalRoutes: ElectricalRoute[]
): MEPBillOfMaterials {
  // Aggregate pipes by type and diameter
  const pipeMap = new Map<string, PipeMaterial>();
  
  for (const route of plumbingRoutes) {
    const key = `${route.type}-${route.pipeSize}`;
    const existing = pipeMap.get(key);
    const length = route.length / 100; // cm to m
    
    if (existing) {
      existing.length += length;
    } else {
      pipeMap.set(key, {
        type: route.type,
        diameter: route.pipeSize,
        material: getPipeMaterial(route.type, route.pipeSize),
        length
      });
    }
  }

  // Aggregate wires by gauge
  const wireMap = new Map<number, WireMaterial>();
  
  for (const route of electricalRoutes) {
    const existing = wireMap.get(route.wireGauge);
    const length = route.length / 100; // cm to m
    
    if (existing) {
      existing.length += length;
    } else {
      wireMap.set(route.wireGauge, {
        gauge: route.wireGauge,
        type: getWireType(route.wireGauge),
        length
      });
    }
  }

  // Count fittings
  const fittingMap = new Map<string, FittingCount>();
  
  const addFitting = (type: string, material: string, diameter?: number) => {
    const key = `${type}-${material}-${diameter ?? 'none'}`;
    const existing = fittingMap.get(key);
    
    if (existing) {
      existing.count++;
    } else {
      fittingMap.set(key, { type, material, diameter, count: 1 });
    }
  };

  // Count plumbing fittings
  for (const route of plumbingRoutes) {
    const { elbows90, elbows45, tees } = countRouteFittings(
      route.points,
      route.pipeSize,
      route.type,
      route.isBranchRoute,
      route.isCollectorSegment
    );
    
    const material = getPipeMaterial(route.type, route.pipeSize);
    
    for (let i = 0; i < elbows90; i++) {
      addFitting('90° Elbow', material, route.pipeSize);
    }
    for (let i = 0; i < elbows45; i++) {
      addFitting('45° Elbow', material, route.pipeSize);
    }
    for (let i = 0; i < tees; i++) {
      addFitting('Tee', material, route.pipeSize);
    }
    
    // Connection fitting at fixture end (if not collector)
    if (route.fixtureId && !route.isCollectorSegment) {
      addFitting('Coupling', material, route.pipeSize);
    }
  }

  // Count electrical fittings (junction boxes at turns)
  for (const route of electricalRoutes) {
    const points = route.points;
    let junctionBoxes = 0;
    
    for (let i = 1; i < points.length - 1; i++) {
      const angle = calculateAngle(points[i - 1], points[i], points[i + 1]);
      if (angle < 120) {
        junctionBoxes++;
      }
    }
    
    // End box at fixture
    if (route.fixtureId) {
      addFitting('Outlet/Switch Box', 'Plastic', undefined);
    }
    
    for (let i = 0; i < junctionBoxes; i++) {
      addFitting('Junction Box', 'Metal', undefined);
    }
  }

  // Build output arrays
  const pipes = Array.from(pipeMap.values()).sort((a, b) => {
    if (a.type !== b.type) return a.type.localeCompare(b.type);
    return b.diameter - a.diameter;
  });

  const wires = Array.from(wireMap.values()).sort((a, b) => a.gauge - b.gauge);

  const fittings = Array.from(fittingMap.values()).sort((a, b) => {
    if (a.type !== b.type) return a.type.localeCompare(b.type);
    return (b.diameter ?? 0) - (a.diameter ?? 0);
  });

  // Calculate summary totals
  const totalPipeLength = pipes.reduce((sum, p) => sum + p.length, 0);
  const totalWireLength = wires.reduce((sum, w) => sum + w.length, 0);
  const totalElbows = fittings
    .filter(f => f.type.includes('Elbow'))
    .reduce((sum, f) => sum + f.count, 0);
  const totalTees = fittings
    .filter(f => f.type === 'Tee')
    .reduce((sum, f) => sum + f.count, 0);
  const totalCouplings = fittings
    .filter(f => f.type === 'Coupling' || f.type.includes('Box'))
    .reduce((sum, f) => sum + f.count, 0);

  return {
    pipes,
    wires,
    fittings,
    summary: {
      totalPipeLength,
      totalWireLength,
      totalElbows,
      totalTees,
      totalCouplings
    },
    generatedAt: new Date().toISOString()
  };
}
