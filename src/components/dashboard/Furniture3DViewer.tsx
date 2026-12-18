"use client";

import * as React from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  Box,
  Grid3x3,
  Pause,
  Play,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  applyWireframeState,
  buildCustomObjGroup,
  buildFurnitureGroup,
  computeCameraFit,
  createPbrMaterialLibrary,
  disposeObjectGeometries,
  type CameraFit,
  type FurnitureKind,
  type PbrMaterialLibrary,
} from "@/components/dashboard/furniture-pbr-scene";
import { WatermarkOverlay } from "@/components/dashboard/WatermarkOverlay";

export type { FurnitureKind };

export interface Furniture3DViewerProps {
  kind: FurnitureKind;
  title: string;
  woodOrMaterial: string;
  dimensions: string;
  specVersion: number;
  customModelUrl?: string | null;
  customModelFilename?: string | null;
  watermarkText?: string | null;
  watermarkTimestamp?: string | null;
}

type CameraPreset = "iso" | "front" | "side" | "top";

const PRESETS: Record<
  CameraPreset,
  { label: string; theta: number; phi: number }
> = {
  iso: { label: "Isometrik", theta: 0.64, phi: 1.15 },
  front: { label: "Depan", theta: 0, phi: 1.42 },
  side: { label: "Samping", theta: Math.PI / 2, phi: 1.4 },
  top: { label: "Atas", theta: 0.35, phi: 0.24 },
};

const CAMERA_FOV = 34;

interface CameraTransition {
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  startTarget: THREE.Vector3;
  endTarget: THREE.Vector3;
  startTime: number;
  duration: number;
}

interface ViewerRuntime {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  materials: PbrMaterialLibrary;
  keyLight: THREE.DirectionalLight;
  rimLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  shadowMat: THREE.ShadowMaterial;
  grid: THREE.GridHelper;
  modelGroup: THREE.Group | null;
  fit: CameraFit;
  transition: CameraTransition | null;
  setTheme: (dark: boolean) => void;
  setWireframe: (enabled: boolean) => void;
  moveToPreset: (preset: CameraPreset, instant?: boolean) => void;
  zoomBy: (multiplier: number) => void;
}

function sphericalToPosition(
  center: THREE.Vector3,
  distance: number,
  theta: number,
  phi: number
): THREE.Vector3 {
  const sinPhi = Math.sin(phi);
  return new THREE.Vector3(
    center.x + distance * sinPhi * Math.sin(theta),
    center.y + distance * Math.cos(phi),
    center.z + distance * sinPhi * Math.cos(theta)
  );
}

