import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useFloorPlanContext } from '@/contexts/FloorPlanContext';
import { Settings, Droplets, Zap, ArrowRight } from 'lucide-react';

interface InfrastructureSetupProps {
  onComplete: () => void;
}

export const InfrastructureSetup: React.FC<InfrastructureSetupProps> = ({ onComplete }) => {
  const { floorPlan, updateMainConnections } = useFloorPlanContext();

  const hasWalls = floorPlan.walls.length > 0;

  return (
    <div className="h-full flex items-center justify-center p-8">
      <Card className="max-w-2xl w-full">
        <CardHeader className="text-center pb-2">
          <div className="mx-auto w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center mb-4">
            <Settings className="h-8 w-8 text-primary" />
          </div>
          <CardTitle className="text-2xl">Set Up Your Infrastructure</CardTitle>
          <p className="text-muted-foreground mt-2">
            Before we can plan new routes, tell us where your existing plumbing and electrical connections are located.
          </p>
        </CardHeader>
        <CardContent className="space-y-6">
          {!hasWalls ? (
            <div className="text-center py-8 border-2 border-dashed rounded-lg">
              <p className="text-muted-foreground">
                Please draw your floor plan walls first, then return here to set up infrastructure.
              </p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-4">
                <div className="p-4 border rounded-lg space-y-3">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-full bg-blue-500 flex items-center justify-center">
                      <Droplets className="h-4 w-4 text-white" />
                    </div>
                    <div>
                      <p className="font-medium text-sm">Water Supply</p>
                      <p className="text-xs text-muted-foreground">Main inlet / manifold</p>
                    </div>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Current: ({floorPlan.mainConnections.waterSupply.x}, {floorPlan.mainConnections.waterSupply.y})
                  </div>
                </div>

                <div className="p-4 border rounded-lg space-y-3">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-full bg-amber-700 flex items-center justify-center">
                      <span className="text-white text-xs font-bold">D</span>
                    </div>
                    <div>
                      <p className="font-medium text-sm">Drainage</p>
                      <p className="text-xs text-muted-foreground">Main drain / stack</p>
                    </div>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Current: ({floorPlan.mainConnections.drainage.x}, {floorPlan.mainConnections.drainage.y})
                  </div>
                </div>

                <div className="p-4 border rounded-lg space-y-3">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-full bg-yellow-500 flex items-center justify-center">
                      <Zap className="h-4 w-4 text-white" />
                    </div>
                    <div>
                      <p className="font-medium text-sm">Electrical</p>
                      <p className="text-xs text-muted-foreground">Panel / feed point</p>
                    </div>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Current: ({floorPlan.mainConnections.electrical.x}, {floorPlan.mainConnections.electrical.y})
                  </div>
                </div>
              </div>

              <div className="bg-muted/50 rounded-lg p-4 space-y-2">
                <p className="font-medium text-sm">How to set connection points:</p>
                <ul className="text-sm text-muted-foreground space-y-1">
                  <li>• Click "Continue" to enter the editor</li>
                  <li>• Drag the colored connection markers on the canvas to position them</li>
                  <li>• Place them where your actual infrastructure is located</li>
                  <li>• Routes will be calculated from these points to your fixtures</li>
                </ul>
              </div>

              <div className="flex gap-3">
                <Button variant="outline" className="flex-1" onClick={onComplete}>
                  Use Defaults
                </Button>
                <Button className="flex-1 gap-2" onClick={onComplete}>
                  Continue to Editor
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
