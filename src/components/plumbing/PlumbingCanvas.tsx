import React, { useRef, useEffect, useState, useCallback } from 'react';
import { useFloorPlanContext } from '@/contexts/FloorPlanContext';
import type { Point, PlumbingRoute, ElectricalRoute, Fixture, PlumbingConnection, ElectricalConnection, InfrastructureNode } from '@/types/floorPlan';
import { v4 as uuidv4 } from 'uuid';
import { Lock, AlertTriangle } from 'lucide-react';

interface PlumbingCanvasProps {
  onFixtureSelect: (fixtureId: string | null) => void;
  selectedFixtureId: string | null;
  activeTool: 'select' | 'draw-pipe' | 'draw-wire' | 'edit-route' | 'pan';
  showWaterSupply: boolean;
  showDrainage: boolean;
  showElectrical: boolean;
  showInfrastructure?: boolean;
}

// Helper to compute connection world position (rotated with fixture)
function getConnectionWorldPos(
  fixture: Fixture,
  conn: PlumbingConnection | ElectricalConnection
): { x: number; y: number } {
  const rad = (fixture.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rotatedX = conn.localX * cos - conn.localY * sin;
  const rotatedY = conn.localX * sin + conn.localY * cos;
  return { x: fixture.cx + rotatedX, y: fixture.cy + rotatedY };
}

export const PlumbingCanvas: React.FC<PlumbingCanvasProps> = ({
  onFixtureSelect,
  selectedFixtureId,
  activeTool,
  showWaterSupply,
  showDrainage,
  showElectrical,
  showInfrastructure = true,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const { floorPlan, updateMainConnections, setFloorPlan } = useFloorPlanContext();

  const [offset, setOffset] = useState({ x: 50, y: 50 });
  const [scale, setScale] = useState(1);
  const [isPanning, setIsPanning] = useState(false);
  const [panStart, setPanStart] = useState({ x: 0, y: 0 });
  const [draggingConnection, setDraggingConnection] = useState<'water' | 'drain' | 'electrical' | null>(null);
  const [draggingNode, setDraggingNode] = useState<string | null>(null);
  const [hoveredFixture, setHoveredFixture] = useState<string | null>(null);
  const [hoveredRoute, setHoveredRoute] = useState<string | null>(null);
  const [editingRouteId, setEditingRouteId] = useState<string | null>(null);
  const [editingPointIndex, setEditingPointIndex] = useState<number | null>(null);

  const gridSize = 25;

  const screenToWorld = useCallback((screenX: number, screenY: number): { x: number; y: number } => {
    return {
      x: (screenX - offset.x) / scale,
      y: (screenY - offset.y) / scale
    };
  }, [offset, scale]);

  const worldToScreen = useCallback((worldX: number, worldY: number): { x: number; y: number } => {
    return {
      x: worldX * scale + offset.x,
      y: worldY * scale + offset.y
    };
  }, [offset, scale]);

  // Snap position to nearest wall (with offset into room)
  const snapToNearestWall = useCallback((pos: { x: number; y: number }): { x: number; y: number } => {
    const SERVICE_OFFSET = 20; // 20cm offset from wall
    const SNAP_THRESHOLD = 100; // Only snap if within 100cm of a wall
    
    let nearestDist = Infinity;
    let snappedPos = { ...pos };
    
    for (const wall of floorPlan.walls) {
      const startPoint = floorPlan.points.find(p => p.id === wall.startPointId);
      const endPoint = floorPlan.points.find(p => p.id === wall.endPointId);
      if (!startPoint || !endPoint) continue;
      
      // Project point onto wall line
      const dx = endPoint.x - startPoint.x;
      const dy = endPoint.y - startPoint.y;
      const wallLength = Math.sqrt(dx * dx + dy * dy);
      if (wallLength === 0) continue;
      
      // Normalized wall direction
      const wallDirX = dx / wallLength;
      const wallDirY = dy / wallLength;
      
      // Vector from wall start to position
      const toPointX = pos.x - startPoint.x;
      const toPointY = pos.y - startPoint.y;
      
      // Project position onto wall line (clamped to wall segment)
      const projection = Math.max(0, Math.min(wallLength, toPointX * wallDirX + toPointY * wallDirY));
      
      // Point on wall
      const wallPointX = startPoint.x + wallDirX * projection;
      const wallPointY = startPoint.y + wallDirY * projection;
      
      // Distance from position to wall
      const distToWall = Math.sqrt((pos.x - wallPointX) ** 2 + (pos.y - wallPointY) ** 2);
      
      if (distToWall < nearestDist && distToWall < SNAP_THRESHOLD) {
        nearestDist = distToWall;
        
        // Calculate inward normal (perpendicular to wall, pointing into room)
        // Use room centroid to determine "inside"
        const normalX = -wallDirY;
        const normalY = wallDirX;
        
        // Calculate room centroid
        let centroidX = 0, centroidY = 0;
        for (const p of floorPlan.points) {
          centroidX += p.x;
          centroidY += p.y;
        }
        centroidX /= floorPlan.points.length || 1;
        centroidY /= floorPlan.points.length || 1;
        
        // Check if normal points toward centroid
        const toCentroidX = centroidX - wallPointX;
        const toCentroidY = centroidY - wallPointY;
        const dotProduct = normalX * toCentroidX + normalY * toCentroidY;
        
        // Flip normal if it points away from room
        const inwardNormalX = dotProduct > 0 ? normalX : -normalX;
        const inwardNormalY = dotProduct > 0 ? normalY : -normalY;
        
        // Snap to wall with offset into room
        snappedPos = {
          x: wallPointX + inwardNormalX * SERVICE_OFFSET,
          y: wallPointY + inwardNormalY * SERVICE_OFFSET
        };
      }
    }
    
    return snappedPos;
  }, [floorPlan.walls, floorPlan.points]);

  const findConnectionAt = useCallback((worldX: number, worldY: number): 'water' | 'drain' | 'electrical' | null => {
    const threshold = 20 / scale;
    const { waterSupply, drainage, electrical } = floorPlan.mainConnections;
    
    if (Math.sqrt((worldX - waterSupply.x) ** 2 + (worldY - waterSupply.y) ** 2) < threshold) {
      return 'water';
    }
    if (Math.sqrt((worldX - drainage.x) ** 2 + (worldY - drainage.y) ** 2) < threshold) {
      return 'drain';
    }
    if (Math.sqrt((worldX - electrical.x) ** 2 + (worldY - electrical.y) ** 2) < threshold) {
      return 'electrical';
    }
    return null;
  }, [floorPlan.mainConnections, scale]);

  // Find infrastructure node at world position
  const findInfrastructureNodeAt = useCallback((worldX: number, worldY: number): InfrastructureNode | null => {
    const threshold = 25 / scale;
    for (const node of floorPlan.infrastructureNodes) {
      const dist = Math.sqrt((worldX - node.x) ** 2 + (worldY - node.y) ** 2);
      if (dist < threshold) return node;
    }
    return null;
  }, [floorPlan.infrastructureNodes, scale]);

  // Find fixture at world position using center-based coords
  const findFixtureAt = useCallback((worldX: number, worldY: number) => {
    for (const fixture of [...floorPlan.fixtures].reverse()) {
      const rad = (fixture.rotation * Math.PI) / 180;
      const cos = Math.cos(-rad);
      const sin = Math.sin(-rad);
      
      // Distance from CENTER
      const dx = worldX - fixture.cx;
      const dy = worldY - fixture.cy;
      const localX = dx * cos - dy * sin;
      const localY = dx * sin + dy * cos;
      
      // Check if within half-width/half-depth from center
      if (Math.abs(localX) <= fixture.width / 2 &&
          Math.abs(localY) <= fixture.depth / 2) {
        return fixture;
      }
    }
    return null;
  }, [floorPlan.fixtures]);

  const findRoutePointAt = useCallback((worldX: number, worldY: number, threshold: number = 15) => {
    const allRoutes = [...floorPlan.plumbingRoutes, ...floorPlan.electricalRoutes];
    
    for (const route of allRoutes) {
      for (let i = 0; i < route.points.length; i++) {
        const point = route.points[i];
        const dist = Math.sqrt((worldX - point.x) ** 2 + (worldY - point.y) ** 2);
        if (dist < threshold / scale) {
          return { routeId: route.id, pointIndex: i, isPlumbing: 'type' in route };
        }
      }
    }
    return null;
  }, [floorPlan.plumbingRoutes, floorPlan.electricalRoutes, scale]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const { width, height } = canvas;
    ctx.clearRect(0, 0, width, height);

    // Draw grid
    ctx.strokeStyle = 'hsl(var(--border))';
    ctx.lineWidth = 0.5;
    const gridStart = screenToWorld(0, 0);
    const gridEnd = screenToWorld(width, height);
    
    for (let x = Math.floor(gridStart.x / gridSize) * gridSize; x <= gridEnd.x; x += gridSize) {
      const screenX = worldToScreen(x, 0).x;
      ctx.beginPath();
      ctx.moveTo(screenX, 0);
      ctx.lineTo(screenX, height);
      ctx.stroke();
    }
    
    for (let y = Math.floor(gridStart.y / gridSize) * gridSize; y <= gridEnd.y; y += gridSize) {
      const screenY = worldToScreen(0, y).y;
      ctx.beginPath();
      ctx.moveTo(0, screenY);
      ctx.lineTo(width, screenY);
      ctx.stroke();
    }

    // Draw walls (background context)
    ctx.globalAlpha = 0.4;
    floorPlan.walls.forEach(wall => {
      const startPoint = floorPlan.points.find(p => p.id === wall.startPointId);
      const endPoint = floorPlan.points.find(p => p.id === wall.endPointId);
      if (!startPoint || !endPoint) return;

      const start = worldToScreen(startPoint.x, startPoint.y);
      const end = worldToScreen(endPoint.x, endPoint.y);

      ctx.strokeStyle = 'hsl(var(--foreground))';
      ctx.lineWidth = wall.thickness * scale;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(end.x, end.y);
      ctx.stroke();
    });
    ctx.globalAlpha = 1;

    // Draw plumbing routes
    if (showWaterSupply) {
      floorPlan.plumbingRoutes
        .filter(r => r.type === 'water-supply')
        .forEach(route => drawRoute(ctx, route, '#3b82f6', route.id === hoveredRoute));
    }
    
    if (showDrainage) {
      floorPlan.plumbingRoutes
        .filter(r => r.type === 'drainage')
        .forEach(route => drawRoute(ctx, route, '#92400e', route.id === hoveredRoute));
    }

    // Draw electrical routes
    if (showElectrical) {
      floorPlan.electricalRoutes.forEach(route => 
        drawRoute(ctx, route, '#eab308', route.id === hoveredRoute)
      );
    }

    // Draw fixtures (center-based rendering)
    floorPlan.fixtures.forEach(fixture => {
      const pos = worldToScreen(fixture.cx, fixture.cy);
      const isSelected = selectedFixtureId === fixture.id;
      const isHovered = hoveredFixture === fixture.id;
      
      const hw = (fixture.width * scale) / 2;
      const hh = (fixture.depth * scale) / 2;
      
      ctx.save();
      ctx.translate(pos.x, pos.y);  // Move to CENTER
      ctx.rotate(fixture.rotation * Math.PI / 180);
      
      ctx.fillStyle = isSelected 
        ? 'hsl(var(--primary) / 0.3)' 
        : isHovered
          ? 'hsl(var(--primary) / 0.2)'
          : 'hsl(var(--accent))';
      ctx.strokeStyle = isSelected ? 'hsl(var(--primary))' : 'hsl(var(--foreground))';
      ctx.lineWidth = 2;
      
      ctx.fillRect(-hw, -hh, fixture.width * scale, fixture.depth * scale);
      ctx.strokeRect(-hw, -hh, fixture.width * scale, fixture.depth * scale);
      
      // Connection points (localX/localY are relative to center)
      if (showWaterSupply || showDrainage) {
        fixture.plumbingConnections.forEach(conn => {
          const hasRoute = floorPlan.plumbingRoutes.some(
            r => r.fixtureId === fixture.id && r.connectionId === conn.id
          );
          ctx.fillStyle = conn.type === 'water-supply' ? '#3b82f6' : '#92400e';
          ctx.strokeStyle = hasRoute ? '#22c55e' : '#ef4444';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(conn.localX * scale, conn.localY * scale, 6, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        });
      }

      if (showElectrical) {
        fixture.electricalConnections.forEach(conn => {
          const hasRoute = floorPlan.electricalRoutes.some(
            r => r.fixtureId === fixture.id && r.connectionId === conn.id
          );
          ctx.fillStyle = '#eab308';
          ctx.strokeStyle = hasRoute ? '#22c55e' : '#ef4444';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(conn.localX * scale, conn.localY * scale, 6, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        });
      }

      // Fixture label
      ctx.fillStyle = 'hsl(var(--foreground))';
      ctx.font = `${Math.max(9, 10 * scale)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(fixture.type, 0, 0);

      ctx.restore();
    });

    // Draw main connection points
    drawMainConnection(ctx, floorPlan.mainConnections.waterSupply, '#3b82f6', '💧', 'Water Supply', showWaterSupply);
    drawMainConnection(ctx, floorPlan.mainConnections.drainage, '#92400e', '🚰', 'Drainage', showDrainage);
    drawMainConnection(ctx, floorPlan.mainConnections.electrical, '#eab308', '⚡', 'Electrical', showElectrical);

    // Draw infrastructure nodes
    if (showInfrastructure) {
      floorPlan.infrastructureNodes.forEach(node => {
        drawInfrastructureNode(ctx, node);
      });
    }

    // Instructions
    if (floorPlan.fixtures.length === 0) {
      ctx.fillStyle = 'hsl(var(--muted-foreground))';
      ctx.font = '14px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Add fixtures first, then configure plumbing/electrical routes', width / 2, height / 2);
    }
  }, [floorPlan, offset, scale, selectedFixtureId, hoveredFixture, hoveredRoute, showWaterSupply, showDrainage, showElectrical, showInfrastructure, screenToWorld, worldToScreen]);

  // Draw infrastructure node with distinct symbol
  const drawInfrastructureNode = (ctx: CanvasRenderingContext2D, node: InfrastructureNode) => {
    const screen = worldToScreen(node.x, node.y);
    const isDragging = draggingNode === node.id;
    
    ctx.save();
    
    // Draw based on node type
    switch (node.type) {
      case 'drain-stack':
        // Vertical pipe symbol - brown square with pipe icon
        ctx.fillStyle = isDragging ? '#b45309' : '#92400e';
        ctx.strokeStyle = 'hsl(var(--background))';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(screen.x - 14, screen.y - 14, 28, 28, 4);
        ctx.fill();
        ctx.stroke();
        // Pipe symbol
        ctx.fillStyle = 'white';
        ctx.font = 'bold 14px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('⬇', screen.x, screen.y);
        break;
        
      case 'water-manifold':
        // Manifold symbol - blue diamond
        ctx.fillStyle = isDragging ? '#2563eb' : '#3b82f6';
        ctx.strokeStyle = 'hsl(var(--background))';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(screen.x, screen.y - 16);
        ctx.lineTo(screen.x + 16, screen.y);
        ctx.lineTo(screen.x, screen.y + 16);
        ctx.lineTo(screen.x - 16, screen.y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Water drops
        ctx.fillStyle = 'white';
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('M', screen.x, screen.y);
        break;
        
      case 'electrical-panel':
        // Panel symbol - yellow/orange rectangle
        ctx.fillStyle = isDragging ? '#ca8a04' : '#eab308';
        ctx.strokeStyle = 'hsl(var(--background))';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(screen.x - 12, screen.y - 16, 24, 32, 3);
        ctx.fill();
        ctx.stroke();
        // Lightning bolt
        ctx.fillStyle = 'white';
        ctx.font = 'bold 14px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('⚡', screen.x, screen.y);
        break;
        
      case 'drain-collector':
        // Draw collector path if available
        if (node.collectorPath && node.collectorPath.length > 1) {
          ctx.strokeStyle = '#92400e';
          ctx.lineWidth = 6;
          ctx.lineCap = 'round';
          ctx.setLineDash([]);
          ctx.beginPath();
          const pathStart = worldToScreen(node.collectorPath[0].x, node.collectorPath[0].y);
          ctx.moveTo(pathStart.x, pathStart.y);
          for (let i = 1; i < node.collectorPath.length; i++) {
            const pt = worldToScreen(node.collectorPath[i].x, node.collectorPath[i].y);
            ctx.lineTo(pt.x, pt.y);
          }
          ctx.stroke();
        }
        // Small collector icon
        ctx.fillStyle = '#78350f';
        ctx.beginPath();
        ctx.arc(screen.x, screen.y, 8, 0, Math.PI * 2);
        ctx.fill();
        break;
    }
    
    // Draw label below (except for collector)
    if (node.type !== 'drain-collector' && node.label) {
      ctx.fillStyle = 'hsl(var(--foreground))';
      ctx.font = 'bold 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(node.label, screen.x, screen.y + 20);
    }
    
    ctx.restore();
  };

  // Calculate line width based on pipe diameter
  const getPipeLineWidth = (pipeSize: number, isHovered: boolean, isManual: boolean): number => {
    // Base widths: 100mm = 6px, 75mm = 5px, 50mm = 4px, 40mm = 3.5px, 25mm = 3px, 15mm = 2.5px
    const baseWidth = pipeSize >= 100 ? 6 : pipeSize >= 75 ? 5 : pipeSize >= 50 ? 4 : pipeSize >= 40 ? 3.5 : pipeSize >= 25 ? 3 : 2.5;
    if (isHovered) return baseWidth + 2;
    if (isManual) return baseWidth + 1;
    return baseWidth;
  };

  // Draw valve symbol at a specific position
  const drawValve = (ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, color: string, type: 'shutoff' | 'gate' | 'check') => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    
    if (type === 'shutoff' || type === 'gate') {
      // Gate/shutoff valve - bowtie shape
      ctx.fillStyle = 'hsl(var(--background))';
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      
      // Left triangle
      ctx.beginPath();
      ctx.moveTo(-8, 0);
      ctx.lineTo(0, -6);
      ctx.lineTo(0, 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      
      // Right triangle
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.lineTo(0, -6);
      ctx.lineTo(0, 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      
      // Handle on top
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -6);
      ctx.lineTo(0, -10);
      ctx.stroke();
      
      // Handle crossbar
      ctx.beginPath();
      ctx.moveTo(-4, -10);
      ctx.lineTo(4, -10);
      ctx.stroke();
    } else if (type === 'check') {
      // Check valve - arrow in circle
      ctx.fillStyle = 'hsl(var(--background))';
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      
      // Arrow
      ctx.beginPath();
      ctx.moveTo(-4, 0);
      ctx.lineTo(4, 0);
      ctx.moveTo(2, -3);
      ctx.lineTo(4, 0);
      ctx.lineTo(2, 3);
      ctx.stroke();
    }
    
    ctx.restore();
  };

  // Detect junction points (where route changes direction significantly)
  const findJunctionPoints = (points: { x: number; y: number }[]): { x: number; y: number; angle: number }[] => {
    const junctions: { x: number; y: number; angle: number }[] = [];
    if (points.length < 3) return junctions;
    
    for (let i = 1; i < points.length - 1; i++) {
      const p1 = points[i - 1];
      const p2 = points[i];
      const p3 = points[i + 1];
      
      const angle1 = Math.atan2(p2.y - p1.y, p2.x - p1.x);
      const angle2 = Math.atan2(p3.y - p2.y, p3.x - p2.x);
      let angleDiff = Math.abs(angle2 - angle1);
      if (angleDiff > Math.PI) angleDiff = 2 * Math.PI - angleDiff;
      
      // Junction at significant turns (> 30 degrees)
      if (angleDiff > Math.PI / 6) {
        junctions.push({ x: p2.x, y: p2.y, angle: (angle1 + angle2) / 2 });
      }
    }
    
    return junctions;
  };

  const drawRoute = (ctx: CanvasRenderingContext2D, route: PlumbingRoute | ElectricalRoute, color: string, isHovered: boolean) => {
    if (route.points.length < 2) return;

    const isManual = route.isManual;
    const hasWarning = route.hasWarning;
    const isDrainage = 'type' in route && route.type === 'drainage';
    const isWaterSupply = 'type' in route && route.type === 'water-supply';
    const slopePercent = 'slopePercent' in route ? route.slopePercent : undefined;
    const pipeSize = 'pipeSize' in route ? route.pipeSize : 0;

    // Route line color - red if warning/error
    ctx.strokeStyle = hasWarning ? '#ef4444' : color;
    
    // Variable line width based on pipe diameter
    ctx.lineWidth = pipeSize > 0 ? getPipeLineWidth(pipeSize, isHovered, isManual ?? false) : (isHovered ? 5 : isManual ? 4 : 3);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    
    // Different line style for manual routes
    if (isManual) {
      ctx.setLineDash([12, 6]); // Dashed line for manual
    } else if (isDrainage) {
      ctx.setLineDash([]);
    } else if ('wireGauge' in route) {
      ctx.setLineDash([8, 4]);
    } else {
      ctx.setLineDash([4, 2]);
    }

    ctx.beginPath();
    const first = worldToScreen(route.points[0].x, route.points[0].y);
    ctx.moveTo(first.x, first.y);
    
    for (let i = 1; i < route.points.length; i++) {
      const point = worldToScreen(route.points[i].x, route.points[i].y);
      ctx.lineTo(point.x, point.y);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // Draw valve symbols at junction points for plumbing routes
    if ((isDrainage || isWaterSupply) && pipeSize > 0) {
      // Draw shutoff valve near the fixture (first point after start)
      if (route.points.length >= 2) {
        const p1 = route.points[0];
        const p2 = route.points[1];
        const screen1 = worldToScreen(p1.x, p1.y);
        const screen2 = worldToScreen(p2.x, p2.y);
        const angle = Math.atan2(screen2.y - screen1.y, screen2.x - screen1.x);
        
        // Position valve 25% along first segment
        const valveX = screen1.x + (screen2.x - screen1.x) * 0.25;
        const valveY = screen1.y + (screen2.y - screen1.y) * 0.25;
        
        drawValve(ctx, valveX, valveY, angle, color, isWaterSupply ? 'shutoff' : 'check');
      }
      
      // Draw valves at major junction points
      const junctions = findJunctionPoints(route.points);
      junctions.forEach((junction, idx) => {
        const screen = worldToScreen(junction.x, junction.y);
        // Alternate between gate and shutoff valves at junctions
        drawValve(ctx, screen.x, screen.y, junction.angle, color, idx % 2 === 0 ? 'gate' : 'shutoff');
      });
    }

    // Draw slope indicators for drainage routes
    if (isDrainage && slopePercent && showDrainage) {
      drawDrainageSlopeIndicators(ctx, route as PlumbingRoute);
    }

    // Draw pipe size label near start of route
    if (pipeSize > 0 && (isWaterSupply || isDrainage)) {
      const startScreen = worldToScreen(route.points[0].x, route.points[0].y);
      ctx.save();
      ctx.fillStyle = 'hsl(var(--background))';
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      const sizeLabel = `Ø${pipeSize}`;
      ctx.font = 'bold 8px sans-serif';
      const textWidth = ctx.measureText(sizeLabel).width;
      ctx.beginPath();
      ctx.roundRect(startScreen.x - textWidth / 2 - 3, startScreen.y + 8, textWidth + 6, 12, 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(sizeLabel, startScreen.x, startScreen.y + 14);
      ctx.restore();
    }

    // Draw edit points if route is being edited or hovered
    if (editingRouteId === route.id || isHovered) {
      route.points.forEach((point, idx) => {
        const screen = worldToScreen(point.x, point.y);
        ctx.fillStyle = editingPointIndex === idx ? 'hsl(var(--primary))' : color;
        ctx.strokeStyle = 'hsl(var(--background))';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(screen.x, screen.y, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });
    }

    // Draw manual/warning indicators at route midpoint
    if (isManual || hasWarning) {
      const midIdx = Math.floor(route.points.length / 2);
      const midPoint = route.points[midIdx];
      const screen = worldToScreen(midPoint.x, midPoint.y);
      
      // Draw indicator background
      ctx.fillStyle = hasWarning ? '#fef2f2' : '#fffbeb';
      ctx.strokeStyle = hasWarning ? '#ef4444' : '#f59e0b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(screen.x, screen.y - 20, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      
      // Draw icon (lock or warning)
      ctx.fillStyle = hasWarning ? '#ef4444' : '#f59e0b';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(hasWarning ? '!' : '🔒', screen.x, screen.y - 20);
    }
  };

  // Draw slope indicators along drainage routes
  const drawDrainageSlopeIndicators = (ctx: CanvasRenderingContext2D, route: PlumbingRoute) => {
    const slopePercent = route.slopePercent ?? 2;
    const points = route.points;
    
    if (points.length < 2) return;
    
    // Draw flow arrows along the route every ~80px
    const arrowSpacing = 80;
    let accumulatedDist = 0;
    
    for (let i = 1; i < points.length; i++) {
      const p1 = points[i - 1];
      const p2 = points[i];
      const screen1 = worldToScreen(p1.x, p1.y);
      const screen2 = worldToScreen(p2.x, p2.y);
      
      const segmentDist = Math.sqrt((screen2.x - screen1.x) ** 2 + (screen2.y - screen1.y) ** 2);
      const angle = Math.atan2(screen2.y - screen1.y, screen2.x - screen1.x);
      
      // Draw arrows along this segment
      let segmentAccum = 0;
      while (segmentAccum + (arrowSpacing - accumulatedDist) < segmentDist) {
        segmentAccum += arrowSpacing - accumulatedDist;
        accumulatedDist = 0;
        
        const t = segmentAccum / segmentDist;
        const arrowX = screen1.x + (screen2.x - screen1.x) * t;
        const arrowY = screen1.y + (screen2.y - screen1.y) * t;
        
        // Draw small arrow
        ctx.save();
        ctx.translate(arrowX, arrowY);
        ctx.rotate(angle);
        ctx.fillStyle = '#92400e';
        ctx.beginPath();
        ctx.moveTo(6, 0);
        ctx.lineTo(-3, -4);
        ctx.lineTo(-3, 4);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      
      accumulatedDist += segmentDist - segmentAccum;
    }
    
    // Draw slope percentage label at midpoint
    const midIdx = Math.floor(points.length / 2);
    const midPoint = points[midIdx];
    const screen = worldToScreen(midPoint.x, midPoint.y);
    
    // Only show label if not overlapping with warning indicator
    if (!route.isManual && !route.hasWarning) {
      ctx.save();
      ctx.fillStyle = '#fffbeb';
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 1;
      
      // Background pill
      const label = `↘${slopePercent.toFixed(1)}%`;
      ctx.font = 'bold 9px sans-serif';
      const textWidth = ctx.measureText(label).width;
      
      ctx.beginPath();
      ctx.roundRect(screen.x - textWidth / 2 - 4, screen.y - 25, textWidth + 8, 14, 3);
      ctx.fill();
      ctx.stroke();
      
      // Text
      ctx.fillStyle = '#92400e';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, screen.x, screen.y - 18);
      ctx.restore();
    }
  };

  const drawMainConnection = (
    ctx: CanvasRenderingContext2D, 
    pos: { x: number; y: number }, 
    color: string, 
    emoji: string, 
    label: string,
    show: boolean
  ) => {
    if (!show) return;
    
    const screen = worldToScreen(pos.x, pos.y);
    
    // Connection circle
    ctx.fillStyle = color;
    ctx.strokeStyle = 'hsl(var(--background))';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(screen.x, screen.y, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    
    // Emoji
    ctx.font = '14px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(emoji, screen.x, screen.y);
    
    // Label
    ctx.fillStyle = 'hsl(var(--foreground))';
    ctx.font = 'bold 10px sans-serif';
    ctx.fillText(label, screen.x, screen.y + 26);
  };

  // Resize handling
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const resizeObserver = new ResizeObserver(() => {
      canvas.width = container.clientWidth;
      canvas.height = container.clientHeight;
      draw();
    });

    resizeObserver.observe(container);
    return () => resizeObserver.disconnect();
  }, [draw]);

  useEffect(() => {
    draw();
  }, [draw]);

  const handleMouseDown = (e: React.MouseEvent) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;

    if (e.button === 1 || activeTool === 'pan') {
      e.preventDefault();
      setIsPanning(true);
      setPanStart({ x: e.clientX - offset.x, y: e.clientY - offset.y });
      return;
    }

    const screenX = e.clientX - rect.left;
    const screenY = e.clientY - rect.top;
    const world = screenToWorld(screenX, screenY);

    // Check for infrastructure node drag
    if (showInfrastructure && activeTool === 'select') {
      const node = findInfrastructureNodeAt(world.x, world.y);
      if (node && node.type !== 'drain-collector') {
        setDraggingNode(node.id);
        return;
      }
    }

    // Check for main connection point drag
    const connection = findConnectionAt(world.x, world.y);
    if (connection && activeTool === 'select') {
      setDraggingConnection(connection);
      return;
    }

    // Check for route point drag
    if (activeTool === 'edit-route') {
      const routePoint = findRoutePointAt(world.x, world.y);
      if (routePoint) {
        setEditingRouteId(routePoint.routeId);
        setEditingPointIndex(routePoint.pointIndex);
        return;
      }
    }

    // Check for fixture selection
    const fixture = findFixtureAt(world.x, world.y);
    if (fixture) {
      onFixtureSelect(fixture.id);
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;

    if (isPanning) {
      setOffset({
        x: e.clientX - panStart.x,
        y: e.clientY - panStart.y
      });
      return;
    }

    const screenX = e.clientX - rect.left;
    const screenY = e.clientY - rect.top;
    const world = screenToWorld(screenX, screenY);

    // Handle dragging infrastructure nodes - snap to walls instead of grid
    if (draggingNode) {
      const snapped = snapToNearestWall(world);
      
      setFloorPlan(prev => {
        const node = prev.infrastructureNodes.find(n => n.id === draggingNode);
        if (!node) return prev;
        
        // Update node position
        const updatedNodes = prev.infrastructureNodes.map(n =>
          n.id === draggingNode ? { ...n, x: snapped.x, y: snapped.y } : n
        );
        
        // Sync with main connections based on node type
        let updatedConnections = prev.mainConnections;
        if (node.type === 'drain-stack') {
          updatedConnections = { ...updatedConnections, drainage: { x: snapped.x, y: snapped.y } };
        } else if (node.type === 'water-manifold') {
          updatedConnections = { ...updatedConnections, waterSupply: { x: snapped.x, y: snapped.y } };
        } else if (node.type === 'electrical-panel') {
          updatedConnections = { ...updatedConnections, electrical: { x: snapped.x, y: snapped.y } };
        }
        
        return {
          ...prev,
          infrastructureNodes: updatedNodes,
          mainConnections: updatedConnections
        };
      });
      return;
    }

    // Handle dragging main connection points - snap to walls instead of grid
    if (draggingConnection) {
      const snapped = snapToNearestWall(world);
      
      if (draggingConnection === 'water') {
        updateMainConnections({ waterSupply: { x: snapped.x, y: snapped.y } });
      } else if (draggingConnection === 'drain') {
        updateMainConnections({ drainage: { x: snapped.x, y: snapped.y } });
      } else if (draggingConnection === 'electrical') {
        updateMainConnections({ electrical: { x: snapped.x, y: snapped.y } });
      }
      return;
    }

    // Handle route point editing
    if (editingRouteId && editingPointIndex !== null) {
      const snappedX = Math.round(world.x / gridSize) * gridSize;
      const snappedY = Math.round(world.y / gridSize) * gridSize;
      
      setFloorPlan(prev => {
        const isPlumbing = prev.plumbingRoutes.some(r => r.id === editingRouteId);
        
        if (isPlumbing) {
          return {
            ...prev,
            plumbingRoutes: prev.plumbingRoutes.map(route => {
              if (route.id !== editingRouteId) return route;
              const newPoints = [...route.points];
              newPoints[editingPointIndex] = { ...newPoints[editingPointIndex], x: snappedX, y: snappedY };
              return { ...route, points: newPoints, isManual: true };
            })
          };
        } else {
          return {
            ...prev,
            electricalRoutes: prev.electricalRoutes.map(route => {
              if (route.id !== editingRouteId) return route;
              const newPoints = [...route.points];
              newPoints[editingPointIndex] = { ...newPoints[editingPointIndex], x: snappedX, y: snappedY };
              return { ...route, points: newPoints, isManual: true };
            })
          };
        }
      });
      return;
    }

    // Hover detection
    const fixture = findFixtureAt(world.x, world.y);
    setHoveredFixture(fixture?.id || null);
  };

  const handleMouseUp = () => {
    // Trigger route recalculation if we were dragging a node
    if (draggingNode) {
      // Routes will recalculate via useEffect watching mainConnections
    }
    
    setIsPanning(false);
    setDraggingConnection(null);
    setDraggingNode(null);
    setEditingPointIndex(null);
  };

  const handleClick = (e: React.MouseEvent) => {
    if (draggingConnection || editingPointIndex !== null) return;
    
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;

    const screenX = e.clientX - rect.left;
    const screenY = e.clientY - rect.top;
    const world = screenToWorld(screenX, screenY);
    
    const fixture = findFixtureAt(world.x, world.y);
    onFixtureSelect(fixture?.id || null);
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;

    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;
    const worldBefore = screenToWorld(mouseX, mouseY);
    
    const zoomFactor = e.deltaY > 0 ? 0.9 : 1.1;
    const newScale = Math.min(Math.max(scale * zoomFactor, 0.1), 5);
    
    setScale(newScale);
    setOffset({
      x: mouseX - worldBefore.x * newScale,
      y: mouseY - worldBefore.y * newScale
    });
  };

  return (
    <div 
      ref={containerRef} 
      className="w-full h-full overflow-hidden bg-muted/30"
      style={{ 
        cursor: isPanning ? 'grabbing' : 
                activeTool === 'pan' ? 'grab' :
                draggingConnection || draggingNode ? 'move' : 
                activeTool === 'edit-route' ? 'crosshair' :
                hoveredFixture ? 'pointer' : 'default' 
      }}
    >
      <canvas
        ref={canvasRef}
        onClick={handleClick}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => { setIsPanning(false); setHoveredFixture(null); setDraggingConnection(null); setDraggingNode(null); setEditingPointIndex(null); }}
        onWheel={handleWheel}
        onContextMenu={(e) => e.preventDefault()}
      />
    </div>
  );
};
