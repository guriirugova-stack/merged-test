import { useState, useCallback } from 'react';
import { v4 as uuidv4 } from 'uuid';
import type { FloorPlan, PlumbingRoute, ElectricalRoute, Point } from '@/types/floorPlan';

export interface RoutePoint {
  id: string;
  x: number;
  y: number;
}

export type RouteType = 'plumbing' | 'electrical';

export const useRouteEditor = (
  floorPlan: FloorPlan,
  setFloorPlan: React.Dispatch<React.SetStateAction<FloorPlan>>
) => {
  const [selectedRoute, setSelectedRoute] = useState<{ type: RouteType; id: string } | null>(null);
  const [draggedRoutePoint, setDraggedRoutePoint] = useState<{ routeId: string; pointIndex: number; routeType: RouteType } | null>(null);

  // Insert a new point into a route at a specific index
  const insertRoutePoint = useCallback((
    routeType: RouteType,
    routeId: string,
    index: number,
    x: number,
    y: number
  ) => {
    const newPoint: Point = { id: uuidv4(), x, y };

    setFloorPlan(prev => {
      if (routeType === 'plumbing') {
        return {
          ...prev,
          plumbingRoutes: prev.plumbingRoutes.map(route => {
            if (route.id !== routeId) return route;
            const newPoints = [...route.points];
            newPoints.splice(index, 0, newPoint);
            return { ...route, points: newPoints, isManual: true };
          })
        };
      } else {
        return {
          ...prev,
          electricalRoutes: prev.electricalRoutes.map(route => {
            if (route.id !== routeId) return route;
            const newPoints = [...route.points];
            newPoints.splice(index, 0, newPoint);
            return { ...route, points: newPoints, isManual: true };
          })
        };
      }
    });
  }, [setFloorPlan]);

  // Move a route control point
  const moveRoutePoint = useCallback((
    routeType: RouteType,
    routeId: string,
    pointIndex: number,
    x: number,
    y: number
  ) => {
    setFloorPlan(prev => {
      if (routeType === 'plumbing') {
        return {
          ...prev,
          plumbingRoutes: prev.plumbingRoutes.map(route => {
            if (route.id !== routeId) return route;
            const newPoints = route.points.map((p, i) => 
              i === pointIndex ? { ...p, x, y } : p
            );
            return { ...route, points: newPoints, isManual: true };
          })
        };
      } else {
        return {
          ...prev,
          electricalRoutes: prev.electricalRoutes.map(route => {
            if (route.id !== routeId) return route;
            const newPoints = route.points.map((p, i) => 
              i === pointIndex ? { ...p, x, y } : p
            );
            return { ...route, points: newPoints, isManual: true };
          })
        };
      }
    });
  }, [setFloorPlan]);

  // Delete a route control point
  const deleteRoutePoint = useCallback((
    routeType: RouteType,
    routeId: string,
    pointIndex: number
  ) => {
    setFloorPlan(prev => {
      if (routeType === 'plumbing') {
        return {
          ...prev,
          plumbingRoutes: prev.plumbingRoutes.map(route => {
            if (route.id !== routeId || route.points.length <= 2) return route;
            const newPoints = route.points.filter((_, i) => i !== pointIndex);
            return { ...route, points: newPoints, isManual: true };
          })
        };
      } else {
        return {
          ...prev,
          electricalRoutes: prev.electricalRoutes.map(route => {
            if (route.id !== routeId || route.points.length <= 2) return route;
            const newPoints = route.points.filter((_, i) => i !== pointIndex);
            return { ...route, points: newPoints, isManual: true };
          })
        };
      }
    });
  }, [setFloorPlan]);

  // Set a route as manual (prevent auto-recalculation)
  const setRouteManual = useCallback((
    routeType: RouteType,
    routeId: string,
    isManual: boolean
  ) => {
    setFloorPlan(prev => {
      if (routeType === 'plumbing') {
        return {
          ...prev,
          plumbingRoutes: prev.plumbingRoutes.map(route => 
            route.id === routeId ? { ...route, isManual } : route
          )
        };
      } else {
        return {
          ...prev,
          electricalRoutes: prev.electricalRoutes.map(route => 
            route.id === routeId ? { ...route, isManual } : route
          )
        };
      }
    });
  }, [setFloorPlan]);

  // Reset route to auto mode (will trigger recalculation)
  const resetRouteToAuto = useCallback((routeType: RouteType, routeId: string) => {
    setRouteManual(routeType, routeId, false);
  }, [setRouteManual]);

  // Find route point near cursor
  const findRoutePointAt = useCallback((
    worldX: number,
    worldY: number,
    threshold: number = 15
  ): { routeType: RouteType; routeId: string; pointIndex: number } | null => {
    // Check plumbing routes
    for (const route of floorPlan.plumbingRoutes) {
      for (let i = 0; i < route.points.length; i++) {
        const point = route.points[i];
        const dist = Math.sqrt((point.x - worldX) ** 2 + (point.y - worldY) ** 2);
        if (dist < threshold) {
          return { routeType: 'plumbing', routeId: route.id, pointIndex: i };
        }
      }
    }

    // Check electrical routes
    for (const route of floorPlan.electricalRoutes) {
      for (let i = 0; i < route.points.length; i++) {
        const point = route.points[i];
        const dist = Math.sqrt((point.x - worldX) ** 2 + (point.y - worldY) ** 2);
        if (dist < threshold) {
          return { routeType: 'electrical', routeId: route.id, pointIndex: i };
        }
      }
    }

    return null;
  }, [floorPlan.plumbingRoutes, floorPlan.electricalRoutes]);

  // Find route segment near cursor (for inserting points)
  const findRouteSegmentAt = useCallback((
    worldX: number,
    worldY: number,
    threshold: number = 10
  ): { routeType: RouteType; routeId: string; segmentIndex: number; x: number; y: number } | null => {
    const checkRoutes = (routes: (PlumbingRoute | ElectricalRoute)[], routeType: RouteType) => {
      for (const route of routes) {
        for (let i = 0; i < route.points.length - 1; i++) {
          const start = route.points[i];
          const end = route.points[i + 1];
          
          // Calculate distance from point to line segment
          const lineLen = Math.sqrt((end.x - start.x) ** 2 + (end.y - start.y) ** 2);
          if (lineLen === 0) continue;
          
          const t = Math.max(0, Math.min(1,
            ((worldX - start.x) * (end.x - start.x) + (worldY - start.y) * (end.y - start.y)) / (lineLen * lineLen)
          ));
          
          const closestX = start.x + t * (end.x - start.x);
          const closestY = start.y + t * (end.y - start.y);
          const dist = Math.sqrt((worldX - closestX) ** 2 + (worldY - closestY) ** 2);
          
          if (dist < threshold && t > 0.1 && t < 0.9) {
            return { 
              routeType, 
              routeId: route.id, 
              segmentIndex: i + 1, // Insert after this index
              x: closestX,
              y: closestY
            };
          }
        }
      }
      return null;
    };

    const plumbingResult = checkRoutes(floorPlan.plumbingRoutes, 'plumbing');
    if (plumbingResult) return plumbingResult;

    const electricalResult = checkRoutes(floorPlan.electricalRoutes, 'electrical');
    return electricalResult;
  }, [floorPlan.plumbingRoutes, floorPlan.electricalRoutes]);

  return {
    selectedRoute,
    setSelectedRoute,
    draggedRoutePoint,
    setDraggedRoutePoint,
    insertRoutePoint,
    moveRoutePoint,
    deleteRoutePoint,
    setRouteManual,
    resetRouteToAuto,
    findRoutePointAt,
    findRouteSegmentAt
  };
};
