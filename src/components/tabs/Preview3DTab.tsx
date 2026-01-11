import React, { Suspense, useMemo, useEffect, useState, useCallback } from 'react';
import { Canvas, useThree, useFrame } from '@react-three/fiber';
import { OrbitControls, PerspectiveCamera } from '@react-three/drei';
import { useFloorPlanContext } from '@/contexts/FloorPlanContext';
import * as THREE from 'three';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { TILE_LIBRARY, isWallSloped } from '@/types/floorPlan';
import { createTilePatternCanvas } from '@/utils/tileRenderer';
import { Droplets, Zap, Grid3X3, Box, Sparkles, AlertTriangle } from 'lucide-react';
import { GIQualitySelector } from '@/gi/components/GIQualitySelector';
import { GIQualityTier, QUALITY_PRESETS } from '@/gi/GIConfig';
import { RenderPipelineController, BasicLighting } from '@/components/3d/RenderPipelineController';

interface SceneProps {
  showPlumbing: boolean;
  showElectrical: boolean;
  showTiles: boolean;
  showFixtures: boolean;
  giEnabled: boolean;
  giQuality: GIQualityTier;
  debugMode: number;
  onPipelineError?: (error: Error) => void;
}

// Debug mode options
const DEBUG_MODES = [
  { value: 0, label: 'Final' },
  { value: 1, label: 'Albedo' },
  { value: 2, label: 'Normals' },
  { value: 3, label: 'Depth' },
  { value: 4, label: 'SSAO' },
  { value: 5, label: 'NdotL' },
  { value: 6, label: 'NdotV' },
  { value: 12, label: 'WorldPos' },
  { value: 15, label: 'Shadows' },
  { value: 16, label: 'Cascades' },
  { value: 17, label: 'Shadow Map' },
  { value: 18, label: 'Shadow Depth' },
  { value: 19, label: 'Shadow Diagnosis' },
];

// Component to render a wall with optional tile texture
const Wall = ({
  wall,
  start,
  end,
  scale,
  tileSection,
}: {
  wall: any;
  start: { x: number; y: number };
  end: { x: number; y: number };
  scale: number;
  tileSection: any | null;
}) => {
  const [texture, setTexture] = useState<THREE.CanvasTexture | null>(null);

  const length = Math.sqrt((end.x - start.x) ** 2 + (end.y - start.y) ** 2) * scale;
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  const midX = (start.x + end.x) / 2 * scale;
  const midZ = (start.y + end.y) / 2 * scale;
  const wallLength = Math.sqrt((end.x - start.x) ** 2 + (end.y - start.y) ** 2);
  
  // Get start and end heights for sloped walls
  const startHeight = (wall.startHeight ?? wall.height) * scale;
  const endHeight = (wall.endHeight ?? wall.height) * scale;
  const isSloped = isWallSloped(wall);
  const wallThickness = wall.thickness * scale;

  // Create tile texture if section exists
  useEffect(() => {
    if (tileSection) {
      const tile = TILE_LIBRARY.find(t => t.id === tileSection.tileId);
      if (tile) {
        const canvas = createTilePatternCanvas(tile, wallLength, wall.height, 3, 0.5);
        const tex = new THREE.CanvasTexture(canvas);
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.needsUpdate = true;
        setTexture(tex);
        
        return () => {
          tex.dispose();
        };
      }
    } else {
      setTexture(null);
    }
  }, [tileSection, wallLength, wall.height]);

  // Get wall color based on material
  const getWallColor = () => {
    if (texture) return '#ffffff';
    switch (wall.material) {
      case 'concrete': return '#9ca3af';
      case 'brick': return '#b45309';
      case 'wood': return '#92400e';
      case 'drywall':
      default: return '#e5e7eb';
    }
  };

  // Create geometry - trapezoidal for sloped walls, box for regular
  const geometry = useMemo(() => {
    if (!isSloped) {
      return new THREE.BoxGeometry(length, startHeight, wallThickness);
    }
    
    const halfLen = length / 2;
    const halfThick = wallThickness / 2;
    
    const shape = new THREE.Shape();
    shape.moveTo(-halfLen, 0);
    shape.lineTo(halfLen, 0);
    shape.lineTo(halfLen, endHeight);
    shape.lineTo(-halfLen, startHeight);
    shape.closePath();
    
    const extrudeSettings = {
      depth: wallThickness,
      bevelEnabled: false,
    };
    
    const geo = new THREE.ExtrudeGeometry(shape, extrudeSettings);
    geo.translate(0, 0, -halfThick);
    
    return geo;
  }, [length, startHeight, endHeight, wallThickness, isSloped]);

  const yPosition = isSloped ? 0 : startHeight / 2;

  return (
    <mesh
      position={[midX, yPosition, midZ]}
      rotation={[0, -angle, 0]}
      castShadow
      receiveShadow
      geometry={geometry}
    >
      {texture ? (
        <meshStandardMaterial 
          map={texture} 
          roughness={0.7}
        />
      ) : (
        <meshStandardMaterial 
          color={getWallColor()} 
          roughness={0.9} 
        />
      )}
    </mesh>
  );
};

