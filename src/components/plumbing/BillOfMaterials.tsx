import React, { useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useFloorPlanContext } from '@/contexts/FloorPlanContext';
import { calculateMEPBillOfMaterials } from '@/utils/bomCalculator';
import { Droplets, Zap, Wrench, Package } from 'lucide-react';

export const BillOfMaterials: React.FC = () => {
  const { floorPlan } = useFloorPlanContext();

  const bom = useMemo(
    () => calculateMEPBillOfMaterials(floorPlan.plumbingRoutes, floorPlan.electricalRoutes),
    [floorPlan.plumbingRoutes, floorPlan.electricalRoutes]
  );

  if (floorPlan.plumbingRoutes.length === 0 && floorPlan.electricalRoutes.length === 0) {
    return (
      <Card>
        <CardHeader className="py-3">
          <CardTitle className="text-sm flex items-center gap-2">
            <Package className="h-4 w-4" />
            Bill of Materials
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            No routes configured. Add fixtures and calculate routes to generate BOM.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="flex-1 overflow-hidden">
      <CardHeader className="py-3">
        <CardTitle className="text-sm flex items-center justify-between">
          <span className="flex items-center gap-2">
            <Package className="h-4 w-4" />
            Bill of Materials
          </span>
          <div className="flex gap-2">
            <Badge variant="outline" className="text-xs">
              {bom.summary.totalPipeLength.toFixed(1)}m pipe
            </Badge>
            <Badge variant="outline" className="text-xs">
              {bom.summary.totalWireLength.toFixed(1)}m wire
            </Badge>
          </div>
        </CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        <Tabs defaultValue="pipes" className="w-full">
          <TabsList className="w-full justify-start rounded-none border-b bg-transparent h-auto p-0">
            <TabsTrigger
              value="pipes"
              className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent gap-2"
            >
              <Droplets className="h-4 w-4" />
              Pipes
              <Badge variant="secondary" className="text-xs ml-1">
                {bom.pipes.length}
              </Badge>
            </TabsTrigger>
            <TabsTrigger
              value="wires"
              className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent gap-2"
            >
              <Zap className="h-4 w-4" />
              Wires
              <Badge variant="secondary" className="text-xs ml-1">
                {bom.wires.length}
              </Badge>
            </TabsTrigger>
            <TabsTrigger
              value="fittings"
              className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent gap-2"
            >
              <Wrench className="h-4 w-4" />
              Fittings
              <Badge variant="secondary" className="text-xs ml-1">
                {bom.fittings.length}
              </Badge>
            </TabsTrigger>
          </TabsList>

          <TabsContent value="pipes" className="m-0 max-h-60 overflow-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Type</TableHead>
                  <TableHead>Material</TableHead>
                  <TableHead className="text-right">Diameter</TableHead>
                  <TableHead className="text-right">Length</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {bom.pipes.map((pipe, idx) => (
                  <TableRow key={idx}>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <div
                          className={`w-2 h-2 rounded-full ${
                            pipe.type === 'water-supply' ? 'bg-blue-500' : 'bg-amber-700'
                          }`}
                        />
                        {pipe.type === 'water-supply' ? 'Water Supply' : 'Drainage'}
                      </div>
                    </TableCell>
                    <TableCell>{pipe.material}</TableCell>
                    <TableCell className="text-right">{pipe.diameter}mm</TableCell>
                    <TableCell className="text-right font-medium">
                      {pipe.length.toFixed(2)}m
                    </TableCell>
                  </TableRow>
                ))}
                <TableRow className="bg-muted/50">
                  <TableCell colSpan={3} className="font-medium">
                    Total Pipe
                  </TableCell>
                  <TableCell className="text-right font-bold">
                    {bom.summary.totalPipeLength.toFixed(2)}m
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </TabsContent>

          <TabsContent value="wires" className="m-0 max-h-60 overflow-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Gauge</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead className="text-right">Length</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {bom.wires.map((wire, idx) => (
                  <TableRow key={idx}>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <div className="w-2 h-2 rounded-full bg-yellow-500" />
                        {wire.gauge} AWG
                      </div>
                    </TableCell>
                    <TableCell>{wire.type}</TableCell>
                    <TableCell className="text-right font-medium">
                      {wire.length.toFixed(2)}m
                    </TableCell>
                  </TableRow>
                ))}
                <TableRow className="bg-muted/50">
                  <TableCell colSpan={2} className="font-medium">
                    Total Wire
                  </TableCell>
                  <TableCell className="text-right font-bold">
                    {bom.summary.totalWireLength.toFixed(2)}m
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </TabsContent>

          <TabsContent value="fittings" className="m-0 max-h-60 overflow-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Fitting</TableHead>
                  <TableHead>Material</TableHead>
                  <TableHead className="text-right">Size</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {bom.fittings.map((fitting, idx) => (
                  <TableRow key={idx}>
                    <TableCell>{fitting.type}</TableCell>
                    <TableCell>{fitting.material}</TableCell>
                    <TableCell className="text-right">
                      {fitting.diameter ? `${fitting.diameter}mm` : '-'}
                    </TableCell>
                    <TableCell className="text-right font-medium">{fitting.count}</TableCell>
                  </TableRow>
                ))}
                <TableRow className="bg-muted/50">
                  <TableCell colSpan={3} className="font-medium">
                    Total Fittings
                  </TableCell>
                  <TableCell className="text-right font-bold">
                    {bom.fittings.reduce((sum, f) => sum + f.count, 0)}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
};
