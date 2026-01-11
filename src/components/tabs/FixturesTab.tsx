import React, { useState } from 'react';
import { useFloorPlanContext } from '@/contexts/FloorPlanContext';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { FIXTURE_LIBRARY, FixtureCategory } from '@/types/floorPlan';
import { Badge } from '@/components/ui/badge';
import { Bath, ChefHat, Sofa, Trash2, RotateCw, GripVertical } from 'lucide-react';
import { FIXTURE_CLEARANCES } from '@/utils/collisionDetection';
import { FixturesCanvas } from '@/components/fixtures/FixturesCanvas';

const CATEGORIES: { id: FixtureCategory; label: string; icon: React.ReactNode }[] = [
  { id: 'bathroom', label: 'Bathroom', icon: <Bath className="h-4 w-4" /> },
  { id: 'kitchen', label: 'Kitchen', icon: <ChefHat className="h-4 w-4" /> },
  { id: 'general', label: 'General', icon: <Sofa className="h-4 w-4" /> },
];

export const FixturesTab: React.FC = () => {
  const { addFixture, floorPlan, deleteFixture, rotateFixture } = useFloorPlanContext();
  const [activeCategory, setActiveCategory] = useState<FixtureCategory>('bathroom');
  const [selectedFixtureId, setSelectedFixtureId] = useState<string | null>(null);
  const [draggedTemplateType, setDraggedTemplateType] = useState<string | null>(null);

  const handleAddFixture = (template: typeof FIXTURE_LIBRARY[0], x?: number, y?: number) => {
    const existingCount = floorPlan.fixtures.filter(f => f.type === template.type).length;
    const baseX = x ?? 100 + (existingCount * 20);
    const baseY = y ?? 100 + (existingCount * 20);
    addFixture(template.type, baseX, baseY, template);
  };

  const handleDropFixture = (x: number, y: number) => {
    if (draggedTemplateType) {
      const template = FIXTURE_LIBRARY.find(f => f.type === draggedTemplateType);
      if (template) {
        handleAddFixture(template, x, y);
      }
      setDraggedTemplateType(null);
    }
  };

  const handleDragStart = (e: React.DragEvent, fixtureType: string) => {
    setDraggedTemplateType(fixtureType);
    e.dataTransfer.setData('text/plain', fixtureType);
  };

  const filteredFixtures = FIXTURE_LIBRARY.filter(f => f.category === activeCategory);
  const selectedFixture = floorPlan.fixtures.find(f => f.id === selectedFixtureId);
  
  const placedByCategory = {
    bathroom: floorPlan.fixtures.filter(f => f.category === 'bathroom'),
    kitchen: floorPlan.fixtures.filter(f => f.category === 'kitchen'),
    general: floorPlan.fixtures.filter(f => f.category === 'general'),
  };

  return (
    <div className="h-full flex">
      {/* Left sidebar - Fixture Library */}
      <div className="w-72 border-r p-4 flex flex-col gap-4 overflow-hidden">
        <Card className="flex-1 flex flex-col min-h-0">
          <CardHeader className="pb-3 shrink-0">
            <CardTitle className="text-sm">Fixture Library</CardTitle>
            <p className="text-xs text-muted-foreground">Drag fixtures onto the canvas</p>
          </CardHeader>
          <CardContent className="flex-1 min-h-0 flex flex-col p-2">
            <div className="flex gap-1 mb-3 shrink-0">
              {CATEGORIES.map(cat => (
                <Button
                  key={cat.id}
                  variant={activeCategory === cat.id ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setActiveCategory(cat.id)}
                  className="flex-1"
                >
                  {cat.icon}
                  <span className="ml-1 hidden lg:inline">{cat.label}</span>
                </Button>
              ))}
            </div>
            <ScrollArea className="flex-1">
              <div className="space-y-2 pr-2">
                {filteredFixtures.map((fixture, idx) => {
                  const clearance = FIXTURE_CLEARANCES[fixture.type];
                  return (
                    <div
                      key={idx}
                      draggable
                      onDragStart={(e) => handleDragStart(e, fixture.type)}
                      className="p-3 border rounded-lg hover:bg-accent/50 transition-colors cursor-grab active:cursor-grabbing"
                    >
                      <div className="flex justify-between items-start mb-2">
                        <div className="flex items-center gap-2">
                          <GripVertical className="h-4 w-4 text-muted-foreground" />
                          <div>
                            <p className="font-medium capitalize text-sm">{fixture.type.replace('-', ' ')}</p>
                            <p className="text-xs text-muted-foreground">
                              {fixture.width}×{fixture.depth}×{fixture.height} cm
                            </p>
                          </div>
                        </div>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => handleAddFixture(fixture)}
                        >
                          Add
                        </Button>
                      </div>
                      {clearance && (
                        <div className="flex gap-1 text-xs">
                          <Badge variant="outline" className="text-xs">
                            Front: {clearance.front}cm
                          </Badge>
                          {clearance.sides > 0 && (
                            <Badge variant="outline" className="text-xs">
                              Sides: {clearance.sides}cm
                            </Badge>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </ScrollArea>
          </CardContent>
        </Card>

        {/* Placed fixtures summary */}
        <Card className="shrink-0">
          <CardHeader className="py-3">
            <CardTitle className="text-sm flex items-center justify-between">
              <span>Placed ({floorPlan.fixtures.length})</span>
              <div className="flex gap-1 text-xs font-normal">
                <Badge variant="outline">{placedByCategory.bathroom.length}</Badge>
                <Badge variant="outline">{placedByCategory.kitchen.length}</Badge>
                <Badge variant="outline">{placedByCategory.general.length}</Badge>
              </div>
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      {/* Main canvas area */}
      <div className="flex-1 flex flex-col">
        <div className="flex-1 min-h-0">
          <FixturesCanvas
            onFixtureSelect={setSelectedFixtureId}
            selectedFixtureId={selectedFixtureId}
            draggedTemplateType={draggedTemplateType}
            onDropFixture={handleDropFixture}
          />
        </div>

        {/* Selected fixture properties */}
        {selectedFixture && (
          <div className="border-t p-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-medium capitalize">{selectedFixture.type}</h3>
                <p className="text-sm text-muted-foreground">
                  Position: ({selectedFixture.cx.toFixed(0)}, {selectedFixture.cy.toFixed(0)}) • Rotation: {selectedFixture.rotation}°
                </p>
              </div>
              <div className="flex gap-2">
                <Button 
                  variant="outline" 
                  size="sm"
                  onClick={() => rotateFixture(selectedFixture.id, (selectedFixture.rotation + 90) % 360)}
                >
                  <RotateCw className="h-4 w-4 mr-2" />
                  Rotate
                </Button>
                <Button 
                  variant="destructive" 
                  size="sm"
                  onClick={() => {
                    deleteFixture(selectedFixture.id);
                    setSelectedFixtureId(null);
                  }}
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  Delete
                </Button>
              </div>
            </div>
            {selectedFixture.plumbingConnections.length > 0 && (
              <div className="flex gap-2 mt-3">
                {selectedFixture.plumbingConnections.map(conn => (
                  <Badge key={conn.id} variant="outline">
                    {conn.type === 'water-supply' ? '💧' : '🚰'} {conn.type}
                  </Badge>
                ))}
                {selectedFixture.electricalConnections.map(conn => (
                  <Badge key={conn.id} variant="outline">
                    ⚡ {conn.type}
                  </Badge>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
