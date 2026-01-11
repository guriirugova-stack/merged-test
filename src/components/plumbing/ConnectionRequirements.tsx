import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useFloorPlanContext } from '@/contexts/FloorPlanContext';
import { useConnectionStatus, getOverallStatus, getConnectionStatusColor } from '@/hooks/useConnectionStatus';
import { CheckCircle2, AlertTriangle, XCircle, Droplets, Zap } from 'lucide-react';

interface ConnectionRequirementsProps {
  onFixtureClick?: (fixtureId: string) => void;
  highlightedFixtureId?: string | null;
}

const StatusIcon: React.FC<{ status: 'connected' | 'warning' | 'error' }> = ({ status }) => {
  switch (status) {
    case 'connected':
      return <CheckCircle2 className="h-4 w-4 text-green-500" />;
    case 'warning':
      return <AlertTriangle className="h-4 w-4 text-yellow-500" />;
    case 'error':
      return <XCircle className="h-4 w-4 text-red-500" />;
  }
};

export const ConnectionRequirements: React.FC<ConnectionRequirementsProps> = ({
  onFixtureClick,
  highlightedFixtureId,
}) => {
  const { floorPlan } = useFloorPlanContext();
  const connectionStatus = useConnectionStatus(floorPlan);

  const fixturesWithPlumbing = floorPlan.fixtures.filter(
    f => f.category === 'bathroom' || f.category === 'kitchen'
  );

  const stats = React.useMemo(() => {
    let connected = 0;
    let warnings = 0;
    let errors = 0;

    connectionStatus.forEach(status => {
      const overall = getOverallStatus(status);
      if (overall === 'connected') connected++;
      else if (overall === 'warning') warnings++;
      else errors++;
    });

    return { connected, warnings, errors, total: fixturesWithPlumbing.length };
  }, [connectionStatus, fixturesWithPlumbing.length]);

  if (fixturesWithPlumbing.length === 0) {
    return (
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">Connection Requirements</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground text-center py-4">
            Add bathroom or kitchen fixtures to see connection requirements
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm flex items-center justify-between">
          <span>Connection Requirements</span>
          <div className="flex gap-1">
            {stats.connected > 0 && (
              <Badge variant="outline" className="gap-1 border-green-500 text-green-600">
                <CheckCircle2 className="h-3 w-3" />
                {stats.connected}
              </Badge>
            )}
            {stats.warnings > 0 && (
              <Badge variant="outline" className="gap-1 border-yellow-500 text-yellow-600">
                <AlertTriangle className="h-3 w-3" />
                {stats.warnings}
              </Badge>
            )}
            {stats.errors > 0 && (
              <Badge variant="destructive" className="gap-1">
                <XCircle className="h-3 w-3" />
                {stats.errors}
              </Badge>
            )}
          </div>
        </CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        <ScrollArea className="h-[200px]">
          <div className="p-4 pt-0 space-y-2">
            {fixturesWithPlumbing.map(fixture => {
              const status = connectionStatus.get(fixture.id);
              const overall = status ? getOverallStatus(status) : 'error';
              const isHighlighted = highlightedFixtureId === fixture.id;
              
              return (
                <div
                  key={fixture.id}
                  className={`p-3 border rounded-lg cursor-pointer transition-colors ${
                    isHighlighted 
                      ? 'border-primary bg-primary/5' 
                      : 'hover:bg-accent/50'
                  }`}
                  onClick={() => onFixtureClick?.(fixture.id)}
                >
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <StatusIcon status={overall} />
                      <span className="font-medium capitalize text-sm">{fixture.type}</span>
                    </div>
                    <Badge 
                      variant="outline" 
                      className="text-xs"
                      style={{ borderColor: getConnectionStatusColor(overall) }}
                    >
                      {overall === 'connected' ? 'OK' : overall === 'warning' ? 'Long route' : 'Missing'}
                    </Badge>
                  </div>
                  
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    {/* Water Supply */}
                    <div className="flex items-center gap-1">
                      <div 
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: status ? getConnectionStatusColor(status.waterSupply) : '#ef4444' }}
                      />
                      <Droplets className="h-3 w-3 text-blue-500" />
                      <span className="text-muted-foreground">Water</span>
                    </div>
                    
                    {/* Drainage */}
                    <div className="flex items-center gap-1">
                      <div 
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: status ? getConnectionStatusColor(status.drainage) : '#ef4444' }}
                      />
                      <span className="text-amber-700 text-xs font-bold">D</span>
                      <span className="text-muted-foreground">Drain</span>
                    </div>
                    
                    {/* Electrical */}
                    <div className="flex items-center gap-1">
                      <div 
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: status ? getConnectionStatusColor(status.electrical) : '#ef4444' }}
                      />
                      <Zap className="h-3 w-3 text-yellow-500" />
                      <span className="text-muted-foreground">Power</span>
                    </div>
                  </div>

                  {/* Route lengths */}
                  {status && (
                    <div className="mt-2 pt-2 border-t flex gap-2 text-xs text-muted-foreground">
                      <span>Water: {(status.supplyLength / 100).toFixed(1)}m</span>
                      <span>•</span>
                      <span>Drain: {(status.drainLength / 100).toFixed(1)}m</span>
                      <span>•</span>
                      <span>Power: {(status.electricalLength / 100).toFixed(1)}m</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </ScrollArea>
      </CardContent>
    </Card>
  );
};
