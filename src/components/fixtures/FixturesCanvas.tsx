import React, { useRef, useEffect, useState, useCallback } from 'react';
import { useFloorPlanContext } from '@/contexts/FloorPlanContext';
import type { Fixture, PlumbingConnection, ElectricalConnection } from '@/types/floorPlan';
import { FIXTURE_LIBRARY } from '@/types/floorPlan';
import { FIXTURE_CLEARANCES, checkFixtureCollisions } from '@/utils/collisionDetection';
import { calculateSnapPreview, calculateCornerSnap, FIXTURE_SNAP_CONFIG, SnapResult } from '@/utils/wallSnapping';

interface FixturesCanvasProps {
  onFixtureSelect: (fixtureId: string | null) => void;
  selectedFixtureId: string | null;
  draggedTemplateType: string | null;
  onDropFixture: (x: number, y: number) => void;
  showClearanceZones?: boolean;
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

export const FixturesCanvas: React.FC<FixturesCanvasProps> = ({
  onFixtureSelect,
  selectedFixtureId,
  draggedTemplateType,
  onDropFixture,
  showClearanceZones = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const { floorPlan, moveFixture, rotateFixture, deleteFixture, updateFixture } = useFloorPlanContext();

  const [offset, setOffset] = useState({ x: 50, y: 50 });
  const [scale, setScale] = useState(1);
  const [isPanning, setIsPanning] = useState(false);
  const [panStart, setPanStart] = useState({ x: 0, y: 0 });
  const [draggedFixture, setDraggedFixture] = useState<string | null>(null);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [hoveredFixture, setHoveredFixture] = useState<string | null>(null);
  const [hasCollision, setHasCollision] = useState(false);
  const [dropPreview, setDropPreview] = useState<{ x: number; y: number } | null>(null);
  const [snapPreview, setSnapPreview] = useState<SnapResult | null>(null);
  const [shiftHeld, setShiftHeld] = useState(false);

  const gridSize = 25;

  const snapToGrid = useCallback((value: number): number => {
    return Math.round(value / gridSize) * gridSize;
  }, []);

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

  // Check if click is on rotation handle
  const isOnRotationHandle = useCallback((worldX: number, worldY: number): boolean => {
    if (!selectedFixtureId) return false;
    const fixture = floorPlan.fixtures.find(f => f.id === selectedFixtureId);
    if (!fixture) return false;

    const rad = (fixture.rotation * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    
    // Handle is at fixture.width/2 + 15/scale offset to the right
    const handleLocalX = fixture.width / 2 + 20;
    const handleLocalY = 0;
    
    const handleWorldX = fixture.cx + handleLocalX * cos - handleLocalY * sin;
    const handleWorldY = fixture.cy + handleLocalX * sin + handleLocalY * cos;
    
    const dist = Math.sqrt((worldX - handleWorldX) ** 2 + (worldY - handleWorldY) ** 2);
    return dist < 15; // 15 world units click radius
  }, [selectedFixtureId, floorPlan.fixtures]);

  // Find fixture at world position using center-based coords
  const findFixtureAt = useCallback((worldX: number, worldY: number): Fixture | null => {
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
    ctx.globalAlpha = 0.5;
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
    ctx.globalAlpha = 1;

    // Draw snap ghost preview when dragging
    if (draggedFixture && snapPreview?.shouldSnap) {
      const ghostPos = worldToScreen(snapPreview.ghostCx, snapPreview.ghostCy);
      const fixture = floorPlan.fixtures.find(f => f.id === draggedFixture);
      if (fixture) {
        const hw = (fixture.width * scale) / 2;
        const hh = (fixture.depth * scale) / 2;
        
        ctx.save();
        ctx.translate(ghostPos.x, ghostPos.y);
        ctx.rotate(snapPreview.ghostRotation * Math.PI / 180);
        
        ctx.globalAlpha = 0.4;
        ctx.fillStyle = 'hsl(var(--primary))';
        ctx.strokeStyle = 'hsl(var(--primary))';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.fillRect(-hw, -hh, fixture.width * scale, fixture.depth * scale);
        ctx.strokeRect(-hw, -hh, fixture.width * scale, fixture.depth * scale);
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
        
        ctx.restore();
      }
    }

    // Draw fixtures (center-based rendering)
    floorPlan.fixtures.forEach(fixture => {
      const pos = worldToScreen(fixture.cx, fixture.cy);
      const isSelected = selectedFixtureId === fixture.id;
      const isHovered = hoveredFixture === fixture.id;
      const isDragging = draggedFixture === fixture.id;
      
      const hw = (fixture.width * scale) / 2;
      const hh = (fixture.depth * scale) / 2;
      
      ctx.save();
      ctx.translate(pos.x, pos.y);
      ctx.rotate(fixture.rotation * Math.PI / 180);
      
      // Draw clearance zone only when toggle enabled OR when dragging and has collision
      if (showClearanceZones || (isDragging && hasCollision)) {
        const clearance = FIXTURE_CLEARANCES[fixture.type] || { front: 30, sides: 10, back: 0 };
        ctx.fillStyle = (hasCollision && isDragging) ? 'hsla(0, 70%, 50%, 0.1)' : 'hsla(var(--primary) / 0.05)';
        ctx.strokeStyle = (hasCollision && isDragging) ? 'hsl(0 70% 50%)' : 'hsl(var(--primary) / 0.2)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.fillRect(
          -hw - clearance.sides * scale, 
          -hh - clearance.back * scale, 
          (fixture.width + clearance.sides * 2) * scale, 
          (fixture.depth + clearance.front + clearance.back) * scale
        );
        ctx.strokeRect(
          -hw - clearance.sides * scale, 
          -hh - clearance.back * scale, 
          (fixture.width + clearance.sides * 2) * scale, 
          (fixture.depth + clearance.front + clearance.back) * scale
        );
        ctx.setLineDash([]);
      }

      // Draw fixture body (centered) - consistent size regardless of state
      ctx.fillStyle = (hasCollision && isDragging) 
        ? 'hsl(0 70% 50% / 0.3)' 
        : isSelected 
          ? 'hsl(var(--primary) / 0.2)' 
          : isHovered
            ? 'hsl(var(--primary) / 0.15)'
            : 'hsl(var(--accent))';
      ctx.strokeStyle = (hasCollision && isDragging) 
        ? 'hsl(0 70% 50%)' 
        : isSelected 
          ? 'hsl(var(--primary))' 
          : 'hsl(var(--foreground))';
      ctx.lineWidth = isSelected ? 2.5 : 2;
      
      ctx.fillRect(-hw, -hh, fixture.width * scale, fixture.depth * scale);
      ctx.strokeRect(-hw, -hh, fixture.width * scale, fixture.depth * scale);
      
      // Front indicator (small triangle at front)
      ctx.fillStyle = isSelected ? 'hsl(var(--primary))' : 'hsl(var(--foreground) / 0.5)';
      ctx.beginPath();
      ctx.moveTo(-8, hh);
      ctx.lineTo(8, hh);
      ctx.lineTo(0, hh + 8);
      ctx.closePath();
      ctx.fill();
      
      // Fixture type label
      ctx.fillStyle = 'hsl(var(--foreground))';
      ctx.font = `${Math.max(9, 10 * scale)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(fixture.type, 0, 0);

      // Connection point indicators
      fixture.plumbingConnections.forEach(conn => {
        ctx.fillStyle = conn.type === 'water-supply' ? 'hsl(210 100% 50%)' : 'hsl(30 60% 40%)';
        ctx.beginPath();
        ctx.arc(conn.localX * scale, conn.localY * scale, 4, 0, Math.PI * 2);
        ctx.fill();
      });

      fixture.electricalConnections.forEach(conn => {
        ctx.fillStyle = 'hsl(45 100% 50%)';
        ctx.beginPath();
        ctx.arc(conn.localX * scale, conn.localY * scale, 4, 0, Math.PI * 2);
        ctx.fill();
      });

      // Rotation handle for selected fixture (not when dragging)
      if (isSelected && !isDragging) {
        const handleX = hw + 20;
        
        // Line connecting to handle
        ctx.strokeStyle = 'hsl(var(--primary) / 0.5)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(hw, 0);
        ctx.lineTo(handleX - 8, 0);
        ctx.stroke();
        
        // Handle circle
        ctx.fillStyle = 'hsl(var(--primary))';
        ctx.beginPath();
        ctx.arc(handleX, 0, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'hsl(var(--background))';
        ctx.lineWidth = 2;
        ctx.stroke();
        
        // Rotation arrow icon
        ctx.strokeStyle = 'hsl(var(--primary-foreground))';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(handleX, 0, 5, -Math.PI * 0.3, Math.PI * 1.1);
        ctx.stroke();
        
        // Arrow head
        ctx.beginPath();
        ctx.moveTo(handleX - 4, -4);
        ctx.lineTo(handleX - 1, -1);
        ctx.lineTo(handleX + 2, -5);
        ctx.stroke();
      }

      // Anchor indicator
      if (fixture.anchoredToWallId) {
        ctx.fillStyle = 'hsl(var(--primary))';
        ctx.font = '10px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('⚓', 0, -hh - 8);
      }

      ctx.restore();
    });

    // Draw drop preview
    if (dropPreview && draggedTemplateType) {
      const template = FIXTURE_LIBRARY.find(f => f.type === draggedTemplateType);
      if (template) {
        const pos = worldToScreen(dropPreview.x, dropPreview.y);
        const hw = (template.width * scale) / 2;
        const hh = (template.depth * scale) / 2;
        
        ctx.globalAlpha = 0.6;
        ctx.fillStyle = 'hsl(var(--primary) / 0.3)';
        ctx.strokeStyle = 'hsl(var(--primary))';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.fillRect(pos.x - hw, pos.y - hh, template.width * scale, template.depth * scale);
        ctx.strokeRect(pos.x - hw, pos.y - hh, template.width * scale, template.depth * scale);
        ctx.setLineDash([]);
        
        ctx.fillStyle = 'hsl(var(--foreground))';
        ctx.font = `${10 * scale}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(template.type, pos.x, pos.y);
        ctx.globalAlpha = 1;
      }
    }

    // Keyboard hints
    ctx.fillStyle = 'hsl(var(--muted-foreground))';
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    const hints = selectedFixtureId 
      ? 'R: Rotate • Delete: Remove • Shift: Disable snap'
      : 'Click to select • Drag to move';
    ctx.fillText(hints, 10, height - 10);

    // Instructions
    if (floorPlan.fixtures.length === 0) {
      ctx.fillStyle = 'hsl(var(--muted-foreground))';
      ctx.font = '14px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Add fixtures from the library on the left', width / 2, height / 2);
    }
  }, [floorPlan, offset, scale, selectedFixtureId, hoveredFixture, draggedFixture, hasCollision, dropPreview, draggedTemplateType, snapPreview, showClearanceZones, screenToWorld, worldToScreen]);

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

  // Keyboard handler for rotation and shift key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Shift') {
        setShiftHeld(true);
      }
      if (e.key === 'r' || e.key === 'R') {
        if (selectedFixtureId) {
          const fixture = floorPlan.fixtures.find(f => f.id === selectedFixtureId);
          if (fixture) {
            rotateFixture(selectedFixtureId, (fixture.rotation + 90) % 360);
          }
        }
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedFixtureId) {
          deleteFixture(selectedFixtureId);
          onFixtureSelect(null);
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift') {
        setShiftHeld(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [selectedFixtureId, floorPlan.fixtures, rotateFixture, deleteFixture, onFixtureSelect]);

  const handleMouseDown = (e: React.MouseEvent) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;

    if (e.button === 1) {
      e.preventDefault();
      setIsPanning(true);
      setPanStart({ x: e.clientX - offset.x, y: e.clientY - offset.y });
      return;
    }

    const screenX = e.clientX - rect.left;
    const screenY = e.clientY - rect.top;
    const world = screenToWorld(screenX, screenY);
    
    // Check rotation handle FIRST
    if (selectedFixtureId && isOnRotationHandle(world.x, world.y)) {
      const fixture = floorPlan.fixtures.find(f => f.id === selectedFixtureId);
      if (fixture) {
        rotateFixture(selectedFixtureId, (fixture.rotation + 90) % 360);
      }
      return;
    }
    
    const fixture = findFixtureAt(world.x, world.y);
    if (fixture && e.button === 0) {
      setDraggedFixture(fixture.id);
      setDragOffset({ x: world.x - fixture.cx, y: world.y - fixture.cy });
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

    if (draggedFixture) {
      const fixture = floorPlan.fixtures.find(f => f.id === draggedFixture);
      if (!fixture) return;
      
      let targetX = world.x - dragOffset.x;
      let targetY = world.y - dragOffset.y;
      
      // Calculate wall snap preview
      const config = FIXTURE_SNAP_CONFIG[fixture.type];
      let snap: SnapResult | null = null;
      
      if (!shiftHeld && config) {
        // Try corner snap first for corner fixtures
        if (config.anchorMode === 'corner') {
          snap = calculateCornerSnap(
            targetX, targetY,
            fixture.type, fixture.width, fixture.depth,
            floorPlan.walls, floorPlan.points
          );
        }
        
        // Fall back to wall snap
        if (!snap) {
          snap = calculateSnapPreview(
            targetX, targetY,
            fixture.rotation,
            fixture.type, fixture.width, fixture.depth,
            floorPlan.walls, floorPlan.points,
            shiftHeld
          );
        }
      }
      
      setSnapPreview(snap);
      
      // Move to grid position (snap will be applied on mouse up)
      const snappedX = snapToGrid(targetX);
      const snappedY = snapToGrid(targetY);
      moveFixture(draggedFixture, snappedX, snappedY);
      
      // Check for collisions
      const otherFixtures = floorPlan.fixtures.filter(f => f.id !== draggedFixture);
      const collisions = checkFixtureCollisions({ ...fixture, cx: snappedX, cy: snappedY }, otherFixtures);
      setHasCollision(collisions.length > 0);
      return;
    }

    // Handle drag preview for new fixtures
    if (draggedTemplateType) {
      setDropPreview({ x: snapToGrid(world.x), y: snapToGrid(world.y) });
      return;
    }

    const fixture = findFixtureAt(world.x, world.y);
    setHoveredFixture(fixture?.id || null);
  };

  const handleMouseUp = (e: React.MouseEvent) => {
    if (isPanning) {
      setIsPanning(false);
      return;
    }

    if (draggedFixture) {
      // Apply snap if available
      if (snapPreview?.shouldSnap) {
        const fixture = floorPlan.fixtures.find(f => f.id === draggedFixture);
        if (fixture) {
          moveFixture(draggedFixture, snapPreview.ghostCx, snapPreview.ghostCy);
          rotateFixture(draggedFixture, snapPreview.ghostRotation);
          // Update anchor wall
          if (updateFixture) {
            updateFixture(draggedFixture, { 
              anchoredToWallId: snapPreview.anchorWallId || undefined,
              wallOffset: snapPreview.wallOffset
            });
          }
        }
      }
      setDraggedFixture(null);
      setSnapPreview(null);
      setHasCollision(false);
      return;
    }

    // Handle drop for new fixtures
    if (dropPreview && draggedTemplateType) {
      onDropFixture(dropPreview.x, dropPreview.y);
      setDropPreview(null);
    }
  };

  const handleClick = (e: React.MouseEvent) => {
    if (draggedFixture) return;
    
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;

    const screenX = e.clientX - rect.left;
    const screenY = e.clientY - rect.top;
    const world = screenToWorld(screenX, screenY);
    
    // Don't deselect if clicking rotation handle
    if (selectedFixtureId && isOnRotationHandle(world.x, world.y)) {
      return;
    }
    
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

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;

    const screenX = e.clientX - rect.left;
    const screenY = e.clientY - rect.top;
    const world = screenToWorld(screenX, screenY);
    setDropPreview({ x: snapToGrid(world.x), y: snapToGrid(world.y) });
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (dropPreview) {
      onDropFixture(dropPreview.x, dropPreview.y);
      setDropPreview(null);
    }
  };

  const handleDragLeave = () => {
    setDropPreview(null);
  };

  const getCursor = () => {
    if (isPanning) return 'grabbing';
    if (draggedFixture) return 'move';
    if (selectedFixtureId) {
      // Would need mouse position to check rotation handle here
      // For now, just use pointer
    }
    if (hoveredFixture) return 'pointer';
    return 'crosshair';
  };

  return (
    <div 
      ref={containerRef} 
      className="w-full h-full overflow-hidden bg-muted/30"
      style={{ cursor: getCursor() }}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      onDragLeave={handleDragLeave}
    >
      <canvas
        ref={canvasRef}
        onClick={handleClick}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => { setIsPanning(false); setHoveredFixture(null); setDraggedFixture(null); setSnapPreview(null); }}
        onWheel={handleWheel}
        onContextMenu={(e) => e.preventDefault()}
      />
    </div>
  );
};