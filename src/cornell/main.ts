import { GUI } from 'dat.gui';
import Scene from './scene';
import Common from './common';
import Radiosity from './radiosity';
import Rasterizer from './rasterizer';
import Tonemapper from './tonemapper';
import Raytracer from './raytracer';
import Bloom from './bloom';
import PostProcess from './postprocess';
import {
  quitIfAdapterNotAvailable,
  quitIfWebGPUNotAvailable,
  quitIfLimitLessThan,
} from './util';

(async () => {
  const canvas = document.querySelector('#cornell-canvas') as HTMLCanvasElement;
  if (!canvas) {
    console.error('Canvas element not found');
    return;
  }

  const adapter = await navigator.gpu?.requestAdapter({
    featureLevel: 'compatibility',
  });
  quitIfAdapterNotAvailable(adapter);

  const features: GPUFeatureName[] = [];
  let presentationFormat = navigator.gpu.getPreferredCanvasFormat();
  if (presentationFormat == 'bgra8unorm') {
    if (adapter.features.has('bgra8unorm-storage')) {
      features.push('bgra8unorm-storage');
    } else {
      presentationFormat = 'rgba8unorm';
    }
  }
  const limits: Record<string, GPUSize32> = {};
  quitIfLimitLessThan(adapter, 'maxComputeWorkgroupSizeX', 256, limits);
  quitIfLimitLessThan(adapter, 'maxComputeInvocationsPerWorkgroup', 256, limits);
  const device = await adapter?.requestDevice({
    requiredFeatures: features,
    requiredLimits: limits,
  });
  quitIfWebGPUNotAvailable(adapter, device);

  // Mobile detection
  const isMobile = window.innerWidth < 768;
  const isTablet = window.innerWidth >= 768 && window.innerWidth < 1024;
  
  // Scale down pixel ratio on mobile for performance
  const getPixelRatio = () => {
    if (isMobile) return Math.min(window.devicePixelRatio, 1.5);
    if (isTablet) return Math.min(window.devicePixelRatio, 2);
    return window.devicePixelRatio;
  };

  const params = {
    // Renderer - raytracer as default
    renderer: 'raytracer' as 'rasterizer' | 'raytracer',
    rotateCamera: false,
    
    // Bloom settings from screenshot
    bloomEnabled: true,
    bloomThreshold: 0.7,
    bloomIntensity: 0.05,
    bloomRadius: 7.5,
    bloomPasses: 5,
    
    // Anti-aliasing: 0=off, 1=FXAA, 2=SMAA-lite
    aaMode: 2,
    
    // Color correction
    brightness: 1.0,
    contrast: 1.0,
    saturation: 1.1,
    gamma: 1.0,
    
    // Color temperature
    temperature: 0.0,
    tint: 0.0,
    
    // Vignette
    vignetteIntensity: 0.4,
    vignetteRadius: 0.35,
    
    // Chromatic aberration
    chromaticAberration: 0.3,
    
    // Film grain
    grainIntensity: 0,
    grainSize: 0.5,
    
    // Sharpness
    sharpness: 0.3,
    
    // Lens distortion
    lensDistortion: 0.0,
  };

  // Create mobile-optimized GUI
  const guiWidth = isMobile ? 200 : 280;
  const gui = new GUI({ width: guiWidth });
  
  // Renderer folder
  const rendererFolder = gui.addFolder('Renderer');
  rendererFolder.add(params, 'renderer', ['rasterizer', 'raytracer']);
  rendererFolder.add(params, 'rotateCamera');
  if (!isMobile) rendererFolder.open();
  
  // Bloom folder
  const bloomFolder = gui.addFolder('Bloom');
  bloomFolder.add(params, 'bloomEnabled').name('Enabled');
  bloomFolder.add(params, 'bloomThreshold', 0.1, 1.5, 0.05).name('Threshold');
  bloomFolder.add(params, 'bloomIntensity', 0, 2, 0.05).name('Intensity');
  bloomFolder.add(params, 'bloomRadius', 1, 8, 0.5).name('Radius');
  bloomFolder.add(params, 'bloomPasses', 1, 8, 1).name('Blur Passes');
  if (!isMobile) bloomFolder.open();
  
  // Anti-aliasing folder
  const aaFolder = gui.addFolder('Anti-Aliasing');
  aaFolder.add(params, 'aaMode', { 'Off': 0, 'FXAA': 1, 'SMAA-lite': 2 }).name('Mode');
  aaFolder.add(params, 'sharpness', 0, 1, 0.05).name('Sharpness');
  if (!isMobile) aaFolder.open();
  
  // Color folder
  const colorFolder = gui.addFolder('Color Correction');
  colorFolder.add(params, 'brightness', 0.5, 2, 0.05).name('Brightness');
  colorFolder.add(params, 'contrast', 0.5, 2, 0.05).name('Contrast');
  colorFolder.add(params, 'saturation', 0, 2, 0.05).name('Saturation');
  colorFolder.add(params, 'gamma', 0.5, 2.5, 0.05).name('Gamma');
  colorFolder.add(params, 'temperature', -1, 1, 0.05).name('Temperature');
  colorFolder.add(params, 'tint', -1, 1, 0.05).name('Tint');
  
  // Effects folder
  const effectsFolder = gui.addFolder('Effects');
  effectsFolder.add(params, 'vignetteIntensity', 0, 1, 0.05).name('Vignette');
  effectsFolder.add(params, 'vignetteRadius', 0.2, 1, 0.05).name('Vignette Size');
  effectsFolder.add(params, 'chromaticAberration', 0, 5, 0.1).name('Chromatic');
  effectsFolder.add(params, 'lensDistortion', -0.5, 0.5, 0.02).name('Lens Distort');
  effectsFolder.add(params, 'grainIntensity', 0, 0.15, 0.005).name('Film Grain');
  effectsFolder.add(params, 'grainSize', 0.5, 4, 0.1).name('Grain Size');
  if (!isMobile) effectsFolder.open();

  // Canvas sizing function
  const updateCanvasSize = () => {
    const pixelRatio = getPixelRatio();
    canvas.width = canvas.clientWidth * pixelRatio;
    canvas.height = canvas.clientHeight * pixelRatio;
    return { width: canvas.width, height: canvas.height };
  };

  let { width: canvasWidth, height: canvasHeight } = updateCanvasSize();

  const context = canvas.getContext('webgpu');
  context!.configure({
    device,
    format: presentationFormat,
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.STORAGE_BINDING,
  });

  // Create textures function for resize handling
  const createTextures = (width: number, height: number) => {
    const framebuffer = device.createTexture({
      label: 'framebuffer',
      size: [width, height],
      format: 'rgba16float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    });

    const postBloomBuffer = device.createTexture({
      label: 'postBloomBuffer',
      size: [width, height],
      format: 'rgba16float',
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    });

    const postTonemapBuffer = device.createTexture({
      label: 'postTonemapBuffer',
      size: [width, height],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    });

    return { framebuffer, postBloomBuffer, postTonemapBuffer };
  };

  let textures = createTextures(canvasWidth, canvasHeight);

  // Scene and renderers
  const scene = new Scene(device);
  const common = new Common(device, scene.quadBuffer);
  const radiosity = new Radiosity(device, common, scene);
  
  let rasterizer = new Rasterizer(device, common, scene, radiosity, textures.framebuffer);
  let raytracer = new Raytracer(device, common, radiosity, textures.framebuffer);
  let bloom = new Bloom(device, textures.framebuffer, textures.postBloomBuffer);
  let tonemapperWithBloom = new Tonemapper(device, common, textures.postBloomBuffer, textures.postTonemapBuffer);
  let tonemapperNoBloom = new Tonemapper(device, common, textures.framebuffer, textures.postTonemapBuffer);

  // Handle resize
  let resizeTimeout: number | null = null;
  const handleResize = () => {
    if (resizeTimeout) {
      clearTimeout(resizeTimeout);
    }
    resizeTimeout = window.setTimeout(() => {
      const { width, height } = updateCanvasSize();
      
      if (width !== canvasWidth || height !== canvasHeight) {
        canvasWidth = width;
        canvasHeight = height;
        
        // Reconfigure context
        context!.configure({
          device,
          format: presentationFormat,
          usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.STORAGE_BINDING,
        });
        
        // Destroy old textures
        textures.framebuffer.destroy();
        textures.postBloomBuffer.destroy();
        textures.postTonemapBuffer.destroy();
        
        // Create new textures
        textures = createTextures(width, height);
        
        // Recreate renderers with new textures
        rasterizer = new Rasterizer(device, common, scene, radiosity, textures.framebuffer);
        raytracer = new Raytracer(device, common, radiosity, textures.framebuffer);
        bloom = new Bloom(device, textures.framebuffer, textures.postBloomBuffer);
        tonemapperWithBloom = new Tonemapper(device, common, textures.postBloomBuffer, textures.postTonemapBuffer);
        tonemapperNoBloom = new Tonemapper(device, common, textures.framebuffer, textures.postTonemapBuffer);
      }
    }, 150);
  };

  window.addEventListener('resize', handleResize);

  function frame() {
    const canvasTexture = context!.getCurrentTexture();
    const commandEncoder = device.createCommandEncoder();

    common.update({
      rotateCamera: params.rotateCamera,
      aspect: canvasWidth / canvasHeight,
    });
    radiosity.run(commandEncoder);

    // Render scene
    switch (params.renderer) {
      case 'rasterizer':
        rasterizer.run(commandEncoder);
        break;
      case 'raytracer':
        raytracer.run(commandEncoder);
        break;
    }

    // Bloom pass
    if (params.bloomEnabled) {
      bloom.updateSettings({
        threshold: params.bloomThreshold,
        intensity: params.bloomIntensity,
        radius: params.bloomRadius,
      });
      bloom.run(commandEncoder, params.bloomPasses);
      tonemapperWithBloom.run(commandEncoder);
    } else {
      tonemapperNoBloom.run(commandEncoder);
    }

    // Final post-processing with all effects
    const postProcess = new PostProcess(device, textures.postTonemapBuffer, canvasTexture);
    postProcess.updateSettings({
      brightness: params.brightness,
      contrast: params.contrast,
      saturation: params.saturation,
      gamma: params.gamma,
      temperature: params.temperature,
      tint: params.tint,
      vignetteIntensity: params.vignetteIntensity,
      vignetteRadius: params.vignetteRadius,
      chromaticAberration: params.chromaticAberration,
      grainIntensity: params.grainIntensity,
      grainSize: params.grainSize,
      sharpness: params.sharpness,
      aaMode: params.aaMode,
      lensDistortion: params.lensDistortion,
    });
    postProcess.run(commandEncoder);

    device.queue.submit([commandEncoder.finish()]);
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