// Lighting is now handled by RenderPipelineController or BasicLighting component

const Scene = ({ showPlumbing, showElectrical, showTiles, showFixtures, giEnabled, giQuality, debugMode, onPipelineError }: SceneProps) => {
  const { floorPlan } = useFloorPlanContext();
  const scale = 0.01;

  const bounds = useMemo(() => {
    if (floorPlan.points.length === 0) return { minX: 0, maxX: 8, minY: 0, maxY: 6 };
    const xs = floorPlan.points.map(p => p.x);
    const ys = floorPlan.points.map(p => p.y);
    return {
      minX: Math.min(...xs) * scale - 1,
      maxX: Math.max(...xs) * scale + 1,
      minY: Math.min(...ys) * scale - 1,
      maxY: Math.max(...ys) * scale + 1
    };
  }, [floorPlan.points, scale]);

  const floorWidth = bounds.maxX - bounds.minX;
  const floorDepth = bounds.maxY - bounds.minY;
  const floorCenterX = (bounds.minX + bounds.maxX) / 2;
  const floorCenterZ = (bounds.minY + bounds.maxY) / 2;

  return (
    <>
      {/* ALWAYS include lights - the pipeline needs them for direct lighting */}
      <ambientLight intensity={giEnabled ? 0.2 : 0.35} color="#e8eef5" />
      <directionalLight 
        position={[10, 15, 10]} 
        intensity={giEnabled ? 0.75 : 0.9} 
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-far={50}
        shadow-camera-left={-10}
        shadow-camera-right={10}
        shadow-camera-top={10}
        shadow-camera-bottom={-10}
        shadow-bias={-0.0001}
      />
      <directionalLight 
        position={[-5, 8, -5]} 
        intensity={giEnabled ? 0.15 : 0.2} 
        color="#b8c5d6"
      />
      <hemisphereLight 
        intensity={giEnabled ? 0.15 : 0.25} 
        color="#87CEEB" 
        groundColor="#8B7355"
      />
      
      {/* Advanced rendering pipeline controller (when enabled) */}
      {giEnabled && (
        <RenderPipelineController 
          enabled={giEnabled} 
          quality={giQuality}
          debugMode={debugMode}
          onError={onPipelineError}
        />
      )}
      
      {/* Floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[floorCenterX, 0, floorCenterZ]} receiveShadow>
        <planeGeometry args={[floorWidth, floorDepth]} />
        <meshStandardMaterial color="#f3f4f6" roughness={0.8} />
      </mesh>

      {/* Walls with tile textures */}
      {floorPlan.walls.map(wall => {
        const start = floorPlan.points.find(p => p.id === wall.startPointId);
        const end = floorPlan.points.find(p => p.id === wall.endPointId);
        if (!start || !end) return null;

        const tileSection = showTiles 
          ? floorPlan.tileSections.find(s => s.wallId === wall.id) 
          : null;

        const angle = Math.atan2(end.y - start.y, end.x - start.x);
        const wallDoors = floorPlan.doors.filter(d => d.wallId === wall.id);
        const wallWindows = floorPlan.windows.filter(w => w.wallId === wall.id);

        return (
          <group key={wall.id}>
            <Wall
              wall={wall}
              start={start}
              end={end}
              scale={scale}
              tileSection={tileSection}
            />

            {/* Door openings */}
            {wallDoors.map(door => {
              const doorX = start.x + (end.x - start.x) * door.position;
              const doorY = start.y + (end.y - start.y) * door.position;
              const doorHeight = door.height * scale;
              
              return (
                <group key={door.id}>
                  <mesh
                    position={[doorX * scale, doorHeight / 2, doorY * scale]}
                    rotation={[0, -angle, 0]}
                  >
                    <boxGeometry args={[door.width * scale, doorHeight, wall.thickness * scale * 1.1]} />
                    <meshStandardMaterial color="#8b5a2b" roughness={0.7} />
                  </mesh>
                </group>
              );
            })}

            {/* Windows */}
            {wallWindows.map(window => {
              const winX = start.x + (end.x - start.x) * window.position;
              const winY = start.y + (end.y - start.y) * window.position;
              const windowBottom = window.sillHeight * scale;
              const windowHeight = window.height * scale;
              
              return (
                <group key={window.id}>
                  <mesh
                    position={[winX * scale, windowBottom + windowHeight / 2, winY * scale]}
                    rotation={[0, -angle, 0]}
                  >
                    <boxGeometry args={[window.width * scale, windowHeight, wall.thickness * scale * 0.3]} />
                    <meshStandardMaterial 
                      color="#87ceeb" 
                      transparent 
                      opacity={0.4} 
                      roughness={0.1}
                    />
                  </mesh>
                  <mesh
                    position={[winX * scale, windowBottom + windowHeight / 2, winY * scale]}
                    rotation={[0, -angle, 0]}
                  >
                    <boxGeometry args={[window.width * scale + 0.04, windowHeight + 0.04, wall.thickness * scale * 0.5]} />
                    <meshStandardMaterial color="#4b5563" roughness={0.8} />
                  </mesh>
                </group>
              );
            })}
          </group>
        );
      })}

      {/* Fixtures */}
      {showFixtures && floorPlan.fixtures.map(fixture => {
        const getFixtureColor = () => {
          switch (fixture.category) {
            case 'bathroom': return '#dbeafe';
            case 'kitchen': return '#fef3c7';
            default: return '#dcfce7';
          }
        };

        return (
          <mesh
            key={fixture.id}
            position={[
              fixture.cx * scale,
              (fixture.height / 2) * scale,
              fixture.cy * scale
            ]}
            rotation={[0, -fixture.rotation * Math.PI / 180, 0]}
            castShadow
          >
            <boxGeometry args={[fixture.width * scale, fixture.height * scale, fixture.depth * scale]} />
            <meshStandardMaterial color={getFixtureColor()} roughness={0.5} />
          </mesh>
        );
      })}

      {/* Plumbing Routes */}
      {showPlumbing && floorPlan.plumbingRoutes.map(route => {
        if (route.points.length < 2) return null;
        const points = route.points.map(p => new THREE.Vector3(p.x * scale, 0.05, p.y * scale));
        const curve = new THREE.CatmullRomCurve3(points);
        const tubeGeometry = new THREE.TubeGeometry(curve, 20, 0.02, 8, false);
        
        return (
          <mesh key={route.id} geometry={tubeGeometry}>
            <meshStandardMaterial 
              color={route.type === 'water-supply' ? '#3b82f6' : '#92400e'} 
              roughness={0.3}
            />
          </mesh>
        );
      })}

      {/* Electrical Routes */}
      {showElectrical && floorPlan.electricalRoutes.map(route => {
        if (route.points.length < 2) return null;
        
        const routeHeight = (floorPlan.walls[0]?.height || 280) * 0.8 * scale;
        
        const points = route.points.map(p => new THREE.Vector3(p.x * scale, routeHeight, p.y * scale));
        const curve = new THREE.CatmullRomCurve3(points);
        const tubeGeometry = new THREE.TubeGeometry(curve, 20, 0.01, 8, false);
        
        return (
          <mesh key={route.id} geometry={tubeGeometry}>
            <meshStandardMaterial color="#eab308" roughness={0.4} />
          </mesh>
        );
      })}

      {/* Main connection points visualization */}
      <mesh position={[floorPlan.mainConnections.waterSupply.x * scale, 0.1, floorPlan.mainConnections.waterSupply.y * scale]}>
        <sphereGeometry args={[0.08, 16, 16]} />
        <meshStandardMaterial color="#3b82f6" />
      </mesh>
      <mesh position={[floorPlan.mainConnections.drainage.x * scale, 0.1, floorPlan.mainConnections.drainage.y * scale]}>
        <sphereGeometry args={[0.08, 16, 16]} />
        <meshStandardMaterial color="#92400e" />
      </mesh>
      <mesh position={[floorPlan.mainConnections.electrical.x * scale, 0.1, floorPlan.mainConnections.electrical.y * scale]}>
        <sphereGeometry args={[0.08, 16, 16]} />
        <meshStandardMaterial color="#eab308" />
      </mesh>
    </>
  );
};

