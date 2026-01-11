import React from 'react';
import { Button } from '@/components/ui/button';
import { Toggle } from '@/components/ui/toggle';
import { Separator } from '@/components/ui/separator';
import { 
  MousePointer2, 
  Square, 
  DoorOpen, 
  Grid3X3, 
  Undo2, 
  Redo2,
  Hand,
  X,
  Trash2,
  RotateCcw,
  Circle,
  Columns
} from 'lucide-react';
import { useFloorPlanContext } from '@/contexts/FloorPlanContext';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';

type Tool = 'select' | 'wall' | 'door' | 'window' | 'pan' | 'column';

interface ToolbarProps {
  activeTool: Tool;
  setActiveTool: (tool: Tool) => void;
  showGrid: boolean;
  setShowGrid: (show: boolean) => void;
  isDrawingWall?: boolean;
  onCancelDrawing?: () => void;
  hasSelection?: boolean;
  onDeleteSelected?: () => void;
  onResetCanvas?: () => void;
  wallChainLength?: number;
  currentAngle?: number | null;
  currentLength?: number | null;
}

export const Toolbar: React.FC<ToolbarProps> = ({
  activeTool,
  setActiveTool,
  showGrid,
  setShowGrid,
  isDrawingWall = false,
  onCancelDrawing,
  hasSelection = false,
  onDeleteSelected,
  onResetCanvas,
  wallChainLength = 0,
  currentAngle = null,
  currentLength = null
}) => {
  const { undo, redo, canUndo, canRedo } = useFloorPlanContext();

  return (
    <div className="flex items-center gap-1 p-2 bg-card border-b flex-wrap">
      <Button
        variant={activeTool === 'select' ? 'default' : 'ghost'}
        size="icon"
        onClick={() => setActiveTool('select')}
        title="Select (V)"
      >
        <MousePointer2 className="h-4 w-4" />
      </Button>
      
      <Button
        variant={activeTool === 'pan' ? 'default' : 'ghost'}
        size="icon"
        onClick={() => setActiveTool('pan')}
        title="Pan (Space)"
      >
        <Hand className="h-4 w-4" />
      </Button>

      <Separator orientation="vertical" className="h-6 mx-1" />

      <Button
        variant={activeTool === 'wall' ? 'default' : 'ghost'}
        size="icon"
        onClick={() => setActiveTool('wall')}
        title="Draw Wall (W)"
      >
        <Square className="h-4 w-4" />
      </Button>

      <Button
        variant={activeTool === 'column' ? 'default' : 'ghost'}
        size="icon"
        onClick={() => setActiveTool('column')}
        title="Add Column (C)"
      >
        <Columns className="h-4 w-4" />
      </Button>

      <Separator orientation="vertical" className="h-6 mx-1" />

      <Button
        variant={activeTool === 'door' ? 'default' : 'ghost'}
        size="icon"
        onClick={() => setActiveTool('door')}
        title="Add Door (D)"
      >
        <DoorOpen className="h-4 w-4" />
      </Button>

      <Button
        variant={activeTool === 'window' ? 'default' : 'ghost'}
        size="icon"
        onClick={() => setActiveTool('window')}
        title="Add Window (N)"
      >
        <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="3" y="3" width="18" height="18" rx="1" />
          <line x1="12" y1="3" x2="12" y2="21" />
          <line x1="3" y1="12" x2="21" y2="12" />
        </svg>
      </Button>

      <Separator orientation="vertical" className="h-6 mx-1" />

      {/* Cancel Drawing Button - only shows when drawing */}
      {isDrawingWall && (
        <Button
          variant="destructive"
          size="sm"
          onClick={onCancelDrawing}
          title="Cancel Drawing (Esc)"
          className="gap-1"
        >
          <X className="h-4 w-4" />
          Cancel
        </Button>
      )}

      {/* Delete Selected Button */}
      <Button
        variant="ghost"
        size="icon"
        onClick={onDeleteSelected}
        disabled={!hasSelection}
        title="Delete Selected (Del)"
      >
        <Trash2 className="h-4 w-4" />
      </Button>

      <Separator orientation="vertical" className="h-6 mx-1" />

      <Toggle
        pressed={showGrid}
        onPressedChange={setShowGrid}
        size="sm"
        title="Toggle Grid (G)"
      >
        <Grid3X3 className="h-4 w-4" />
      </Toggle>

      <Separator orientation="vertical" className="h-6 mx-1" />

      <Button
        variant="ghost"
        size="icon"
        onClick={undo}
        disabled={!canUndo}
        title="Undo (Ctrl+Z)"
      >
        <Undo2 className="h-4 w-4" />
      </Button>

      <Button
        variant="ghost"
        size="icon"
        onClick={redo}
        disabled={!canRedo}
        title="Redo (Ctrl+Y)"
      >
        <Redo2 className="h-4 w-4" />
      </Button>

      <Separator orientation="vertical" className="h-6 mx-1" />

      {/* Reset Canvas Button with Confirmation */}
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            title="Reset Canvas"
            className="gap-1 text-destructive hover:text-destructive"
          >
            <RotateCcw className="h-4 w-4" />
            Reset
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reset Canvas?</AlertDialogTitle>
            <AlertDialogDescription>
              This will delete all walls, doors, windows, columns, and fixtures. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={onResetCanvas} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Reset Canvas
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Drawing Mode Indicator */}
      {isDrawingWall && (
        <div className="ml-2 px-3 py-1.5 bg-primary/10 text-primary text-xs rounded-md flex items-center gap-2">
          <span className="w-2 h-2 bg-primary rounded-full animate-pulse" />
          <span className="font-medium">
            Drawing wall{wallChainLength > 0 ? ` (${wallChainLength} segment${wallChainLength > 1 ? 's' : ''})` : ''}
          </span>
          {currentLength !== null && (
            <span className="text-muted-foreground font-mono">
              {currentLength.toFixed(0)}cm
              {currentAngle !== null && ` @ ${currentAngle.toFixed(1)}°`}
            </span>
          )}
          <span className="text-muted-foreground">
            • Enter=Finish • Esc=Cancel • Backspace=Undo • Shift=Snap angle
          </span>
        </div>
      )}

      {/* Column Tool Indicator */}
      {activeTool === 'column' && (
        <div className="ml-2 px-3 py-1.5 bg-primary/10 text-primary text-xs rounded-md flex items-center gap-2">
          <Columns className="h-3 w-3" />
          <span className="font-medium">Column Tool</span>
          <span className="text-muted-foreground">
            • Click to place • Snaps to grid
          </span>
        </div>
      )}
    </div>
  );
};
