/**
 * Service Elevation View (Behind-the-Wall / X-Ray View)
 * 
 * Shows a schematic view of what happens inside the wall cavity:
 * - Vertical drain stack
 * - Horizontal drain collector (with slope indication)
 * - Water supply risers (hot/cold)
 * - Electrical conduits
 * - Stud/framing grid overlay
 * 
 * This is a simplified schematic - no textures, just geometry and labels.
 */

import React, { useRef, useEffect, useCallback, useMemo } from 'react';
import { useFloorPlanContext } from '@/contexts/FloorPlanContext';
import type { Wall, InfrastructureNode, PlumbingRoute, ElectricalRoute } from '@/types/floorPlan';
import { DEFAULT_CONNECTION_HEIGHTS } from '@/types/floorPlan';
import { Badge } from '@/components/ui/badge';

interface ServiceElevationProps {
  selectedWallId: string | null;
}

export const ServiceElevation: React.FC<ServiceElevationProps> = ({
  selectedWallId,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const { floorPlan } = useFloorPlanContext();

  // Constants
  const STUD_SPACING = 40; // 40cm typical stud spacing
  const STUD_WIDTH = 4;    // 4cm stud width

  // Find selected wall
  const selectedWall = useMemo(() => {
    if (!selectedWallId) return null;
    return floorPlan.walls.find(w => w.id === selectedWallId) || null;
  }, [floorPlan.walls, selectedWallId]);

  // Get wall geometry
  const wallGeometry = useMemo(() => {
    if (!selectedWall) return null;
    
    const startPoint = floorPlan.points.find(p => p.id === selectedWall.startPointId);
    const endPoint = floorPlan.points.find(p => p.id === selectedWall.endPointId);
    
    if (!startPoint || !endPoint) return null;
    
    const dx = endPoint.x - startPoint.x;
    const dy = endPoint.y - startPoint.y;
    const length = Math.sqrt(dx * dx + dy * dy);
    
    const startHeight = selectedWall.startHeight ?? selectedWall.height;
    const endHeight = selectedWall.endHeight ?? selectedWall.height;
    const maxHeight = Math.max(startHeight, endHeight);
    
    return {
      startPoint,
      endPoint,
      length,
      startHeight,
      endHeight,
      maxHeight,
    };
  }, [selectedWall, floorPlan.points]);

  // Find infrastructure nodes near this wall
  const infrastructureOnWall = useMemo(() => {
    if (!selectedWall || !wallGeometry) return { nodes: [], routes: [] };
    
    const { startPoint, endPoint, length } = wallGeometry;
    const dx = (endPoint.x - startPoint.x) / length;
    const dy = (endPoint.y - startPoint.y) / length;
    
    // Check if a point is near this wall
    const isNearWall = (x: number, y: number, threshold: number = 50) => {
      const t = ((x - startPoint.x) * dx + (y - startPoint.y) * dy) / length * length;
      const projX = startPoint.x + (t / length) * (endPoint.x - startPoint.x);
      const projY = startPoint.y + (t / length) * (endPoint.y - startPoint.y);
      const dist = Math.sqrt((x - projX) ** 2 + (y - projY) ** 2);
      
      const posAlongWall = t / length;
      return { isNear: dist < threshold && posAlongWall >= 0 && posAlongWall <= 1, posAlongWall, dist };
    };
    
    // Find nodes near wall
    const nodes: Array<{ node: InfrastructureNode; posAlongWall: number }> = [];
    for (const node of floorPlan.infrastructureNodes) {
      const check = isNearWall(node.x, node.y);
      if (check.isNear) {
        nodes.push({ node, posAlongWall: check.posAlongWall });
      }
    }
    
    // Find routes that pass near this wall
    const routes: Array<{ 
      route: PlumbingRoute | ElectricalRoute; 
      type: 'drainage' | 'water-supply' | 'electrical';
      segments: Array<{ startPos: number; endPos: number; startHeight: number; endHeight: number }>;
    }> = [];
    
    // Check plumbing routes
    for (const route of floorPlan.plumbingRoutes) {
      const segments: Array<{ startPos: number; endPos: number; startHeight: number; endHeight: number }> = [];
      
      for (let i = 0; i < route.points.length - 1; i++) {
        const p1 = route.points[i];
        const p2 = route.points[i + 1];
        
        const check1 = isNearWall(p1.x, p1.y);
        const check2 = isNearWall(p2.x, p2.y);
        
        if (check1.isNear || check2.isNear) {
          // Estimate height based on route type
          const baseHeight = route.type === 'drainage' ? 10 : 60;
          segments.push({
            startPos: check1.posAlongWall,
            endPos: check2.posAlongWall,
            startHeight: baseHeight,
            endHeight: baseHeight,
          });
        }
      }
      
      if (segments.length > 0) {
        routes.push({ route, type: route.type, segments });
      }
    }
    
    // Check electrical routes
    for (const route of floorPlan.electricalRoutes) {
      const segments: Array<{ startPos: number; endPos: number; startHeight: number; endHeight: number }> = [];
      
      for (let i = 0; i < route.points.length - 1; i++) {
        const p1 = route.points[i];
        const p2 = route.points[i + 1];
        
        const check1 = isNearWall(p1.x, p1.y);
        const check2 = isNearWall(p2.x, p2.y);
        
        if (check1.isNear || check2.isNear) {
          segments.push({
            startPos: check1.posAlongWall,
            endPos: check2.posAlongWall,
            startHeight: 120, // Electrical typically runs higher
            endHeight: 120,
          });
        }
      }
      
      if (segments.length > 0) {
        routes.push({ route, type: 'electrical', segments });
      }
    }
    
    return { nodes, routes };
  }, [selectedWall, wallGeometry, floorPlan.infrastructureNodes, floorPlan.plumbingRoutes, floorPlan.electricalRoutes]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const { width, height } = canvas;
    ctx.clearRect(0, 0, width, height);

    // Background - slightly darker to indicate "inside wall"
    ctx.fillStyle = 'hsl(var(--muted))';
    ctx.fillRect(0, 0, width, height);

    if (!selectedWall || !wallGeometry) {
      ctx.fillStyle = 'hsl(var(--muted-foreground))';
      ctx.font = '14px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Select a wall to view service elevation', width / 2, height / 2);
      return;
    }

    // Margins
    const margin = { left: 60, right: 40, top: 40, bottom: 60 };
    const viewWidth = width - margin.left - margin.right;
    const viewHeight = height - margin.top - margin.bottom;

    // Scale factors
    const wallLength = wallGeometry.length;
    const wallHeight = wallGeometry.maxHeight;
    
    const scaleX = viewWidth / wallLength;
    const scaleY = viewHeight / wallHeight;
    const scale = Math.min(scaleX, scaleY) * 0.9;

    const drawWidth = wallLength * scale;
    const drawHeight = wallHeight * scale;
    const offsetX = margin.left + (viewWidth - drawWidth) / 2;
    const offsetY = margin.top + (viewHeight - drawHeight) / 2;

    const toScreenX = (pos: number) => offsetX + pos * scale;
    const toScreenY = (h: number) => offsetY + drawHeight - h * scale;

    // Draw stud framing grid
    ctx.strokeStyle = 'hsl(var(--border))';
    ctx.lineWidth = STUD_WIDTH * scale * 0.3;
    ctx.setLineDash([]);

    // Vertical studs
    for (let x = 0; x <= wallLength; x += STUD_SPACING) {
      const screenX = toScreenX(x);
      ctx.beginPath();
      ctx.moveTo(screenX, toScreenY(0));
      
      // Calculate height at this position (for sloped walls)
      const t = x / wallLength;
      const heightAtX = wallGeometry.startHeight + t * (wallGeometry.endHeight - wallGeometry.startHeight);
      ctx.lineTo(screenX, toScreenY(heightAtX));
      ctx.stroke();
    }

    // Horizontal plates (top and bottom)
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(toScreenX(0), toScreenY(0));
    ctx.lineTo(toScreenX(wallLength), toScreenY(0));
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(toScreenX(0), toScreenY(wallGeometry.startHeight));
    ctx.lineTo(toScreenX(wallLength), toScreenY(wallGeometry.endHeight));
    ctx.stroke();

    // Draw infrastructure nodes
    for (const { node, posAlongWall } of infrastructureOnWall.nodes) {
      const x = toScreenX(posAlongWall * wallLength);
      
      switch (node.type) {
        case 'drain-stack':
          // Vertical pipe from floor to ceiling
          ctx.fillStyle = '#92400e';
          ctx.strokeStyle = '#78350f';
          ctx.lineWidth = 2;
          
          const stackWidth = 20 * scale;
          ctx.fillRect(x - stackWidth / 2, toScreenY(wallGeometry.maxHeight * 0.9), stackWidth, drawHeight * 0.85);
          ctx.strokeRect(x - stackWidth / 2, toScreenY(wallGeometry.maxHeight * 0.9), stackWidth, drawHeight * 0.85);
          
          // Label
          ctx.fillStyle = 'hsl(var(--foreground))';
          ctx.font = 'bold 10px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('STACK', x, toScreenY(wallGeometry.maxHeight * 0.95));
          break;
          
        case 'water-manifold':
          // Water manifold box
          ctx.fillStyle = '#3b82f6';
          ctx.strokeStyle = '#1d4ed8';
          ctx.lineWidth = 2;
          
          const manifoldWidth = 30 * scale;
          const manifoldHeight = 40 * scale;
          const manifoldY = toScreenY(80);
          ctx.fillRect(x - manifoldWidth / 2, manifoldY, manifoldWidth, manifoldHeight);
          ctx.strokeRect(x - manifoldWidth / 2, manifoldY, manifoldWidth, manifoldHeight);
          
          ctx.fillStyle = 'white';
          ctx.font = 'bold 8px sans-serif';
          ctx.fillText('H2O', x, manifoldY + manifoldHeight / 2);
          break;
          
        case 'electrical-panel':
          // Electrical panel box
          ctx.fillStyle = '#eab308';
          ctx.strokeStyle = '#a16207';
          ctx.lineWidth = 2;
          
          const panelWidth = 25 * scale;
          const panelHeight = 50 * scale;
          const panelY = toScreenY(150);
          ctx.fillRect(x - panelWidth / 2, panelY, panelWidth, panelHeight);
          ctx.strokeRect(x - panelWidth / 2, panelY, panelWidth, panelHeight);
          
          ctx.fillStyle = 'black';
          ctx.font = 'bold 8px sans-serif';
          ctx.fillText('⚡', x, panelY + panelHeight / 2);
          break;
      }
    }

    // Draw route segments
    for (const routeInfo of infrastructureOnWall.routes) {
      let color: string;
      let lineWidth: number;
      
      switch (routeInfo.type) {
        case 'drainage':
          color = '#92400e';
          lineWidth = 8;
          break;
        case 'water-supply':
          color = '#3b82f6';
          lineWidth = 4;
          break;
        case 'electrical':
          color = '#eab308';
          lineWidth = 2;
          break;
        default:
          color = '#666';
          lineWidth = 2;
      }
      
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.lineCap = 'round';
      
      for (const seg of routeInfo.segments) {
        ctx.beginPath();
        ctx.moveTo(toScreenX(seg.startPos * wallLength), toScreenY(seg.startHeight));
        ctx.lineTo(toScreenX(seg.endPos * wallLength), toScreenY(seg.endHeight));
        ctx.stroke();
      }
    }

    // Draw collector line (horizontal drain)
    const collector = floorPlan.infrastructureNodes.find(n => n.type === 'drain-collector');
    if (collector?.collectorPath && collector.collectorPath.length > 1) {
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 6;
      ctx.setLineDash([]);
      
      // Draw horizontal collector at low height with slope indicator
      const collectorY = toScreenY(15); // Near floor level
      ctx.beginPath();
      ctx.moveTo(toScreenX(0), collectorY);
      ctx.lineTo(toScreenX(wallLength), collectorY - 5); // Slight slope
      ctx.stroke();
      
      // Slope arrow
      ctx.fillStyle = '#92400e';
      ctx.font = '10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('→ 2% slope', toScreenX(wallLength / 2), collectorY + 15);
    }

    // Legend
    const legendY = height - 25;
    ctx.font = '10px sans-serif';
    ctx.textBaseline = 'middle';

    const legendItems = [
      { color: '#92400e', label: 'Drain Stack/Collector', width: 8 },
      { color: '#3b82f6', label: 'Water Supply', width: 4 },
      { color: '#eab308', label: 'Electrical Conduit', width: 2 },
    ];

    let legendX = margin.left;
    for (const item of legendItems) {
      // Draw line sample
      ctx.strokeStyle = item.color;
      ctx.lineWidth = item.width;
      ctx.beginPath();
      ctx.moveTo(legendX, legendY);
      ctx.lineTo(legendX + 20, legendY);
      ctx.stroke();

      ctx.fillStyle = 'hsl(var(--foreground))';
      ctx.textAlign = 'left';
      ctx.fillText(item.label, legendX + 25, legendY);
      
      legendX += 140;
    }

    // Wall depth indicator
    ctx.fillStyle = 'hsl(var(--muted-foreground))';
    ctx.font = '9px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`Wall depth: ${selectedWall.thickness}cm`, width - margin.right, margin.top - 10);

  }, [selectedWall, wallGeometry, infrastructureOnWall, floorPlan.infrastructureNodes]);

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

  return (
    <div className="h-full flex flex-col">
      <div className="p-3 border-b flex items-center justify-between">
        <div className="flex items-center gap-2">
          <h3 className="font-medium text-sm">Service Elevation (Behind Wall)</h3>
          {selectedWall && (
            <Badge variant="outline" className="text-xs">
              Wall depth: {selectedWall.thickness}cm
            </Badge>
          )}
        </div>
        <Badge variant="secondary" className="text-xs">
          Schematic View
        </Badge>
      </div>
      
      <div ref={containerRef} className="flex-1 relative">
        <canvas
          ref={canvasRef}
          className="absolute inset-0"
          style={{ cursor: 'default' }}
        />
      </div>
    </div>
  );
};
