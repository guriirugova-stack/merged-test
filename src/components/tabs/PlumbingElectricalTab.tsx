import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { useFloorPlanContext } from '@/contexts/FloorPlanContext';
import { wallsToSegments, calculatePathLength, PathPoint, validateRoute, calculateOptimalLength } from '@/utils/pathfinding';
import { generateTreeRouting, validateTopology } from '@/utils/treeRouting';
import { RefreshCw, Zap, Droplets, MousePointer, Pencil, Move, Lock, Unlock, AlertTriangle, ChevronDown, GitBranch, LayoutGrid, Layers, Eye } from 'lucide-react';
import { v4 as uuidv4 } from 'uuid';
import type { PlumbingRoute, ElectricalRoute, Point, Fixture, PlumbingConnection, ElectricalConnection } from '@/types/floorPlan';
import { InfrastructureSetup } from '@/components/plumbing/InfrastructureSetup';
import { ConnectionRequirements } from '@/components/plumbing/ConnectionRequirements';
import { PlumbingCanvas } from '@/components/plumbing/PlumbingCanvas';
import { WallMEPElevation } from '@/components/plumbing/WallMEPElevation';
import { ServiceElevation } from '@/components/plumbing/ServiceElevation';
import { BillOfMaterials } from '@/components/plumbing/BillOfMaterials';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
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
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

type CanvasTool = 'select' | 'draw-pipe' | 'draw-wire' | 'edit-route' | 'pan';

interface RouteWarning {
  routeId: string;
  routeType: 'plumbing' | 'electrical';
  message: string;
  fixtureType: string;
}