function drawCanvas2dFallback(
  canvas: HTMLCanvasElement,
  title: string,
  isDark: boolean
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(260, Math.round(rect.width || 560));
  const h = Math.max(280, Math.round(rect.height || 320));
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  ctx.save();
  ctx.scale(dpr, dpr);
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  if (isDark) {
    grad.addColorStop(0, "#0c1322");
    grad.addColorStop(1, "#162033");
  } else {
    grad.addColorStop(0, "#f8fafc");
    grad.addColorStop(1, "#eef2f6");
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = isDark ? "#94a3b8" : "#475569";
  ctx.font = "600 13px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(`Pratinjau 3D: ${title}`, w / 2, h / 2 - 6);
  ctx.font = "400 11px system-ui, sans-serif";
  ctx.fillText(
    "WebGL tidak aktif di peramban ini. Gunakan tab Gambar Kerja 2D untuk detail teknis.",
    w / 2,
    h / 2 + 16
  );
  ctx.restore();
}

export function Furniture3DViewer({
  kind,
  title,
  woodOrMaterial,
  dimensions,
  specVersion,
  customModelUrl,
  customModelFilename,
  watermarkText,
  watermarkTimestamp,
}: Furniture3DViewerProps) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const runtimeRef = React.useRef<ViewerRuntime | null>(null);

  const [wireframe, setWireframe] = React.useState(false);
  const [autoRotate, setAutoRotate] = React.useState(true);
  const [activePreset, setActivePreset] = React.useState<CameraPreset | null>(
    "iso"
  );
  const [isDark, setIsDark] = React.useState(() =>
    typeof document !== "undefined"
      ? document.documentElement.classList.contains("dark")
      : false
  );
  const [customObjText, setCustomObjText] = React.useState<string | null>(null);
  const [hasCustomMesh, setHasCustomMesh] = React.useState(false);
  const [webglUnavailable, setWebglUnavailable] = React.useState(false);

  const autoRotateRef = React.useRef(autoRotate);
  const wireframeRef = React.useRef(wireframe);
  const isDarkRef = React.useRef(isDark);
  const reducedMotionRef = React.useRef(false);

  React.useEffect(() => {
    autoRotateRef.current = autoRotate;
    if (runtimeRef.current) {
      runtimeRef.current.controls.autoRotate = autoRotate;
    }
  }, [autoRotate]);

  React.useEffect(() => {
    wireframeRef.current = wireframe;
    runtimeRef.current?.setWireframe(wireframe);
  }, [wireframe]);

  React.useEffect(() => {
    isDarkRef.current = isDark;
    runtimeRef.current?.setTheme(isDark);
  }, [isDark]);

  // Respect prefers-reduced-motion on mount
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (mq.matches) {
      reducedMotionRef.current = true;
      setAutoRotate(false);
    }
  }, []);

  // Track light/dark mode on documentElement
  React.useEffect(() => {
    if (typeof document === "undefined") return;
    const syncTheme = () => {
      setIsDark(document.documentElement.classList.contains("dark"));
    };
    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    return () => observer.disconnect();
  }, []);

  // Load custom uploaded .obj 3D mesh when available and unlocked
  React.useEffect(() => {
    let active = true;
    const isObj = Boolean(
      customModelUrl &&
        customModelFilename &&
        customModelFilename.toLowerCase().endsWith(".obj")
    );
    if (!isObj || !customModelUrl) {
      setCustomObjText(null);
      return;
    }

    fetch(customModelUrl, { credentials: "include", cache: "no-store" })
      .then((res) =>
        res.ok ? res.text() : Promise.reject(new Error("fetch failed"))
      )
      .then((text) => {
        if (!active) return;
        setCustomObjText(text);
      })
      .catch(() => {
        if (active) setCustomObjText(null);
      });

    return () => {
      active = false;
    };
  }, [customModelUrl, customModelFilename]);

  // Initialize Three.js studio WebGL PBR scene
  React.useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      setWebglUnavailable(true);
      drawCanvas2dFallback(canvas, title, isDarkRef.current);
      return;
    }

    setWebglUnavailable(false);
    const initialDark = isDarkRef.current;
    const rect = container.getBoundingClientRect();
    const width = Math.max(260, Math.round(rect.width || 560));
    const height = Math.max(280, Math.round(rect.height || 320));

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = initialDark ? 1.12 : 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const scene = new THREE.Scene();

    // Soft studio softbox environment reflections via RoomEnvironment (zero network)
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = initialDark ? 0.65 : 0.85;

    const camera = new THREE.PerspectiveCamera(
      CAMERA_FOV,
      width / height,
      0.05,
      50
    );

    // 3-point studio lighting rig
    const keyLight = new THREE.DirectionalLight(
      0xfff8ee,
      initialDark ? 1.85 : 1.7
    );
    keyLight.position.set(3.2, 5.4, 3.8);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.015;
    keyLight.shadow.radius = 3;
    keyLight.shadow.camera.left = -1.9;
    keyLight.shadow.camera.right = 1.9;
    keyLight.shadow.camera.top = 1.9;
    keyLight.shadow.camera.bottom = -1.9;
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 14;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(
      0xdbeafe,
      initialDark ? 0.88 : 0.55
    );
    rimLight.position.set(-3.4, 2.8, -3.2);
    scene.add(rimLight);

    const hemiLight = new THREE.HemisphereLight(
      initialDark ? 0x94a3b8 : 0xf8fafc,
      initialDark ? 0x0f172a : 0xd6cfc4,
      initialDark ? 0.48 : 0.68
    );
    scene.add(hemiLight);

    // Shadow-catching studio floor
    const shadowGeo = new THREE.PlaneGeometry(8, 8);
    const shadowMat = new THREE.ShadowMaterial({
      opacity: initialDark ? 0.48 : 0.18,
    });
    const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0;
    shadowPlane.receiveShadow = true;
    scene.add(shadowPlane);

    // Subtle architectural floor reference grid
    const grid = new THREE.GridHelper(
      3.2,
      12,
      initialDark ? 0x475569 : 0x94a3b8,
      initialDark ? 0x334155 : 0xcbd5e1
    );
    grid.position.y = 0.001;
    const gridMaterials = Array.isArray(grid.material)
      ? grid.material
      : [grid.material];
    for (const gm of gridMaterials) {
      gm.transparent = true;
      gm.opacity = initialDark ? 0.2 : 0.32;
    }
    scene.add(grid);

    const materials = createPbrMaterialLibrary(initialDark);

    // Build custom .obj model or sculpted procedural Indonesian furniture piece
    let modelGroup: THREE.Group | null = null;
    if (customObjText) {
      modelGroup = buildCustomObjGroup(customObjText, materials);
    }
    const usingCustom = Boolean(modelGroup);
    setHasCustomMesh(usingCustom);
    if (!modelGroup) {
      modelGroup = buildFurnitureGroup(kind, materials);
    }
    scene.add(modelGroup);

    if (wireframeRef.current) {
      applyWireframeState(modelGroup, true, materials.wireframe);
    }

    const fit = computeCameraFit(modelGroup, CAMERA_FOV, width / height);

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.075;
    controls.enablePan = false;
    controls.minPolarAngle = 0.12;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.minDistance = fit.fitDistance * 0.52;
    controls.maxDistance = fit.fitDistance * 2.1;
    controls.autoRotate = autoRotateRef.current;
    controls.autoRotateSpeed = 1.35;
    controls.target.copy(fit.center);

    const initialPos = sphericalToPosition(
      fit.center,
      fit.fitDistance,
      PRESETS.iso.theta,
      PRESETS.iso.phi
    );
    camera.position.copy(initialPos);
    controls.update();

    const runtime: ViewerRuntime = {
      renderer,
      scene,
      camera,
      controls,
      materials,
      keyLight,
      rimLight,
      hemiLight,
      shadowMat,
      grid,
      modelGroup,
      fit,
      transition: null,
      setTheme: (dark: boolean) => {
        renderer.toneMappingExposure = dark ? 1.12 : 1.05;
        scene.environmentIntensity = dark ? 0.65 : 0.85;
        keyLight.intensity = dark ? 1.85 : 1.7;
        rimLight.intensity = dark ? 0.88 : 0.55;
        hemiLight.color.setHex(dark ? 0x94a3b8 : 0xf8fafc);
        hemiLight.groundColor.setHex(dark ? 0x0f172a : 0xd6cfc4);
        hemiLight.intensity = dark ? 0.48 : 0.68;
        shadowMat.opacity = dark ? 0.48 : 0.18;
        materials.wireframe.color.setHex(dark ? 0x2dd4bf : 0x0f766e);
        const gms = Array.isArray(grid.material)
          ? grid.material
          : [grid.material];
        for (const gm of gms) {
          gm.opacity = dark ? 0.2 : 0.32;
        }
      },
      setWireframe: (enabled: boolean) => {
        if (runtime.modelGroup) {
          applyWireframeState(runtime.modelGroup, enabled, materials.wireframe);
        }
      },
      moveToPreset: (preset: CameraPreset, instant = false) => {
        const p = PRESETS[preset];
        const targetPos = sphericalToPosition(
          runtime.fit.center,
          runtime.fit.fitDistance,
          p.theta,
          p.phi
        );
        if (instant || reducedMotionRef.current) {
          runtime.transition = null;
          camera.position.copy(targetPos);
          controls.target.copy(runtime.fit.center);
          controls.update();
          return;
        }
        runtime.transition = {
          startPos: camera.position.clone(),
          endPos: targetPos,
          startTarget: controls.target.clone(),
          endTarget: runtime.fit.center.clone(),
          startTime: performance.now(),
          duration: 320,
        };
      },
      zoomBy: (multiplier: number) => {
        const offset = camera.position.clone().sub(controls.target);
        const currentDist = offset.length();
        const nextDist = THREE.MathUtils.clamp(
          currentDist * multiplier,
          controls.minDistance,
          controls.maxDistance
        );
        offset.setLength(nextDist);
        const targetPos = controls.target.clone().add(offset);
        if (reducedMotionRef.current) {
          camera.position.copy(targetPos);
          controls.update();
          return;
        }
        runtime.transition = {
          startPos: camera.position.clone(),
          endPos: targetPos,
          startTarget: controls.target.clone(),
          endTarget: controls.target.clone(),
          startTime: performance.now(),
          duration: 220,
        };
      },
    };

    runtimeRef.current = runtime;

    // Pause auto-rotation and cancel preset lerp when user grabs canvas
    const onControlStart = () => {
      runtime.transition = null;
      setAutoRotate(false);
      setActivePreset(null);
    };
    controls.addEventListener("start", onControlStart);

    // Responsive resize observer
    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const nextW = Math.max(260, Math.round(entry.contentRect.width));
      const nextH = Math.max(280, Math.round(entry.contentRect.height));
      if (nextW === 0 || nextH === 0) return;

      camera.aspect = nextW / nextH;
      camera.updateProjectionMatrix();
      renderer.setSize(nextW, nextH, false);

      if (runtime.modelGroup) {
        const updatedFit = computeCameraFit(
          runtime.modelGroup,
          CAMERA_FOV,
          nextW / nextH
        );
        runtime.fit = updatedFit;
        controls.minDistance = updatedFit.fitDistance * 0.52;
        controls.maxDistance = updatedFit.fitDistance * 2.1;
      }
    });
    resizeObserver.observe(container);

    // Render loop
    let rafId = 0;
    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);

      if (runtime.transition) {
        const tr = runtime.transition;
        const elapsed = now - tr.startTime;
        const rawT = Math.min(1, elapsed / tr.duration);
        // Smooth cubic ease-out
        const ease = 1 - Math.pow(1 - rawT, 3);
        camera.position.lerpVectors(tr.startPos, tr.endPos, ease);
        controls.target.lerpVectors(tr.startTarget, tr.endTarget, ease);
        if (rawT >= 1) {
          runtime.transition = null;
        }
      }

      controls.update();
      renderer.render(scene, camera);
    };
    // Render one immediate frame synchronously so headless snapshots never see a blank canvas
    renderer.render(scene, camera);
    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.removeEventListener("start", onControlStart);
      controls.dispose();
      if (runtime.modelGroup) {
        disposeObjectGeometries(runtime.modelGroup);
      }
      shadowGeo.dispose();
      shadowMat.dispose();
      grid.geometry.dispose();
      for (const gm of gridMaterials) {
        gm.dispose();
      }
      materials.dispose();
      envRT.dispose();
      roomEnv.dispose();
      pmrem.dispose();
      renderer.dispose();
      runtimeRef.current = null;
    };
  }, [kind, customObjText, title]);

  // Re-draw Canvas 2D fallback if theme changes while WebGL is unavailable
  React.useEffect(() => {
    if (webglUnavailable && canvasRef.current) {
      drawCanvas2dFallback(canvasRef.current, title, isDark);
    }
  }, [webglUnavailable, title, isDark]);

  const applyPreset = (preset: CameraPreset) => {
    setAutoRotate(false);
    setActivePreset(preset);
    runtimeRef.current?.moveToPreset(preset);
  };

  const handleReset = () => {
    setActivePreset("iso");
    setWireframe(false);
    setAutoRotate(!reducedMotionRef.current);
    runtimeRef.current?.moveToPreset("iso");
  };

  return (
    <div className="space-y-2.5">
      {/* Studio viewport: watermark is strictly clipped inside this frame and NEVER covers controls */}
      <div
        ref={containerRef}
        className="relative overflow-hidden rounded-lg border border-border bg-gradient-to-b from-slate-50 via-slate-100/80 to-slate-200/60 dark:from-[#0b1220] dark:via-[#111c30] dark:to-[#17253d]"
      >
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`Pratinjau 3D interaktif ${title}`}
          className="block h-[300px] w-full cursor-grab touch-none active:cursor-grabbing sm:h-[340px]"
        />

        {/* Borderless, subtle diagonal NDA forensic watermark clipped inside the 3D viewport */}
        <WatermarkOverlay
          text={watermarkText}
          timestamp={watermarkTimestamp}
          tone="adaptive"
        />

        {/* Top-left spec pill */}
        <div className="pointer-events-none absolute left-2.5 top-2.5 z-20 rounded-md border border-border/80 bg-surface/85 px-2.5 py-1 text-[11px] font-medium text-ink shadow-xs backdrop-blur-sm">
          {hasCustomMesh
            ? `Model 3D Kustom (.obj) · Spec v${specVersion}`
            : `Model 3D · Spec v${specVersion}`}
        </div>

        {/* Bottom-left drag hint */}
        <div className="pointer-events-none absolute bottom-2.5 left-2.5 z-20 rounded-md border border-border/80 bg-surface/85 px-2.5 py-1 text-[11px] text-ink-muted backdrop-blur-sm">
          Geser untuk putar 360° · {dimensions}
        </div>
      </div>

      {/* Camera & render controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1">
          {(Object.keys(PRESETS) as CameraPreset[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => applyPreset(key)}
              className={`rounded-md border px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                activePreset === key
                  ? "border-accent-border bg-accent-soft text-accent-fg"
                  : "border-border bg-surface text-ink-secondary hover:bg-subtle hover:text-ink"
              }`}
            >
              {PRESETS[key].label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setWireframe((w) => !w)}
            aria-label={wireframe ? "Tampilan solid" : "Tampilan rangka"}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-medium transition-colors cursor-pointer ${
              wireframe
                ? "border-accent-border bg-accent-soft text-accent-fg"
                : "border-border bg-surface text-ink-secondary hover:bg-subtle hover:text-ink"
            }`}
          >
            {wireframe ? (
              <Box className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Grid3x3 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{wireframe ? "Solid" : "Rangka"}</span>
          </button>

          <button
            type="button"
            onClick={() => setAutoRotate((r) => !r)}
            aria-label={autoRotate ? "Jeda putar otomatis" : "Putar otomatis"}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-surface text-ink-secondary hover:bg-subtle hover:text-ink cursor-pointer"
          >
            {autoRotate ? (
              <Pause className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={() => runtimeRef.current?.zoomBy(0.84)}
            aria-label="Perbesar model 3D"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-surface text-ink-secondary hover:bg-subtle hover:text-ink cursor-pointer"
          >
            <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => runtimeRef.current?.zoomBy(1.18)}
            aria-label="Perkecil model 3D"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-surface text-ink-secondary hover:bg-subtle hover:text-ink cursor-pointer"
          >
            <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={handleReset}
            aria-label="Reset sudut kamera 3D"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-surface text-ink-secondary hover:bg-subtle hover:text-ink cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <p className="text-[11px] text-ink-muted">
        Bahan utama: {woodOrMaterial}. Pratinjau 3D ini membantu peninjauan bentuk produk sebelum mengajukan permintaan pesanan.
      </p>
    </div>
  );
}
