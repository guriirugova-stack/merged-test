import React, { useState, useMemo, useCallback } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Label } from '@/components/ui/label';
import { useFloorPlanContext } from '@/contexts/FloorPlanContext';
import { TILE_LIBRARY, Tile, WallTileSection, isWallCurved, isWallSloped, isTileSuitableForCurve, getRecommendedTileSize } from '@/types/floorPlan';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { TilesCanvas } from '@/components/tiles/TilesCanvas';
import { WallElevationViewer } from '@/components/tiles/WallElevationViewer';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { 
  calculateWallDimensions, 
  calculateTileLayout, 
  calculateMaterials,
  calculateFullTileEstimate,
  calculateProjectFromSections,
  CutOptimizationResult
} from '@/utils/tileCalculator';
import { generateCutListPDF } from '@/utils/pdfExport';
import { calculateArcInfo } from '@/utils/arcUtils';
import { Grid3X3, Paintbrush, Check, Calculator, ChevronRight, Scissors, Recycle, AlertTriangle, Waves, TrendingUp, FileDown, Loader2 } from 'lucide-react';
import { LeftoverReusePanel } from '@/components/tiles/LeftoverReusePanel';
import { LeftoverFlowDiagram } from '@/components/tiles/LeftoverFlowDiagram';

