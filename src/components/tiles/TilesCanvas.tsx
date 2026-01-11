import React, { useRef, useEffect, useState, useCallback } from 'react';
import { useFloorPlanContext } from '@/contexts/FloorPlanContext';
import type { Point, Wall, Tile } from '@/types/floorPlan';
import { TILE_LIBRARY, isWallCurved, isWallSloped, isTileSuitableForCurve, getRecommendedTileSize } from '@/types/floorPlan';
import { renderWallTiles } from '@/utils/tileRenderer';
import { getArcPoints, calculateArcInfo } from '@/utils/arcUtils';

interface TilesCanvasProps {
  selectedTile: Tile | null;
  selectedWallId: string | null;
  onWallSelect: (wallId: string | null) => void;
  jointWidth: number;
  showTilePreview: boolean;
}

export const TilesCanvas: React.FC<TilesCanvasProps> = ({
  selectedTile,
  selectedWallId,
  onWallSelect,
  jointWidth,
  showTilePreview,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const { floorPlan } = useFloorPlanContext();

  const [offset, setOffset] = useState({ x: 50, y: 50 });
  const [scale, setScale] = useState(1);
  const [isPanning, setIsPanning] = useState(false);
  const [panStart, setPanStart] = useState({ x: 0, y: 0 });
  const [hoveredWallId, setHoveredWallId] = useState<string | null>(null);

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

  const findWallAt = useCallback((worldX: number, worldY: number, threshold: number = 20): Wall | null => {
    for (const wall of floorPlan.walls) {
      const startPoint = floorPlan.points.find(p => p.id === wall.startPointId);
      const endPoint = floorPlan.points.find(p => p.id === wall.endPointId);
      if (!startPoint || !endPoint) continue;

      const lineLen = Math.sqrt((endPoint.x - startPoint.x) ** 2 + (endPoint.y - startPoint.y) ** 2);
      const dot = ((worldX - startPoint.x) * (endPoint.x - startPoint.x) + 
                   (worldY - startPoint.y) * (endPoint.y - startPoint.y)) / (lineLen * lineLen);
      
      if (dot < 0 || dot > 1) continue;

      const closestX = startPoint.x + dot * (endPoint.x - startPoint.x);
      const closestY = startPoint.y + dot * (endPoint.y - startPoint.y);
      const dist = Math.sqrt((worldX - closestX) ** 2 + (worldY - closestY) ** 2);

      if (dist < (wall.thickness / 2 + threshold / scale)) {
        return wall;
      }
    }
    return null;
  }, [floorPlan.walls, floorPlan.points, scale]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const { width, height } = canvas;
    ctx.clearRect(0, 0, width, height);

    // Draw grid
    ctx.strokeStyle = 'hsl(var(--border))';
    ctx.lineWidth = 0.5;
    const gridSize = 25;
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

    // Draw walls with tile patterns
    floorPlan.walls.forEach((wall, wallIndex) => {
      const startPoint = floorPlan.points.find(p => p.id === wall.startPointId);
      const endPoint = floorPlan.points.find(p => p.id === wall.endPointId);
      if (!startPoint || !endPoint) return;

      const start = worldToScreen(startPoint.x, startPoint.y);
      const end = worldToScreen(endPoint.x, endPoint.y);
      
      const isSelected = selectedWallId === wall.id;
      const isHovered = hoveredWallId === wall.id;
      const isCurved = isWallCurved(wall);
      const isSloped = isWallSloped(wall);
      
      // Get existing tile for this wall
      const tileSection = floorPlan.tileSections.find(s => s.wallId === wall.id);
      const existingTile = tileSection ? TILE_LIBRARY.find(t => t.id === tileSection.tileId) : null;
      
      // Determine which tile to show (preview or existing)
      const displayTile = isSelected && selectedTile && showTilePreview ? selectedTile : existingTile;
      
      // Check tile suitability for curved walls
      let hasWarning = false;
      if (isCurved && displayTile && wall.bulge) {
        const arcInfo = calculateArcInfo(startPoint, endPoint, wall.bulge);
        if (arcInfo) {
          hasWarning = !isTileSuitableForCurve(displayTile, arcInfo.radius);
        }
      }

      // Draw curved or straight wall
      if (isCurved && wall.bulge) {
        // Draw curved wall using arc points
        const arcPoints = getArcPoints(startPoint, endPoint, wall.bulge, 32);
        const screenArcPoints = arcPoints.map(p => worldToScreen(p.x, p.y));
        
        if (displayTile) {
          ctx.strokeStyle = displayTile.color;
        } else {
          ctx.strokeStyle = 'hsl(var(--muted-foreground))';
        }
        ctx.lineWidth = wall.thickness * scale;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(screenArcPoints[0].x, screenArcPoints[0].y);
        for (let i = 1; i < screenArcPoints.length; i++) {
          ctx.lineTo(screenArcPoints[i].x, screenArcPoints[i].y);
        }
        ctx.stroke();
        
        // Draw curve indicator icon at midpoint
        const midArc = screenArcPoints[Math.floor(screenArcPoints.length / 2)];
        ctx.fillStyle = 'hsl(var(--primary))';
        ctx.font = 'bold 10px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('⌒', midArc.x, midArc.y - wall.thickness * scale / 2 - 12);
      } else {
        if (displayTile) {
          // Draw wall with tile color
          ctx.strokeStyle = displayTile.color;
          ctx.lineWidth = wall.thickness * scale;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(start.x, start.y);
          ctx.lineTo(end.x, end.y);
          ctx.stroke();
          
          // Draw tile grid pattern
          const wallLength = Math.sqrt((endPoint.x - startPoint.x) ** 2 + (endPoint.y - startPoint.y) ** 2);
          const angle = Math.atan2(end.y - start.y, end.x - start.x);
          const tileWidth = displayTile.width * scale;
          const numTiles = Math.ceil(wallLength * scale / tileWidth);
          
          ctx.strokeStyle = 'hsla(0, 0%, 0%, 0.2)';
          ctx.lineWidth = 1;
          for (let i = 1; i < numTiles; i++) {
            const t = i / numTiles;
            const tileX = start.x + (end.x - start.x) * t;
            const tileY = start.y + (end.y - start.y) * t;
            
            const perpX = -Math.sin(angle) * wall.thickness * scale / 2;
            const perpY = Math.cos(angle) * wall.thickness * scale / 2;
            ctx.beginPath();
            ctx.moveTo(tileX + perpX, tileY + perpY);
            ctx.lineTo(tileX - perpX, tileY - perpY);
            ctx.stroke();
          }
        } else {
          // Draw wall without tile
          ctx.strokeStyle = 'hsl(var(--muted-foreground))';
          ctx.lineWidth = wall.thickness * scale;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(start.x, start.y);
          ctx.lineTo(end.x, end.y);
          ctx.stroke();
        }
      }
      
      // Draw slope indicator
      if (isSloped) {
        const midX = (start.x + end.x) / 2;
        const midY = (start.y + end.y) / 2;
        ctx.fillStyle = 'hsl(var(--primary))';
        ctx.font = 'bold 10px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('∠', midX, midY + wall.thickness * scale / 2 + 12);
      }

      // Selection/hover highlight
      if (isSelected || isHovered) {
        const highlightColor = hasWarning 
          ? 'hsl(var(--destructive))' 
          : (isSelected ? 'hsl(var(--primary))' : 'hsl(var(--primary) / 0.5)');
        ctx.strokeStyle = highlightColor;
        ctx.lineWidth = 3;
        ctx.setLineDash([8, 4]);
        
        if (isCurved && wall.bulge) {
          const arcPoints = getArcPoints(startPoint, endPoint, wall.bulge, 32);
          const screenArcPoints = arcPoints.map(p => worldToScreen(p.x, p.y));
          ctx.beginPath();
          ctx.moveTo(screenArcPoints[0].x, screenArcPoints[0].y);
          for (let i = 1; i < screenArcPoints.length; i++) {
            ctx.lineTo(screenArcPoints[i].x, screenArcPoints[i].y);
          }
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.moveTo(start.x, start.y);
          ctx.lineTo(end.x, end.y);
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }

      // Wall label with type indicators
      const midX = (start.x + end.x) / 2;
      const midY = (start.y + end.y) / 2;
      ctx.fillStyle = isSelected ? 'hsl(var(--primary))' : 'hsl(var(--foreground))';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      
      let wallLabel = `Wall ${wallIndex + 1}`;
      if (isCurved) wallLabel += ' ⌒';
      if (isSloped) wallLabel += ' ∠';
      if (hasWarning) wallLabel += ' ⚠';
      
      ctx.fillText(wallLabel, midX, midY - wall.thickness * scale / 2 - 8);
      
      if (displayTile) {
        ctx.font = '10px sans-serif';
        ctx.textBaseline = 'top';
        ctx.fillText(displayTile.name, midX, midY + wall.thickness * scale / 2 + 4);
      }
    });

    // Draw points
    floorPlan.points.forEach(point => {
      const screen = worldToScreen(point.x, point.y);
      ctx.fillStyle = 'hsl(var(--muted-foreground))';
      ctx.strokeStyle = 'hsl(var(--background))';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(screen.x, screen.y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });

    // Draw fixtures (faded)
    ctx.globalAlpha = 0.3;
    floorPlan.fixtures.forEach(fixture => {
      const pos = worldToScreen(fixture.cx, fixture.cy);
      const hw = fixture.width * scale / 2;
      const hh = fixture.depth * scale / 2;
      
      ctx.save();
      ctx.translate(pos.x, pos.y);
      ctx.rotate(fixture.rotation * Math.PI / 180);
      
      ctx.fillStyle = 'hsl(var(--accent))';
      ctx.strokeStyle = 'hsl(var(--foreground))';
      ctx.lineWidth = 1;
      ctx.fillRect(0, 0, fixture.width * scale, fixture.depth * scale);
      ctx.strokeRect(0, 0, fixture.width * scale, fixture.depth * scale);
      
      ctx.restore();
    });
    ctx.globalAlpha = 1;

    // Instructions
    if (floorPlan.walls.length === 0) {
      ctx.fillStyle = 'hsl(var(--muted-foreground))';
      ctx.font = '14px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Draw walls in Floor Plan tab first', width / 2, height / 2);
    } else if (!selectedWallId) {
      ctx.fillStyle = 'hsl(var(--muted-foreground))';
      ctx.font = '14px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Click on a wall to select it for tiling', width / 2, 30);
    }
  }, [floorPlan, offset, scale, selectedWallId, selectedTile, hoveredWallId, jointWidth, showTilePreview, screenToWorld, worldToScreen]);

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
    if (e.button === 1) {
      e.preventDefault();
      setIsPanning(true);
      setPanStart({ x: e.clientX - offset.x, y: e.clientY - offset.y });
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
    
    const wall = findWallAt(world.x, world.y);
    setHoveredWallId(wall?.id || null);
  };

  const handleMouseUp = () => {
    setIsPanning(false);
  };

  const handleClick = (e: React.MouseEvent) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;

    const screenX = e.clientX - rect.left;
    const screenY = e.clientY - rect.top;
    const world = screenToWorld(screenX, screenY);
    
    const wall = findWallAt(world.x, world.y);
    onWallSelect(wall?.id || null);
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
      style={{ cursor: isPanning ? 'grabbing' : (hoveredWallId ? 'pointer' : 'crosshair') }}
    >
      <canvas
        ref={canvasRef}
        onClick={handleClick}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => { setIsPanning(false); setHoveredWallId(null); }}
        onWheel={handleWheel}
        onContextMenu={(e) => e.preventDefault()}
      />
    </div>
  );
};
