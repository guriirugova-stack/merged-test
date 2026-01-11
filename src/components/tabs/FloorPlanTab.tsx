import React, { useState, useCallback } from 'react';
import { Canvas2D } from '@/components/floor-plan/Canvas2D';
import { Toolbar } from '@/components/floor-plan/Toolbar';
import { PropertiesPanel } from '@/components/floor-plan/PropertiesPanel';
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from '@/components/ui/resizable';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { useFloorPlanContext } from '@/contexts/FloorPlanContext';
import { Grid3X3, Droplets, Zap, Box, Ruler } from 'lucide-react';

type Tool = 'select' | 'wall' | 'door' | 'window' | 'pan' | 'column';

export const FloorPlanTab: React.FC = () => {
  const [activeTool, setActiveTool] = useState<Tool>('select');
  const [showGrid, setShowGrid] = useState(true);
  const [isDrawingWall, setIsDrawingWall] = useState(false);
  const [wallChainLength, setWallChainLength] = useState(0);
  const gridSize = 20;
  
  const { 
    layerVisibility, 
    toggleLayer, 
    selectedElement, 
    setSelectedElement,
    deleteWall,
    deletePoint,
    deleteDoor,
    deleteWindow,
    deleteFixture,
    resetFloorPlan
  } = useFloorPlanContext();

  const handleCancelDrawing = useCallback(() => {
    setIsDrawingWall(false);
    setWallChainLength(0);
  }, []);

  const handleDeleteSelected = useCallback(() => {
    if (!selectedElement) return;
    
    switch (selectedElement.type) {
      case 'wall':
        deleteWall(selectedElement.id);
        break;
      case 'point':
        deletePoint(selectedElement.id);
        break;
      case 'door':
        deleteDoor(selectedElement.id);
        break;
      case 'window':
        deleteWindow(selectedElement.id);
        break;
      case 'fixture':
        deleteFixture(selectedElement.id);
        break;
    }
    setSelectedElement(null);
  }, [selectedElement, deleteWall, deletePoint, deleteDoor, deleteWindow, deleteFixture, setSelectedElement]);

  const handleResetCanvas = useCallback(() => {
    resetFloorPlan();
    setSelectedElement(null);
    setIsDrawingWall(false);
    setWallChainLength(0);
  }, [resetFloorPlan, setSelectedElement]);

  return (
    <div className="flex flex-col h-full">
      <Toolbar 
        activeTool={activeTool}
        setActiveTool={setActiveTool}
        showGrid={showGrid}
        setShowGrid={setShowGrid}
        isDrawingWall={isDrawingWall}
        onCancelDrawing={handleCancelDrawing}
        hasSelection={!!selectedElement}
        onDeleteSelected={handleDeleteSelected}
        onResetCanvas={handleResetCanvas}
        wallChainLength={wallChainLength}
      />
      
      {/* Layer visibility controls */}
      <div className="flex items-center gap-4 px-3 py-2 border-b bg-muted/30 flex-wrap">
        <span className="text-xs font-medium text-muted-foreground">Show Layers:</span>
        <div className="flex items-center gap-2">
          <Switch 
            id="layer-tiles" 
            checked={layerVisibility.tiles} 
            onCheckedChange={() => toggleLayer('tiles')}
            className="scale-75"
          />
          <Label htmlFor="layer-tiles" className="text-xs flex items-center gap-1 cursor-pointer">
            <Grid3X3 className="h-3 w-3" />
            Tiles
          </Label>
        </div>
        <div className="flex items-center gap-2">
          <Switch 
            id="layer-plumbing" 
            checked={layerVisibility.plumbing} 
            onCheckedChange={() => toggleLayer('plumbing')}
            className="scale-75"
          />
          <Label htmlFor="layer-plumbing" className="text-xs flex items-center gap-1 cursor-pointer">
            <Droplets className="h-3 w-3 text-blue-500" />
            Plumbing
          </Label>
        </div>
        <div className="flex items-center gap-2">
          <Switch 
            id="layer-electrical" 
            checked={layerVisibility.electrical} 
            onCheckedChange={() => toggleLayer('electrical')}
            className="scale-75"
          />
          <Label htmlFor="layer-electrical" className="text-xs flex items-center gap-1 cursor-pointer">
            <Zap className="h-3 w-3 text-yellow-500" />
            Electrical
          </Label>
        </div>
        <div className="flex items-center gap-2">
          <Switch 
            id="layer-fixtures" 
            checked={layerVisibility.fixtures} 
            onCheckedChange={() => toggleLayer('fixtures')}
            className="scale-75"
          />
          <Label htmlFor="layer-fixtures" className="text-xs flex items-center gap-1 cursor-pointer">
            <Box className="h-3 w-3" />
            Fixtures
          </Label>
        </div>
        <div className="flex items-center gap-2">
          <Switch 
            id="layer-dimensions" 
            checked={layerVisibility.dimensions} 
            onCheckedChange={() => toggleLayer('dimensions')}
            className="scale-75"
          />
          <Label htmlFor="layer-dimensions" className="text-xs flex items-center gap-1 cursor-pointer">
            <Ruler className="h-3 w-3" />
            Dimensions
          </Label>
        </div>
      </div>
      
      <ResizablePanelGroup direction="horizontal" className="flex-1">
        <ResizablePanel defaultSize={75} minSize={50}>
          <Canvas2D 
            activeTool={activeTool}
            showGrid={showGrid}
            gridSize={gridSize}
            showTiles={layerVisibility.tiles}
            showRoutes={layerVisibility.plumbing || layerVisibility.electrical}
            isDrawingWall={isDrawingWall}
            setIsDrawingWall={setIsDrawingWall}
            wallChainLength={wallChainLength}
            setWallChainLength={setWallChainLength}
          />
        </ResizablePanel>
        
        <ResizableHandle withHandle />
        
        <ResizablePanel defaultSize={25} minSize={15} maxSize={40}>
          <div className="h-full overflow-auto p-2">
            <PropertiesPanel />
          </div>
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  );
};