export const TilesTab: React.FC = () => {
  const { floorPlan, assignTileToWall, updateWallTileSections } = useFloorPlanContext();
  const [selectedTile, setSelectedTile] = useState<Tile | null>(null);
  const [selectedWallId, setSelectedWallId] = useState<string | null>(null);
  const [jointWidth, setJointWidth] = useState(3);
  const [groutColor, setGroutColor] = useState('#d1d5db');
  const [showTilePreview, setShowTilePreview] = useState(true);
  const [isExportingPDF, setIsExportingPDF] = useState(false);

  // Get selected wall and its index
  const selectedWall = useMemo(() => 
    floorPlan.walls.find(w => w.id === selectedWallId) ?? null,
    [floorPlan.walls, selectedWallId]
  );

  const selectedWallIndex = useMemo(() => 
    floorPlan.walls.findIndex(w => w.id === selectedWallId),
    [floorPlan.walls, selectedWallId]
  );

  // Get tile assigned to selected wall (if any)
  const selectedWallTileSection = useMemo(() => 
    floorPlan.tileSections.find(s => s.wallId === selectedWallId),
    [floorPlan.tileSections, selectedWallId]
  );

  const selectedWallTile = useMemo(() => 
    selectedWallTileSection ? TILE_LIBRARY.find(t => t.id === selectedWallTileSection.tileId) : null,
    [selectedWallTileSection]
  );

  // Effective tile: library selection OR wall's assigned tile
  const effectiveTile = selectedTile || selectedWallTile;

  // Calculate wall dimensions with curved/sloped info
  const wallDimensions = useMemo(() => 
    calculateWallDimensions(floorPlan.walls, floorPlan.points),
    [floorPlan.walls, floorPlan.points]
  );

  // Selected wall dimension
  const selectedWallDimension = useMemo(() => 
    wallDimensions.find(d => d.wallId === selectedWallId),
    [wallDimensions, selectedWallId]
  );
  
  // Get selected wall object for curved/sloped checks
  const selectedWallObj = useMemo(() => 
    floorPlan.walls.find(w => w.id === selectedWallId),
    [floorPlan.walls, selectedWallId]
  );
  
  // Check if selected tile is suitable for selected wall
  const tileWarning = useMemo(() => {
    if (!selectedTile || !selectedWallObj || !selectedWallDimension) return null;
    
    if (selectedWallDimension.isCurved && selectedWallDimension.curveRadius) {
      if (!isTileSuitableForCurve(selectedTile, selectedWallDimension.curveRadius)) {
        const rec = getRecommendedTileSize(selectedWallDimension.curveRadius);
        return {
          type: 'curve',
          message: `Large tiles not recommended for this curved wall (R=${selectedWallDimension.curveRadius.toFixed(0)}cm)`,
          recommendation: rec.recommendation
        };
      }
    }
    return null;
  }, [selectedTile, selectedWallObj, selectedWallDimension]);
  
  // Count special walls
  const curvedWallCount = useMemo(() => 
    floorPlan.walls.filter(w => isWallCurved(w)).length,
    [floorPlan.walls]
  );
  
  const slopedWallCount = useMemo(() => 
    floorPlan.walls.filter(w => isWallSloped(w)).length,
    [floorPlan.walls]
  );

  const totalWallArea = useMemo(() => 
    wallDimensions.reduce((sum, d) => sum + d.area, 0),
    [wallDimensions]
  );

  const totalPerimeter = useMemo(() => 
    wallDimensions.reduce((sum, d) => sum + (d.length * 2 + d.height * 2) / 100, 0),
    [wallDimensions]
  );

  // Calculation for selected wall only (with wastage factors)
  const selectedWallCalculation = useMemo(() => {
    if (!effectiveTile || !selectedWallDimension) return null;
    
    // Pass slope info for proper angled cut calculations
    const slopeInfo = selectedWallDimension.isSlopedHeight && selectedWallDimension.startHeight && selectedWallDimension.endHeight
      ? { startHeight: selectedWallDimension.startHeight, endHeight: selectedWallDimension.endHeight }
      : undefined;
    
    const layout = calculateTileLayout(
      selectedWallDimension.length, 
      selectedWallDimension.height, 
      effectiveTile, 
      0, 
      0, 
      jointWidth,
      'grid',
      slopeInfo
    );
    const materials = calculateMaterials(selectedWallDimension.area, (selectedWallDimension.length * 2 + selectedWallDimension.height * 2) / 100, effectiveTile, jointWidth);
    
    // Apply wastage factors
    const baseTileCount = layout.fullTiles + layout.cutTiles.reduce((sum, c) => sum + c.count, 0);
    const wastageFactor = selectedWallDimension.curveWastageFactor * selectedWallDimension.slopeWastageFactor;
    const adjustedTileCount = Math.ceil(baseTileCount * wastageFactor);
    
    return {
      ...layout,
      totalTiles: adjustedTileCount,
      baseTiles: baseTileCount,
      area: selectedWallDimension.area,
      ...materials,
      cost: adjustedTileCount * effectiveTile.pricePerUnit,
      wastageFactor,
      isCurved: selectedWallDimension.isCurved,
      curveRadius: selectedWallDimension.curveRadius,
      isSloped: selectedWallDimension.isSlopedHeight,
      slopeAngle: selectedWallDimension.slopeAngle
    };
  }, [effectiveTile, selectedWallDimension, jointWidth]);

  // Full project calculation with cut tiles
  const fullCalculation = useMemo(() => {
    if (!effectiveTile) return null;
    return calculateFullTileEstimate(floorPlan.walls, floorPlan.points, effectiveTile, 1.1, jointWidth);
  }, [effectiveTile, floorPlan.walls, floorPlan.points, jointWidth]);

  // Per-wall breakdown with special wall info
  const wallBreakdown = useMemo(() => {
    if (!effectiveTile) return [];
    return wallDimensions.map((dim, idx) => {
      const layout = calculateTileLayout(dim.length, dim.height, effectiveTile, 0, 0, jointWidth);
      const section = floorPlan.tileSections.find(s => s.wallId === dim.wallId);
      const wall = floorPlan.walls[idx];
      
      return {
        wallId: dim.wallId,
        length: dim.length,
        height: dim.height,
        area: dim.area,
        fullTiles: layout.fullTiles,
        cutTiles: layout.cutTiles,
        totalTiles: layout.fullTiles + layout.cutTiles.reduce((sum, c) => sum + c.count, 0),
        hasTile: !!section,
        assignedTileId: section?.tileId,
        isCurved: dim.isCurved,
        curveRadius: dim.curveRadius,
        isSloped: dim.isSlopedHeight,
        slopeAngle: dim.slopeAngle,
        curveWastageFactor: dim.curveWastageFactor,
        slopeWastageFactor: dim.slopeWastageFactor
      };
    });
  }, [effectiveTile, wallDimensions, floorPlan.tileSections, floorPlan.walls, jointWidth]);

  const materials = useMemo(() => {
    if (!effectiveTile) return null;
    return calculateMaterials(totalWallArea, totalPerimeter, effectiveTile, jointWidth);
  }, [effectiveTile, totalWallArea, totalPerimeter, jointWidth]);

  const totalCost = useMemo(() => {
    if (!effectiveTile || !fullCalculation) return 0;
    return fullCalculation.totalTiles * effectiveTile.pricePerUnit;
  }, [effectiveTile, fullCalculation]);

  // Project calculation from actual assigned sections (with cut optimization)
  const projectCalculation = useMemo(() => {
    if (floorPlan.tileSections.length === 0) return null;
    return calculateProjectFromSections(floorPlan.walls, floorPlan.points, floorPlan.tileSections, TILE_LIBRARY);
  }, [floorPlan.walls, floorPlan.points, floorPlan.tileSections]);

  // Handle applying tiles with settings from elevation viewer
  const handleApplyTile = useCallback((wallId: string, settings: Partial<WallTileSection>) => {
    if (settings.tileId) {
      assignTileToWall(wallId, settings.tileId, settings);
    }
  }, [assignTileToWall]);

  // Handle saving multiple sections for a wall
  const handleSaveSections = useCallback((wallId: string, sections: Partial<WallTileSection>[]) => {
    if (sections.length > 0 && sections.some(s => s.tileId)) {
      updateWallTileSections(wallId, sections);
    }
  }, [updateWallTileSections]);

  const handleApplyToAllWalls = useCallback((settings: Partial<WallTileSection>) => {
    if (settings.tileId) {
      floorPlan.walls.forEach(wall => {
        assignTileToWall(wall.id, settings.tileId!, settings);
      });
    }
  }, [floorPlan.walls, assignTileToWall]);

  // Count walls with tiles assigned
  const tiledWallCount = useMemo(() => {
    const tiledWallIds = new Set(floorPlan.tileSections.map(s => s.wallId));
    return tiledWallIds.size;
  }, [floorPlan.tileSections]);

  // PDF Export handler
  const handleExportPDF = useCallback(async () => {
    if (!projectCalculation?.optimization || !projectCalculation.walls) return;
    
    setIsExportingPDF(true);
    try {
      // Small delay to show loading state
      await new Promise(resolve => setTimeout(resolve, 100));
      
      generateCutListPDF({
        projectName: floorPlan.name,
        optimization: projectCalculation.optimization,
        wallResults: projectCalculation.walls,
        walls: floorPlan.walls,
        points: floorPlan.points,
        tiles: TILE_LIBRARY
      });
    } catch (error) {
      console.error('Error generating PDF:', error);
    } finally {
      setIsExportingPDF(false);
    }
  }, [projectCalculation, floorPlan]);

  return (
    <div className="h-full flex">
      {/* Left sidebar - Tile Library (narrower) */}
      <div className="w-48 border-r p-3 flex flex-col gap-3">
        <Card>
          <CardHeader className="py-2 px-3">
            <CardTitle className="text-xs flex items-center gap-2">
              <Grid3X3 className="h-3 w-3" />
              Tile Library
            </CardTitle>
          </CardHeader>
          <CardContent className="p-2">
            <ScrollArea className="h-[280px]">
              <div className="space-y-1.5 p-0.5">
                {TILE_LIBRARY.map(tile => (
                  <Button
                    key={tile.id}
                    variant={selectedTile?.id === tile.id ? 'default' : 'outline'}
                    className="w-full justify-start h-auto py-1.5 px-2"
                    onClick={() => setSelectedTile(tile)}
                  >
                    <div className="flex items-center gap-2 w-full">
                      <div 
                        className="w-6 h-6 rounded border shrink-0" 
                        style={{ backgroundColor: tile.color }} 
                      />
                      <div className="text-left flex-1 min-w-0">
                        <div className="font-medium truncate text-xs">{tile.name}</div>
                        <div className="text-[10px] text-muted-foreground">
                          {tile.width}×{tile.height}cm
                        </div>
                      </div>
                    </div>
                  </Button>
                ))}
              </div>
            </ScrollArea>
          </CardContent>
        </Card>

        {/* Joint width control */}
        <Card>
          <CardContent className="p-3 space-y-2">
            <Label className="text-xs">Joint Width: {jointWidth}mm</Label>
            <Slider
              value={[jointWidth]}
              onValueChange={([v]) => setJointWidth(v)}
              min={1}
              max={10}
              step={0.5}
            />
          </CardContent>
        </Card>

        {/* Quick stats */}
        <Card>
          <CardContent className="p-3 space-y-1 text-xs">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Walls</span>
              <span className="font-medium">{floorPlan.walls.length}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Tiled</span>
              <span className="font-medium">{tiledWallCount}/{floorPlan.walls.length}</span>
            </div>
            {fullCalculation && (
              <div className="flex justify-between pt-1 border-t">
                <span className="text-muted-foreground">Est. Cost</span>
                <span className="font-bold">${totalCost.toFixed(0)}</span>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Center - Reduced Canvas (wall selection) */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Canvas - smaller height */}
        <div className="h-[45%] min-h-[200px] border-b">
          <TilesCanvas
            selectedTile={selectedTile}
            selectedWallId={selectedWallId}
            onWallSelect={setSelectedWallId}
            jointWidth={jointWidth}
            showTilePreview={showTilePreview}
          />
        </div>

        {/* Bottom panel - Calculations */}
        <div className="flex-1 p-4 overflow-auto">
          {/* Selected Wall Calculations */}
          {selectedWallId && selectedWallCalculation && effectiveTile ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Calculator className="h-4 w-4 text-primary" />
                  <h4 className="font-semibold text-sm">Wall {selectedWallIndex + 1} Calculations</h4>
                  <Badge variant="outline" className="text-xs">
                    {effectiveTile.name} ({effectiveTile.width}×{effectiveTile.height}cm)
                  </Badge>
                </div>
              </div>
              
              <div className="grid grid-cols-6 gap-2 text-sm">
                <div className="p-2 bg-muted rounded-lg text-center">
                  <p className="text-muted-foreground text-[10px]">Area</p>
                  <p className="font-medium text-sm">{selectedWallCalculation.area.toFixed(1)} m²</p>
                </div>
                <div className="p-2 bg-muted rounded-lg text-center">
                  <p className="text-muted-foreground text-[10px]">Tiles</p>
                  <p className="font-medium text-base">{selectedWallCalculation.totalTiles}</p>
                </div>
                <div className="p-2 bg-muted rounded-lg text-center">
                  <p className="text-muted-foreground text-[10px]">Full</p>
                  <p className="font-medium text-base text-green-600">{selectedWallCalculation.fullTiles}</p>
                </div>
                <div className="p-2 bg-muted rounded-lg text-center">
                  <p className="text-muted-foreground text-[10px]">Cut</p>
                  <p className="font-medium text-base text-amber-600">
                    {selectedWallCalculation.cutTiles.reduce((sum, c) => sum + c.count, 0)}
                  </p>
                </div>
                <div className="p-2 bg-muted rounded-lg text-center">
                  <p className="text-muted-foreground text-[10px]">Grout</p>
                  <p className="font-medium text-sm">{selectedWallCalculation.groutKg.toFixed(1)} kg</p>
                </div>
                <div className="p-2 bg-muted rounded-lg text-center">
                  <p className="text-muted-foreground text-[10px]">Cost</p>
                  <p className="font-bold text-sm">${selectedWallCalculation.cost.toFixed(0)}</p>
                </div>
              </div>

              {/* Cut tiles preview with sloped wall info */}
              {selectedWallCalculation.cutTiles.length > 0 && (
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs text-muted-foreground">Cuts needed:</span>
                    {selectedWallCalculation.cutTiles.slice(0, 3).map((cut, idx) => (
                      <Badge 
                        key={idx} 
                        variant="secondary" 
                        className={`text-[10px] ${cut.cutType === 'angled' || cut.cutType === 'triangular' ? 'border-red-400 bg-red-50 dark:bg-red-950' : ''}`}
                        title={cut.leftEdgeHeight !== undefined && cut.rightEdgeHeight !== undefined 
                          ? `Mark: L=${cut.leftEdgeHeight.toFixed(1)}cm → R=${cut.rightEdgeHeight.toFixed(1)}cm` 
                          : undefined}
                      >
                        {cut.cutWidth.toFixed(0)}×{cut.cutHeight.toFixed(0)}cm
                        {cut.cutAngle && cut.cutAngle > 0 ? ` @${cut.cutAngle.toFixed(0)}°` : ''}
                        {cut.leftEdgeHeight !== undefined && cut.rightEdgeHeight !== undefined && (cut.cutType === 'angled' || cut.cutType === 'triangular')
                          ? ` (L:${cut.leftEdgeHeight.toFixed(1)}→R:${cut.rightEdgeHeight.toFixed(1)})` 
                          : ''}
                        {cut.cutType === 'triangular' ? ' △' : ''}
                        {' '}(×{cut.count})
                      </Badge>
                    ))}
                    {selectedWallCalculation.cutTiles.length > 3 && (
                      <Badge variant="outline" className="text-[10px]">
                        +{selectedWallCalculation.cutTiles.length - 3} more
                      </Badge>
                    )}
                  </div>
                  
                  {/* Sloped wall info */}
                  {selectedWallCalculation.slopedWallInfo && (
                    <div className="flex items-center gap-2 text-xs">
                      <Badge variant="outline" className="text-xs bg-red-50 dark:bg-red-950 border-red-300">
                        <TrendingUp className="h-3 w-3 mr-1" />
                        Slope: {selectedWallCalculation.slopedWallInfo.slopeAngle.toFixed(1)}°
                      </Badge>
                      {selectedWallCalculation.slopedWallInfo.angledCutCount > 0 && (
                        <Badge variant="secondary" className="text-xs">
                          {selectedWallCalculation.slopedWallInfo.angledCutCount} angled cuts
                        </Badge>
                      )}
                      {selectedWallCalculation.slopedWallInfo.trianglePieces > 0 && (
                        <Badge variant="secondary" className="text-xs">
                          {selectedWallCalculation.slopedWallInfo.trianglePieces} triangle pieces
                        </Badge>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Full Project Summary Expandable */}
              {fullCalculation && materials && (
                <Tabs defaultValue="project" className="mt-2">
                  <TabsList className="grid w-full grid-cols-4 h-8">
                    <TabsTrigger value="project" className="text-xs">Full Project</TabsTrigger>
                    <TabsTrigger value="cuts" className="text-xs">All Cuts</TabsTrigger>
                    <TabsTrigger value="optimize" className="text-xs flex items-center gap-1">
                      <Recycle className="h-3 w-3" />
                      Optimize
                    </TabsTrigger>
                    <TabsTrigger value="walls" className="text-xs">Per Wall</TabsTrigger>
                  </TabsList>

                  <TabsContent value="project" className="mt-2">
                    <div className="grid grid-cols-6 gap-2 text-sm">
                      <div className="p-2 bg-primary/10 rounded-lg text-center border border-primary/20">
                        <p className="text-muted-foreground text-[10px]">Total Tiles</p>
                        <p className="font-bold text-base">{fullCalculation.totalTiles}</p>
                      </div>
                      <div className="p-2 bg-muted rounded-lg text-center">
                        <p className="text-muted-foreground text-[10px]">Full</p>
                        <p className="font-medium text-base text-green-600">{fullCalculation.fullTiles}</p>
                      </div>
                      <div className="p-2 bg-muted rounded-lg text-center">
                        <p className="text-muted-foreground text-[10px]">Cut</p>
                        <p className="font-medium text-base text-amber-600">
                          {fullCalculation.cutTiles.reduce((sum, c) => sum + c.count, 0)}
                        </p>
                      </div>
                      <div className="p-2 bg-muted rounded-lg text-center">
                        <p className="text-muted-foreground text-[10px]">Grout</p>
                        <p className="font-medium text-sm">{materials.groutKg.toFixed(1)} kg</p>
                      </div>
                      <div className="p-2 bg-muted rounded-lg text-center">
                        <p className="text-muted-foreground text-[10px]">Adhesive</p>
                        <p className="font-medium text-sm">{materials.adhesiveKg.toFixed(1)} kg</p>
                      </div>
                      <div className="p-2 bg-primary/10 rounded-lg text-center border border-primary/20">
                        <p className="text-muted-foreground text-[10px]">Total Cost</p>
                        <p className="font-bold text-base">${totalCost.toFixed(0)}</p>
                      </div>
                    </div>
                  </TabsContent>

                  <TabsContent value="cuts" className="mt-2">
                    {fullCalculation.cutTiles.length > 0 ? (
                      <ScrollArea className="h-[60px]">
                        <div className="flex gap-2 flex-wrap">
                          {fullCalculation.cutTiles.map((cut, idx) => (
                            <div 
                              key={idx} 
                              className="flex items-center gap-2 p-1.5 border rounded-lg"
                              title={cut.leftEdgeHeight !== undefined && cut.rightEdgeHeight !== undefined 
                                ? `Builder mark: Left=${cut.leftEdgeHeight.toFixed(1)}cm, Right=${cut.rightEdgeHeight.toFixed(1)}cm` 
                                : undefined}
                            >
                              <div 
                                className={`border-2 border-dashed rounded ${cut.cutType === 'angled' || cut.cutType === 'triangular' ? 'border-red-500' : 'border-amber-500'}`}
                                style={{ 
                                  width: Math.min(cut.cutWidth * 0.4, 32),
                                  height: Math.min(cut.cutHeight * 0.4, 24),
                                  backgroundColor: effectiveTile.color + '40'
                                }}
                              />
                              <div className="text-xs">
                                <p className="font-medium">
                                  {cut.cutWidth.toFixed(0)}×{cut.cutHeight.toFixed(0)}cm
                                  {cut.cutAngle ? ` @${cut.cutAngle.toFixed(0)}°` : ''}
                                </p>
                                {cut.leftEdgeHeight !== undefined && cut.rightEdgeHeight !== undefined && (
                                  <p className="text-[10px] text-blue-600 dark:text-blue-400">
                                    L:{cut.leftEdgeHeight.toFixed(1)} → R:{cut.rightEdgeHeight.toFixed(1)}cm
                                  </p>
                                )}
                                <p className="text-[10px] text-muted-foreground">×{cut.count}</p>
                              </div>
                            </div>
                          ))}
                        </div>
                      </ScrollArea>
                    ) : (
                      <p className="text-muted-foreground text-center py-2 text-xs">No cuts required!</p>
                    )}
                  </TabsContent>

                  <TabsContent value="optimize" className="mt-2">
                    {projectCalculation?.optimization ? (
                      <div className="space-y-3">
                        {/* PDF Export Button */}
                        <div className="flex justify-end">
                          <TooltipProvider>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={handleExportPDF}
                                  disabled={isExportingPDF}
                                  className="h-8 text-xs"
                                >
                                  {isExportingPDF ? (
                                    <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                                  ) : (
                                    <FileDown className="h-3.5 w-3.5 mr-1.5" />
                                  )}
                                  Download Cut List (PDF)
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>
                                <p>Export printable cut list with reuse instructions</p>
                              </TooltipContent>
                            </Tooltip>
                          </TooltipProvider>
                        </div>

                        {/* Two calculation modes: Standard vs Optimized */}
                        <div className="grid grid-cols-2 gap-3">
                          {/* Standard calculation box */}
                          <div className="p-3 border rounded-lg bg-muted/30">
                            <div className="flex items-center gap-2 mb-2">
                              <Scissors className="h-4 w-4 text-muted-foreground" />
                              <span className="text-xs font-medium">Standard (1 cut = 1 tile)</span>
                            </div>
                            <div className="text-2xl font-bold">{projectCalculation.optimization.standardTilesNeeded} tiles</div>
                            <div className="text-sm text-muted-foreground">${projectCalculation.optimization.standardCost.toFixed(0)}</div>
                          </div>
                          
                          {/* Optimized calculation box */}
                          <div className="p-3 border-2 border-green-500/50 rounded-lg bg-green-500/5">
                            <div className="flex items-center gap-2 mb-2">
                              <Recycle className="h-4 w-4 text-green-600" />
                              <span className="text-xs font-medium text-green-700">Optimized (reuse leftovers)</span>
                            </div>
                            <div className="text-2xl font-bold text-green-600">{projectCalculation.optimization.optimizedTilesNeeded} tiles</div>
                            <div className="text-sm text-green-600">${projectCalculation.optimization.optimizedCost.toFixed(0)}</div>
                          </div>
                        </div>

                        {/* Savings summary */}
                        {projectCalculation.optimization.tilesSaved > 0 && (
                          <div className="flex items-center justify-center gap-4 p-2 bg-green-500/10 rounded-lg border border-green-500/20">
                            <div className="text-center">
                              <div className="text-lg font-bold text-green-600">
                                -{projectCalculation.optimization.tilesSaved} tiles
                              </div>
                              <div className="text-[10px] text-muted-foreground">Tiles saved</div>
                            </div>
                            <div className="h-8 w-px bg-green-500/30" />
                            <div className="text-center">
                              <div className="text-lg font-bold text-green-600">
                                -${projectCalculation.optimization.costSaved.toFixed(0)}
                              </div>
                              <div className="text-[10px] text-muted-foreground">Cost saved</div>
                            </div>
                          </div>
                        )}

                        {/* Builder Instructions - How to Save Tiles */}
                        {projectCalculation.optimization.tilesSaved > 0 && (
                          <div className="p-3 bg-blue-50 dark:bg-blue-950 border border-blue-200 dark:border-blue-800 rounded-lg">
                            <p className="text-xs font-medium text-blue-700 dark:text-blue-300 mb-2 flex items-center gap-1">
                              📋 How to Save {projectCalculation.optimization.tilesSaved} Tiles:
                            </p>
                            <ol className="text-[11px] text-blue-800 dark:text-blue-200 space-y-1.5 ml-3">
                              <li><strong>1. Keep All Leftovers</strong> — Don't throw away cut portions until the job is complete</li>
                              <li><strong>2. Match Before Cutting</strong> — Check your leftover pile before making each new cut</li>
                              <li><strong>3. Label Leftovers</strong> — Write dimensions on the back of each leftover piece</li>
                              <li><strong>4. Cut Strategically</strong> — Make cuts that leave reusable rectangular pieces</li>
                            </ol>
                          </div>
                        )}

                        {/* Patterned Tile Warning */}
                        {projectCalculation.optimization.tilesSaved > 0 && (
                          <div className="p-3 bg-amber-50 dark:bg-amber-950 border border-amber-300 dark:border-amber-700 rounded-lg">
                            <p className="text-xs font-medium text-amber-700 dark:text-amber-300 mb-1.5 flex items-center gap-1">
                              <AlertTriangle className="h-3.5 w-3.5" />
                              Patterned Tiles Warning
                            </p>
                            <p className="text-[11px] text-amber-800 dark:text-amber-200 mb-2">
                              If your tiles have directional patterns, textures, or designs:
                            </p>
                            <ul className="text-[10px] text-amber-700 dark:text-amber-300 space-y-0.5 ml-3">
                              <li>• Pattern orientation may not match when reusing leftovers</li>
                              <li>• Visible seams may appear where pieces are joined</li>
                              <li>• Consider buying extra tiles instead of reusing cuts</li>
                            </ul>
                            <p className="text-[10px] text-amber-600 dark:text-amber-400 mt-2 italic">
                              ✓ This optimization works best for solid colors or random patterns
                            </p>
                          </div>
                        )}
                        
                        {/* Reuse details - New clean component */}
                        <LeftoverReusePanel optimization={projectCalculation.optimization} />
                        
                        {/* Leftover Flow Diagram */}
                        <LeftoverFlowDiagram 
                          optimization={projectCalculation.optimization} 
                          walls={floorPlan.walls} 
                        />
                        
                        {projectCalculation.optimization.tilesSaved === 0 && (
                          <p className="text-xs text-muted-foreground text-center py-1">
                            No optimization opportunities found - cuts are too different in size to combine
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="text-center py-3 text-sm text-muted-foreground">
                        <Scissors className="h-6 w-6 mx-auto mb-1 opacity-30" />
                        <p>Apply tiles to walls to see optimization opportunities</p>
                      </div>
                    )}
                  </TabsContent>

                  <TabsContent value="walls" className="mt-2">
                    <ScrollArea className="h-[60px]">
                      <div className="flex gap-2 flex-wrap">
                        {wallBreakdown.map((wall, idx) => (
                          <div 
                            key={wall.wallId} 
                            className={`p-1.5 border rounded-lg min-w-[90px] cursor-pointer transition-colors ${
                              selectedWallId === wall.wallId ? 'border-primary bg-primary/5' : 'hover:bg-accent/50'
                            }`}
                            onClick={() => setSelectedWallId(wall.wallId)}
                          >
                            <div className="flex justify-between items-center mb-0.5">
                              <span className="font-medium text-[10px]">Wall {idx + 1}</span>
                              {wall.hasTile && <Check className="h-2.5 w-2.5 text-green-500" />}
                            </div>
                            <Badge variant="outline" className="text-[9px] h-4">{wall.area.toFixed(1)}m²</Badge>
                            <div className="flex gap-1 mt-0.5 text-[9px]">
                              <span className="text-green-600">{wall.fullTiles}</span>
                              <span className="text-amber-600">{wall.cutTiles.reduce((sum, c) => sum + c.count, 0)}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </ScrollArea>
                  </TabsContent>
                </Tabs>
              )}
            </div>
          ) : !selectedWallId ? (
            <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground text-sm gap-2">
              <ChevronRight className="h-8 w-8 opacity-30" />
              <p>Select a wall on the canvas to see calculations</p>
              <p className="text-xs opacity-70">Click on any wall to view detailed tile estimates</p>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground text-sm gap-2">
              <Grid3X3 className="h-8 w-8 opacity-30" />
              <p>No tiles applied to this wall</p>
              <p className="text-xs opacity-70">Select a tile from the library or use the elevation viewer</p>
            </div>
          )}
        </div>
      </div>

      {/* Right - Wall Elevation Viewer */}
      <WallElevationViewer
        wall={selectedWall}
        wallIndex={selectedWallIndex}
        selectedTile={selectedTile}
        jointWidth={jointWidth}
        groutColor={groutColor}
        tiles={TILE_LIBRARY}
        onApplyTile={handleApplyTile}
        onApplyToAll={handleApplyToAllWalls}
        onSaveSections={handleSaveSections}
      />
    </div>
  );
};