export const Preview3DTab: React.FC = () => {
  const [showPlumbing, setShowPlumbing] = useState(true);
  const [showElectrical, setShowElectrical] = useState(true);
  const [showTiles, setShowTiles] = useState(true);
  const [showFixtures, setShowFixtures] = useState(true);
  const [giEnabled, setGiEnabled] = useState(true);
  const [giQuality, setGiQuality] = useState<GIQualityTier>('medium');
  const [debugMode, setDebugMode] = useState(0);
  const [pipelineError, setPipelineError] = useState<Error | null>(null);

  // Handle pipeline errors gracefully - fall back to basic lighting
  const handlePipelineError = useCallback((error: Error) => {
    console.warn('[Preview3DTab] Pipeline error, falling back to basic lighting:', error);
    setPipelineError(error);
    setGiEnabled(false);
  }, []);

  // Keyboard shortcuts for debug modes (1-9, 0 = final)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!giEnabled) return;
      const key = e.key;
      if (key >= '0' && key <= '9') {
        const mode = parseInt(key);
        const modeMap: Record<number, number> = { 0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 12 };
        setDebugMode(modeMap[mode] ?? 0);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [giEnabled]);

  return (
    <div className="h-full w-full flex flex-col">
      <div className="p-2 border-b flex gap-4 flex-wrap bg-background">
        <div className="flex items-center gap-2">
          <Switch id="gi-enabled" checked={giEnabled} onCheckedChange={setGiEnabled} />
          <Label htmlFor="gi-enabled" className="flex items-center gap-1.5 text-sm">
            <Sparkles className="h-3.5 w-3.5 text-amber-500" />
            Enhanced Lighting
          </Label>
        </div>
        {giEnabled && (
          <>
            <GIQualitySelector value={giQuality} onChange={setGiQuality} />
            <select 
              value={debugMode} 
              onChange={(e) => setDebugMode(parseInt(e.target.value))}
              className="text-xs px-2 py-1 rounded border bg-background"
            >
              {DEBUG_MODES.map(m => (
                <option key={m.value} value={m.value}>{m.label}</option>
              ))}
            </select>
          </>
        )}
        {pipelineError && (
          <div className="flex items-center gap-1.5 text-xs text-amber-600">
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>Using fallback lighting</span>
          </div>
        )}
        <div className="flex items-center gap-2">
          <Switch id="show-tiles" checked={showTiles} onCheckedChange={setShowTiles} />
          <Label htmlFor="show-tiles" className="flex items-center gap-1.5 text-sm">
            <Grid3X3 className="h-3.5 w-3.5" />
            Tiles
          </Label>
        </div>
        <div className="flex items-center gap-2">
          <Switch id="show-fixtures" checked={showFixtures} onCheckedChange={setShowFixtures} />
          <Label htmlFor="show-fixtures" className="flex items-center gap-1.5 text-sm">
            <Box className="h-3.5 w-3.5" />
            Fixtures
          </Label>
        </div>
        <div className="flex items-center gap-2">
          <Switch id="show-plumbing" checked={showPlumbing} onCheckedChange={setShowPlumbing} />
          <Label htmlFor="show-plumbing" className="flex items-center gap-1.5 text-sm">
            <Droplets className="h-3.5 w-3.5 text-blue-500" />
            Plumbing
          </Label>
        </div>
        <div className="flex items-center gap-2">
          <Switch id="show-electrical" checked={showElectrical} onCheckedChange={setShowElectrical} />
          <Label htmlFor="show-electrical" className="flex items-center gap-1.5 text-sm">
            <Zap className="h-3.5 w-3.5 text-yellow-500" />
            Electrical
          </Label>
        </div>
      </div>
      <div className="flex-1 bg-muted">
        <Canvas 
          shadows 
          gl={{ 
            antialias: !giEnabled, // TAA handles AA when pipeline is active
            alpha: false,
            powerPreference: 'high-performance',
            stencil: false,
            depth: true,
            preserveDrawingBuffer: false,
          }}
          onCreated={({ gl }) => {
            // Let the pipeline handle tone mapping when enabled
            gl.toneMapping = giEnabled ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
            gl.toneMappingExposure = 1.0;
            gl.outputColorSpace = THREE.SRGBColorSpace;
          }}
        >
          <PerspectiveCamera makeDefault position={[8, 6, 8]} />
          <OrbitControls 
            enableDamping 
            dampingFactor={0.05} 
            minDistance={2}
            maxDistance={20}
            maxPolarAngle={Math.PI / 2.1}
          />
          <Suspense fallback={null}>
            <Scene 
              showPlumbing={showPlumbing} 
              showElectrical={showElectrical}
              showTiles={showTiles}
              showFixtures={showFixtures}
              giEnabled={giEnabled}
              giQuality={giQuality}
              debugMode={debugMode}
              onPipelineError={handlePipelineError}
            />
          </Suspense>
        </Canvas>
      </div>
    </div>
  );
};
