import React from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { FloorPlanProvider } from '@/contexts/FloorPlanContext';
import { AuthProvider } from '@/contexts/AuthContext';
import { FloorPlanTab } from '@/components/tabs/FloorPlanTab';
import { Preview3DTab } from '@/components/tabs/Preview3DTab';
import { FixturesTab } from '@/components/tabs/FixturesTab';
import { PlumbingElectricalTab } from '@/components/tabs/PlumbingElectricalTab';
import { TilesTab } from '@/components/tabs/TilesTab';
import { ProjectsTab } from '@/components/tabs/ProjectsTab';
import { ExportTab } from '@/components/tabs/ExportTab';
import { PenTool, Box, Sofa, Droplets, Grid2X2, FolderOpen, FileDown } from 'lucide-react';

const Index = () => {
  return (
    <AuthProvider>
      <FloorPlanProvider>
        <div className="h-screen flex flex-col bg-background">
          <header className="border-b px-4 py-3">
            <h1 className="text-xl font-bold">Room Designer Pro</h1>
          </header>

          <Tabs defaultValue="floor-plan" className="flex-1 flex flex-col">
            <TabsList className="w-full justify-start rounded-none border-b bg-transparent px-4 h-12">
              <TabsTrigger value="floor-plan" className="gap-2">
                <PenTool className="h-4 w-4" />Floor Plan
              </TabsTrigger>
              <TabsTrigger value="tiles" className="gap-2">
                <Grid2X2 className="h-4 w-4" />Tiles
              </TabsTrigger>
              <TabsTrigger value="fixtures" className="gap-2">
                <Sofa className="h-4 w-4" />Fixtures
              </TabsTrigger>
              <TabsTrigger value="plumbing" className="gap-2">
                <Droplets className="h-4 w-4" />Plumbing & Electrical
              </TabsTrigger>
              <TabsTrigger value="3d-preview" className="gap-2">
                <Box className="h-4 w-4" />3D View
              </TabsTrigger>
              <TabsTrigger value="projects" className="gap-2">
                <FolderOpen className="h-4 w-4" />Projects
              </TabsTrigger>
              <TabsTrigger value="export" className="gap-2">
                <FileDown className="h-4 w-4" />Export
              </TabsTrigger>
            </TabsList>

            <TabsContent value="floor-plan" className="flex-1 m-0">
              <FloorPlanTab />
            </TabsContent>
            <TabsContent value="tiles" className="flex-1 m-0">
              <TilesTab />
            </TabsContent>
            <TabsContent value="fixtures" className="flex-1 m-0">
              <FixturesTab />
            </TabsContent>
            <TabsContent value="plumbing" className="flex-1 m-0">
              <PlumbingElectricalTab />
            </TabsContent>
            <TabsContent value="3d-preview" className="flex-1 m-0">
              <Preview3DTab />
            </TabsContent>
            <TabsContent value="projects" className="flex-1 m-0">
              <ProjectsTab />
            </TabsContent>
            <TabsContent value="export" className="flex-1 m-0">
              <ExportTab />
            </TabsContent>
          </Tabs>
        </div>
      </FloorPlanProvider>
    </AuthProvider>
  );
};

export default Index;