export const PlumbingElectricalTab: React.FC = () => {
  const { floorPlan, setFloorPlan } = useFloorPlanContext();
  const [autoMode, setAutoMode] = useState(true);
  const [isCalculating, setIsCalculating] = useState(false);
  const [showSetup, setShowSetup] = useState(false);
  const [selectedFixtureId, setSelectedFixtureId] = useState<string | null>(null);
  const [activeTool, setActiveTool] = useState<CanvasTool>('select');
  
  // Warning dialog state
  const [showWarningDialog, setShowWarningDialog] = useState(false);
  const [currentWarning, setCurrentWarning] = useState<RouteWarning | null>(null);
  
  // Visibility toggles
  const [showWaterSupply, setShowWaterSupply] = useState(true);
  const [showDrainage, setShowDrainage] = useState(true);
  const [showElectrical, setShowElectrical] = useState(true);
  const [showInfrastructure, setShowInfrastructure] = useState(true);
  
  // View state
  const [activeView, setActiveView] = useState<'plan' | 'elevation' | 'service'>('plan');
  const [selectedWallId, setSelectedWallId] = useState<string | null>(null);

  const fixturesWithPlumbing = useMemo(() => 
    floorPlan.fixtures.filter(f => f.category === 'bathroom' || f.category === 'kitchen'),
    [floorPlan.fixtures]
  );

  // Count manual vs auto routes
  const routeStats = useMemo(() => {
    const manualPlumbing = floorPlan.plumbingRoutes.filter(r => r.isManual).length;
    const manualElectrical = floorPlan.electricalRoutes.filter(r => r.isManual).length;
    const warningRoutes = floorPlan.plumbingRoutes.filter(r => r.hasWarning).length + 
                          floorPlan.electricalRoutes.filter(r => r.hasWarning).length;
    return {
      totalPlumbing: floorPlan.plumbingRoutes.length,
      totalElectrical: floorPlan.electricalRoutes.length,
      manualPlumbing,
      manualElectrical,
      autoPlumbing: floorPlan.plumbingRoutes.length - manualPlumbing,
      autoElectrical: floorPlan.electricalRoutes.length - manualElectrical,
      warnings: warningRoutes
    };
  }, [floorPlan.plumbingRoutes, floorPlan.electricalRoutes]);

  // Check if infrastructure needs to be set up
  const needsSetup = useMemo(() => {
    const hasWalls = floorPlan.walls.length > 0;
    const hasFixtures = fixturesWithPlumbing.length > 0;
    const hasRoutes = floorPlan.plumbingRoutes.length > 0 || floorPlan.electricalRoutes.length > 0;
    return hasWalls && hasFixtures && !hasRoutes && showSetup;
  }, [floorPlan.walls.length, fixturesWithPlumbing.length, floorPlan.plumbingRoutes.length, floorPlan.electricalRoutes.length, showSetup]);

  // Validate and update route warnings
  const validateRoutes = useCallback(() => {
    const wallSegments = wallsToSegments(floorPlan.walls, floorPlan.points);
    
    setFloorPlan(prev => {
      const updatedPlumbing = prev.plumbingRoutes.map(route => {
        if (!route.isManual) return { ...route, hasWarning: false, warningMessage: undefined };
        
        const routePoints: PathPoint[] = route.points.map(p => ({ x: p.x, y: p.y }));
        const start = routePoints[0];
        const end = routePoints[routePoints.length - 1];
        const optimalLength = calculateOptimalLength(start, end, wallSegments);
        const validation = validateRoute(routePoints, wallSegments, optimalLength);
        
        return {
          ...route,
          hasWarning: validation.severity !== 'ok',
          warningMessage: validation.message
        };
      });

      const updatedElectrical = prev.electricalRoutes.map(route => {
        if (!route.isManual) return { ...route, hasWarning: false, warningMessage: undefined };
        
        const routePoints: PathPoint[] = route.points.map(p => ({ x: p.x, y: p.y }));
        const start = routePoints[0];
        const end = routePoints[routePoints.length - 1];
        const optimalLength = calculateOptimalLength(start, end, wallSegments);
        const validation = validateRoute(routePoints, wallSegments, optimalLength);
        
        return {
          ...route,
          hasWarning: validation.severity !== 'ok',
          warningMessage: validation.message
        };
      });

      return {
        ...prev,
        plumbingRoutes: updatedPlumbing,
        electricalRoutes: updatedElectrical
      };
    });
  }, [floorPlan.walls, floorPlan.points, setFloorPlan]);

  // Calculate routes using tree-based topology
  const calculateRoutes = useCallback((forceReset: boolean = false) => {
    setIsCalculating(true);
    
    const wallSegments = wallsToSegments(floorPlan.walls, floorPlan.points);

    // Keep manual routes unless forceReset
    const manualPlumbing = forceReset ? [] : floorPlan.plumbingRoutes.filter(r => r.isManual);
    const manualElectrical = forceReset ? [] : floorPlan.electricalRoutes.filter(r => r.isManual);

    // Get fixtures that need routing (exclude those with manual routes)
    const fixturesForRouting = fixturesWithPlumbing.filter(f => {
      const hasManual = manualPlumbing.some(r => r.fixtureId === f.id) || 
                        manualElectrical.some(r => r.fixtureId === f.id);
      return forceReset || !hasManual;
    });

    // Generate tree-based routing
    const { infrastructureNodes, plumbingRoutes, electricalRoutes } = generateTreeRouting(
      fixturesForRouting,
      wallSegments,
      floorPlan.mainConnections,
      forceReset ? undefined : floorPlan.infrastructureNodes
    );

    // Validate topology
    const validation = validateTopology(
      [...manualPlumbing, ...plumbingRoutes],
      [...manualElectrical, ...electricalRoutes],
      infrastructureNodes
    );

    if (validation.warnings.length > 0) {
      console.warn('Topology warnings:', validation.warnings);
    }

    setFloorPlan(prev => ({
      ...prev,
      infrastructureNodes,
      plumbingRoutes: [...manualPlumbing, ...plumbingRoutes],
      electricalRoutes: [...manualElectrical, ...electricalRoutes]
    }));

    setIsCalculating(false);
  }, [fixturesWithPlumbing, floorPlan.walls, floorPlan.points, floorPlan.mainConnections, floorPlan.plumbingRoutes, floorPlan.electricalRoutes, floorPlan.infrastructureNodes, setFloorPlan]);

  // Reset specific route to auto
  const resetRouteToAuto = useCallback((routeId: string, routeType: 'plumbing' | 'electrical') => {
    // Simply remove the manual flag and recalculate
    if (routeType === 'plumbing') {
      setFloorPlan(prev => ({
        ...prev,
        plumbingRoutes: prev.plumbingRoutes.filter(r => r.id !== routeId)
      }));
    } else {
      setFloorPlan(prev => ({
        ...prev,
        electricalRoutes: prev.electricalRoutes.filter(r => r.id !== routeId)
      }));
    }
    
    // Recalculate to regenerate the route
    setTimeout(() => calculateRoutes(false), 100);
  }, [setFloorPlan, calculateRoutes]);

  // Handle warning dialog actions
  const handleKeepManualRoute = () => {
    setShowWarningDialog(false);
    setCurrentWarning(null);
    // Continue with recalculation excluding this route
    setIsCalculating(false);
  };

  const handleResetWarningRoute = () => {
    if (currentWarning) {
      resetRouteToAuto(currentWarning.routeId, currentWarning.routeType);
    }
    setShowWarningDialog(false);
    setCurrentWarning(null);
    // Re-run calculation after reset
    setTimeout(() => calculateRoutes(false), 100);
  };

  // Create a stable hash of fixture positions to detect movement
  const fixturePositionsHash = useMemo(() => 
    fixturesWithPlumbing.map(f => `${f.id}:${Math.round(f.cx)}:${Math.round(f.cy)}:${f.rotation}`).join('|'),
    [fixturesWithPlumbing]
  );

  // Recalculate when fixtures, walls, or main connections change
  useEffect(() => {
    if (autoMode && fixturesWithPlumbing.length > 0 && floorPlan.walls.length > 0) {
      const timer = setTimeout(() => calculateRoutes(false), 300);
      return () => clearTimeout(timer);
    }
  }, [autoMode, fixturePositionsHash, floorPlan.walls.length, floorPlan.points.length, floorPlan.mainConnections, calculateRoutes]);

  // Validate routes when they change
  useEffect(() => {
    if (floorPlan.plumbingRoutes.some(r => r.isManual) || floorPlan.electricalRoutes.some(r => r.isManual)) {
      validateRoutes();
    }
  }, [floorPlan.plumbingRoutes.length, floorPlan.electricalRoutes.length]);

  // Calculate totals
  const totalPipeLength = useMemo(() => 
    floorPlan.plumbingRoutes.reduce((sum, r) => sum + r.length, 0) / 100,
    [floorPlan.plumbingRoutes]
  );

  const totalWireLength = useMemo(() => 
    floorPlan.electricalRoutes.reduce((sum, r) => sum + r.length, 0) / 100,
    [floorPlan.electricalRoutes]
  );

  // Show setup wizard if needed
  if (needsSetup) {
    return <InfrastructureSetup onComplete={() => setShowSetup(false)} />;
  }

  return (
    <div className="h-full flex">
      {/* Left sidebar - Controls */}
      <div className="w-72 border-r p-4 flex flex-col gap-4 overflow-auto">
        {/* Tools */}
        <Card>
          <CardHeader className="py-3">
            <CardTitle className="text-sm">Tools</CardTitle>
          </CardHeader>
          <CardContent className="p-2">
            <ToggleGroup 
              type="single" 
              value={activeTool} 
              onValueChange={(v) => v && setActiveTool(v as CanvasTool)}
              className="justify-start flex-wrap"
            >
              <ToggleGroupItem value="select" aria-label="Select" className="gap-2">
                <MousePointer className="h-4 w-4" />
                Select
              </ToggleGroupItem>
              <ToggleGroupItem value="edit-route" aria-label="Edit Route" className="gap-2">
                <Pencil className="h-4 w-4" />
                Edit
              </ToggleGroupItem>
              <ToggleGroupItem value="pan" aria-label="Pan" className="gap-2">
                <Move className="h-4 w-4" />
                Pan
              </ToggleGroupItem>
            </ToggleGroup>
          </CardContent>
        </Card>

        {/* Mode & Visibility */}
        <Card>
          <CardHeader className="py-3">
            <CardTitle className="text-sm flex items-center justify-between">
              <span>Settings</span>
              <Badge variant={autoMode ? 'default' : 'secondary'} className="text-xs">
                {autoMode ? 'Auto' : 'Manual'}
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-center justify-between">
              <Label htmlFor="auto-mode" className="text-sm">Auto Routing</Label>
              <Switch id="auto-mode" checked={autoMode} onCheckedChange={setAutoMode} />
            </div>
            
            {/* Route stats */}
            <div className="flex gap-2 text-xs">
              {routeStats.manualPlumbing + routeStats.manualElectrical > 0 && (
                <Badge variant="outline" className="gap-1">
                  <Lock className="h-3 w-3" />
                  {routeStats.manualPlumbing + routeStats.manualElectrical} manual
                </Badge>
              )}
              {routeStats.warnings > 0 && (
                <Badge variant="destructive" className="gap-1">
                  <AlertTriangle className="h-3 w-3" />
                  {routeStats.warnings} issues
                </Badge>
              )}
            </div>

            <div className="border-t pt-3 space-y-2">
              <Label className="text-xs text-muted-foreground">Show Layers</Label>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full bg-blue-500" />
                  <Label htmlFor="show-water" className="text-sm">Water Supply</Label>
                </div>
                <Switch id="show-water" checked={showWaterSupply} onCheckedChange={setShowWaterSupply} />
              </div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full bg-amber-700" />
                  <Label htmlFor="show-drain" className="text-sm">Drainage</Label>
                </div>
                <Switch id="show-drain" checked={showDrainage} onCheckedChange={setShowDrainage} />
              </div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full bg-yellow-500" />
                  <Label htmlFor="show-elec" className="text-sm">Electrical</Label>
                </div>
                <Switch id="show-elec" checked={showElectrical} onCheckedChange={setShowElectrical} />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Connection Requirements */}
        <ConnectionRequirements 
          onFixtureClick={setSelectedFixtureId}
          highlightedFixtureId={selectedFixtureId}
        />

        {/* Material Summary - replaced with full BOM */}
        <BillOfMaterials />

        {/* Actions */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button 
              variant="outline" 
              className="w-full"
              disabled={isCalculating || fixturesWithPlumbing.length === 0}
            >
              <RefreshCw className={`h-4 w-4 mr-2 ${isCalculating ? 'animate-spin' : ''}`} />
              Recalculate Routes
              <ChevronDown className="h-4 w-4 ml-auto" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-56">
            <DropdownMenuItem onClick={() => calculateRoutes(false)}>
              <Unlock className="h-4 w-4 mr-2" />
              Recalculate Auto Routes Only
              <span className="text-xs text-muted-foreground ml-auto">
                Keeps manual edits
              </span>
            </DropdownMenuItem>
            <DropdownMenuItem 
              onClick={() => calculateRoutes(true)}
              className="text-destructive"
            >
              <RefreshCw className="h-4 w-4 mr-2" />
              Reset All to Auto Routing
              <span className="text-xs text-muted-foreground ml-auto">
                Clears manual edits
              </span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Main view area with tabs */}
      <div className="flex-1 flex flex-col">
        <Tabs value={activeView} onValueChange={(v) => setActiveView(v as typeof activeView)} className="flex-1 flex flex-col">
          <div className="border-b px-4 py-2 flex items-center gap-4">
            <TabsList>
              <TabsTrigger value="plan" className="gap-2">
                <LayoutGrid className="h-4 w-4" />
                Plan View
              </TabsTrigger>
              <TabsTrigger value="elevation" className="gap-2">
                <Layers className="h-4 w-4" />
                Wall Elevation
              </TabsTrigger>
              <TabsTrigger value="service" className="gap-2">
                <Eye className="h-4 w-4" />
                Service View
              </TabsTrigger>
            </TabsList>
            
            {(activeView === 'elevation' || activeView === 'service') && (
              <Select value={selectedWallId || ''} onValueChange={setSelectedWallId}>
                <SelectTrigger className="w-48">
                  <SelectValue placeholder="Select a wall" />
                </SelectTrigger>
                <SelectContent>
                  {floorPlan.walls.map((wall, idx) => (
                    <SelectItem key={wall.id} value={wall.id}>
                      Wall {idx + 1} ({wall.material})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
          
          <TabsContent value="plan" className="flex-1 m-0">
            <PlumbingCanvas
              onFixtureSelect={setSelectedFixtureId}
              selectedFixtureId={selectedFixtureId}
              activeTool={activeTool}
              showWaterSupply={showWaterSupply}
              showDrainage={showDrainage}
              showElectrical={showElectrical}
              showInfrastructure={showInfrastructure}
            />
          </TabsContent>
          
          <TabsContent value="elevation" className="flex-1 m-0">
            <WallMEPElevation 
              selectedWallId={selectedWallId}
              onWallSelect={setSelectedWallId}
            />
          </TabsContent>
          
          <TabsContent value="service" className="flex-1 m-0">
            <ServiceElevation selectedWallId={selectedWallId} />
          </TabsContent>
        </Tabs>
      </div>

      {/* Warning Dialog */}
      <AlertDialog open={showWarningDialog} onOpenChange={setShowWarningDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-destructive" />
              Manual Route Issue Detected
            </AlertDialogTitle>
            <AlertDialogDescription className="space-y-2">
              <p>
                The manual route for <strong>{currentWarning?.fixtureType}</strong> has an issue:
              </p>
              <p className="bg-destructive/10 p-3 rounded-lg text-destructive font-medium">
                {currentWarning?.message}
              </p>
              <p>
                Would you like to keep your manual edits or reset this route to automatic routing?
              </p>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={handleKeepManualRoute}>
              <Lock className="h-4 w-4 mr-2" />
              Keep Manual Route
            </AlertDialogCancel>
            <AlertDialogAction onClick={handleResetWarningRoute}>
              <RefreshCw className="h-4 w-4 mr-2" />
              Reset to Auto Routing
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};
