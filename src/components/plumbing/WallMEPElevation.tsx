/**
 * Wall MEP Elevation View
 * 
 * Shows a 2D orthographic view of a selected wall face from floor to ceiling.
 * Displays:
 * - Wall face with floor and ceiling lines
 * - Fixture silhouettes at correct heights
 * - Water supply valve heights
 * - Drain connection heights
 * - Electrical outlet/switch heights
 * - Reference dimensions
 */

import React, { useRef, useEffect, useCallback, useMemo } from 'react';
import { useFloorPlanContext } from '@/contexts/FloorPlanContext';
import type { Wall, Fixture, PlumbingConnection, ElectricalConnection } from '@/types/floorPlan';
import { DEFAULT_CONNECTION_HEIGHTS } from '@/types/floorPlan';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

interface WallMEPElevationProps {
  selectedWallId: string | null;
  onWallSelect?: (wallId: string | null) => void;
}

interface FixtureOnWall {
  fixture: Fixture;
  positionAlongWall: number; // 0-1 position along wall length
  connection: PlumbingConnection | ElectricalConnection;
  connectionType: 'water-supply' | 'drainage' | 'electrical';
  heightFromFloor: number;
}

export const WallMEPElevation: React.FC<WallMEPElevationProps> = ({
  selectedWallId,
  onWallSelect,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const { floorPlan } = useFloorPlanContext();

  // Find selected wall
  const selectedWall = useMemo(() => {
    if (!selectedWallId) return null;
    return floorPlan.walls.find(w => w.id === selectedWallId) || null;
  }, [floorPlan.walls, selectedWallId]);

  // Get wall endpoints
  const wallGeometry = useMemo(() => {
    if (!selectedWall) return null;
    
    const startPoint = floorPlan.points.find(p => p.id === selectedWall.startPointId);
    const endPoint = floorPlan.points.find(p => p.id === selectedWall.endPointId);
    
    if (!startPoint || !endPoint) return null;
    
    const dx = endPoint.x - startPoint.x;
    const dy = endPoint.y - startPoint.y;
    const length = Math.sqrt(dx * dx + dy * dy);
    
    // Wall heights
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
      dx: dx / length,
      dy: dy / length,
    };
  }, [selectedWall, floorPlan.points]);

  // Find fixtures attached to this wall with their connections
  const fixturesOnWall = useMemo((): FixtureOnWall[] => {
    if (!selectedWall || !wallGeometry) return [];
    
    const result: FixtureOnWall[] = [];
    
    for (const fixture of floorPlan.fixtures) {
      // Check if fixture is anchored to this wall or close to it
      const isAnchored = fixture.anchoredToWallId === selectedWall.id;
      
      if (!isAnchored) {
        // Check proximity to wall
        const fx = fixture.cx;
        const fy = fixture.cy;
        
        // Project fixture onto wall
        const { startPoint, endPoint, length } = wallGeometry;
        const dx = endPoint.x - startPoint.x;
        const dy = endPoint.y - startPoint.y;
        
        let t = ((fx - startPoint.x) * dx + (fy - startPoint.y) * dy) / (length * length);
        t = Math.max(0, Math.min(1, t));
        
        const projX = startPoint.x + t * dx;
        const projY = startPoint.y + t * dy;
        
        const dist = Math.sqrt((fx - projX) ** 2 + (fy - projY) ** 2);
        
        // Skip if too far from wall
        if (dist > fixture.depth / 2 + 30) continue;
      }
      
      // Calculate position along wall
      const { startPoint, endPoint, length } = wallGeometry;
      const dx = endPoint.x - startPoint.x;
      const dy = endPoint.y - startPoint.y;
      
      let t = ((fixture.cx - startPoint.x) * dx + (fixture.cy - startPoint.y) * dy) / (length * length);
      t = Math.max(0, Math.min(1, t));
      
      // Add plumbing connections
      for (const conn of fixture.plumbingConnections) {
        const heightKey = `${fixture.type}-${conn.type}`;
        const height = conn.heightFromFloor ?? DEFAULT_CONNECTION_HEIGHTS[heightKey] ?? 50;
        
        result.push({
          fixture,
          positionAlongWall: t,
          connection: conn,
          connectionType: conn.type,
          heightFromFloor: height,
        });
      }
      
      // Add electrical connections
      for (const conn of fixture.electricalConnections) {
        const heightKey = conn.type === 'outlet' ? 'outlet-general' : conn.type;
        const height = conn.heightFromFloor ?? DEFAULT_CONNECTION_HEIGHTS[heightKey] ?? 30;
        
        result.push({
          fixture,
          positionAlongWall: t,
          connection: conn,
          connectionType: 'electrical',
          heightFromFloor: height,
        });
      }
    }
    
    return result;
  }, [selectedWall, wallGeometry, floorPlan.fixtures]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const { width, height } = canvas;
    ctx.clearRect(0, 0, width, height);

    // Background
    ctx.fillStyle = 'hsl(var(--background))';
    ctx.fillRect(0, 0, width, height);

    if (!selectedWall || !wallGeometry) {
      // No wall selected message
      ctx.fillStyle = 'hsl(var(--muted-foreground))';
      ctx.font = '14px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Select a wall to view its elevation', width / 2, height / 2);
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
    const scale = Math.min(scaleX, scaleY) * 0.9; // Leave some padding

    // Centered position
    const drawWidth = wallLength * scale;
    const drawHeight = wallHeight * scale;
    const offsetX = margin.left + (viewWidth - drawWidth) / 2;
    const offsetY = margin.top + (viewHeight - drawHeight) / 2;

    // Transform functions
    const toScreenX = (pos: number) => offsetX + pos * scale;
    const toScreenY = (h: number) => offsetY + drawHeight - h * scale; // Flip Y

    // Draw floor line
    ctx.strokeStyle = 'hsl(var(--foreground))';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(toScreenX(0), toScreenY(0));
    ctx.lineTo(toScreenX(wallLength), toScreenY(0));
    ctx.stroke();

    // Draw ceiling line (potentially sloped)
    ctx.strokeStyle = 'hsl(var(--foreground))';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(toScreenX(0), toScreenY(wallGeometry.startHeight));
    ctx.lineTo(toScreenX(wallLength), toScreenY(wallGeometry.endHeight));
    ctx.stroke();

    // Draw wall side lines
    ctx.strokeStyle = 'hsl(var(--border))';
    ctx.lineWidth = 1;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(toScreenX(0), toScreenY(0));
    ctx.lineTo(toScreenX(0), toScreenY(wallGeometry.startHeight));
    ctx.moveTo(toScreenX(wallLength), toScreenY(0));
    ctx.lineTo(toScreenX(wallLength), toScreenY(wallGeometry.endHeight));
    ctx.stroke();
    ctx.setLineDash([]);

    // Draw height dimension lines
    ctx.strokeStyle = 'hsl(var(--muted-foreground))';
    ctx.fillStyle = 'hsl(var(--muted-foreground))';
    ctx.font = '10px sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    // Height markers every 50cm
    for (let h = 0; h <= wallGeometry.maxHeight; h += 50) {
      const y = toScreenY(h);
      ctx.beginPath();
      ctx.moveTo(margin.left - 10, y);
      ctx.lineTo(margin.left - 5, y);
      ctx.stroke();
      
      if (h % 100 === 0) {
        ctx.fillText(`${h}`, margin.left - 15, y);
      }
    }

    // Draw length dimension
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const lengthY = toScreenY(0) + 20;
    ctx.fillText(`${Math.round(wallLength)} cm`, offsetX + drawWidth / 2, lengthY);

    // Draw connections
    for (const item of fixturesOnWall) {
      const x = toScreenX(item.positionAlongWall * wallLength);
      const y = toScreenY(item.heightFromFloor);
      
      // Color by type
      let color: string;
      let label: string;
      
      switch (item.connectionType) {
        case 'water-supply':
          color = '#3b82f6';
          label = 'W';
          break;
        case 'drainage':
          color = '#92400e';
          label = 'D';
          break;
        case 'electrical':
          color = '#eab308';
          label = 'E';
          break;
        default:
          color = '#666';
          label = '?';
      }

      // Draw connection point
      ctx.fillStyle = color;
      ctx.strokeStyle = 'hsl(var(--background))';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Draw label
      ctx.fillStyle = 'hsl(var(--background))';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x, y);

      // Draw height annotation
      ctx.fillStyle = color;
      ctx.font = '9px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`${item.heightFromFloor}cm`, x + 14, y);

      // Draw fixture label below
      ctx.fillStyle = 'hsl(var(--muted-foreground))';
      ctx.font = '8px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(item.fixture.type, x, y + 20);
    }

    // Legend
    const legendY = height - 25;
    const legendItems = [
      { color: '#3b82f6', label: 'Water Supply' },
      { color: '#92400e', label: 'Drainage' },
      { color: '#eab308', label: 'Electrical' },
    ];

    let legendX = margin.left;
    ctx.font = '10px sans-serif';
    ctx.textBaseline = 'middle';

    for (const item of legendItems) {
      ctx.fillStyle = item.color;
      ctx.beginPath();
      ctx.arc(legendX, legendY, 6, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'hsl(var(--foreground))';
      ctx.textAlign = 'left';
      ctx.fillText(item.label, legendX + 10, legendY);
      
      legendX += 100;
    }

  }, [selectedWall, wallGeometry, fixturesOnWall]);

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
          <h3 className="font-medium text-sm">Wall Elevation View</h3>
          {selectedWall && (
            <Badge variant="outline" className="text-xs">
              {Math.round(wallGeometry?.length || 0)}cm × {Math.round(wallGeometry?.maxHeight || 0)}cm
            </Badge>
          )}
        </div>
        {fixturesOnWall.length > 0 && (
          <Badge variant="secondary" className="text-xs">
            {fixturesOnWall.length} connection{fixturesOnWall.length !== 1 ? 's' : ''}
          </Badge>
        )}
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
