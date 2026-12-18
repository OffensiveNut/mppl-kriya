import * as THREE from "three";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";

export type FurnitureKind = "chair" | "table" | "lamp" | "sofa" | "cabinet";

export interface PbrMaterialLibrary {
  teakMain: THREE.MeshPhysicalMaterial;
  teakLight: THREE.MeshPhysicalMaterial;
  teakDark: THREE.MeshPhysicalMaterial;
  rattan: THREE.MeshStandardMaterial;
  bamboo: THREE.MeshStandardMaterial;
  bambooRib: THREE.MeshStandardMaterial;
  linen: THREE.MeshStandardMaterial;
  accentPillow: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  cordDark: THREE.MeshStandardMaterial;
  bulbGlow: THREE.MeshStandardMaterial;
  wireframe: THREE.MeshBasicMaterial;
  dispose: () => void;
}

interface TexturePair {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

interface CachedTextureBank {
  teakMain: TexturePair;
  teakLight: TexturePair;
  teakDark: TexturePair;
  rattan: TexturePair;
  bamboo: TexturePair;
  linen: TexturePair;
  accentPillow: TexturePair;
}

let cachedTextures: CachedTextureBank | null = null;

function configureTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  isColor: boolean
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function makeTeakTextures(
  base: [number, number, number],
  dark: [number, number, number],
  highlight: [number, number, number]
): TexturePair {
  const size = 512;
  const colorCanvas = document.createElement("canvas");
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext("2d")!;

  const bumpCanvas = document.createElement("canvas");
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext("2d")!;

  const cImg = cCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const ny = (y / size) * Math.PI * 2;
    for (let x = 0; x < size; x++) {
      const nx = (x / size) * Math.PI * 2;
      // Seamless organic wood grain curves along X with gentle cathedral ripples
      const wave =
        Math.sin(ny * 7 + Math.sin(nx * 2) * 1.45) * 0.5 +
        Math.sin(ny * 19 + Math.cos(nx * 3 + 0.8) * 0.7) * 0.25 +
        Math.sin(ny * 43 + nx * 1.0) * 0.14;
      const t = Math.max(0, Math.min(1, 0.5 + wave * 0.45));

      // Subtle elongated wood pores
      const poreHash = Math.sin(x * 12.9898 + Math.floor(y / 2) * 78.233) * 43758.5453;
      const poreFrac = poreHash - Math.floor(poreHash);
      const pore = poreFrac > 0.965 ? -0.18 : 0;

      const idx = (y * size + x) * 4;
      const mixDark = Math.max(0, Math.min(1, t + pore));
      const r =
        dark[0] * (1 - mixDark) +
        (base[0] * 0.75 + highlight[0] * 0.25) * mixDark;
      const g =
        dark[1] * (1 - mixDark) +
        (base[1] * 0.75 + highlight[1] * 0.25) * mixDark;
      const b =
        dark[2] * (1 - mixDark) +
        (base[2] * 0.75 + highlight[2] * 0.25) * mixDark;

      cImg.data[idx] = Math.max(0, Math.min(255, Math.round(r)));
      cImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      cImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      cImg.data[idx + 3] = 255;

      const bumpVal = Math.max(
        0,
        Math.min(255, Math.round(128 + wave * 42 + pore * 120))
      );
      bImg.data[idx] = bumpVal;
      bImg.data[idx + 1] = bumpVal;
      bImg.data[idx + 2] = bumpVal;
      bImg.data[idx + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  return {
    map: configureTexture(colorCanvas, 1.5, 1.5, true),
    bumpMap: configureTexture(bumpCanvas, 1.5, 1.5, false),
  };
}

function makeRattanTextures(): TexturePair {
  const size = 512;
  const colorCanvas = document.createElement("canvas");
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext("2d")!;

  const bumpCanvas = document.createElement("canvas");
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext("2d")!;

  // Dark woven backing shadow
  cCtx.fillStyle = "#5c3f20";
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = "#262626";
  bCtx.fillRect(0, 0, size, size);

  const cell = 32;
  const strand = 14;

  for (let row = 0; row < size / cell; row++) {
    for (let col = 0; col < size / cell; col++) {
      const x = col * cell;
      const y = row * cell;
      const horizontalOver = (row + col) % 2 === 0;

      const drawHorizontal = () => {
        const grad = cCtx.createLinearGradient(x, y + 8, x, y + 8 + strand);
        grad.addColorStop(0, "#b8894d");
        grad.addColorStop(0.45, "#e2be84");
        grad.addColorStop(1, "#a6773d");
        cCtx.fillStyle = grad;
        cCtx.fillRect(x, y + 9, cell, strand);

        const bGrad = bCtx.createLinearGradient(x, y + 8, x, y + 8 + strand);
        bGrad.addColorStop(0, "#707070");
        bGrad.addColorStop(0.5, "#f0f0f0");
        bGrad.addColorStop(1, "#666666");
        bCtx.fillStyle = bGrad;
        bCtx.fillRect(x, y + 9, cell, strand);
      };

      const drawVertical = () => {
        const grad = cCtx.createLinearGradient(x + 8, y, x + 8 + strand, y);
        grad.addColorStop(0, "#ad7d43");
        grad.addColorStop(0.45, "#d8b074");
        grad.addColorStop(1, "#9a6c35");
        cCtx.fillStyle = grad;
        cCtx.fillRect(x + 9, y, strand, cell);

        const bGrad = bCtx.createLinearGradient(x + 8, y, x + 8 + strand, y);
        bGrad.addColorStop(0, "#686868");
        bGrad.addColorStop(0.5, "#e6e6e6");
        bGrad.addColorStop(1, "#606060");
        bCtx.fillStyle = bGrad;
        bCtx.fillRect(x + 9, y, strand, cell);
      };

      if (horizontalOver) {
        drawVertical();
        drawHorizontal();
      } else {
        drawHorizontal();
        drawVertical();
      }
    }
  }

  return {
    map: configureTexture(colorCanvas, 2.5, 2.5, true),
    bumpMap: configureTexture(bumpCanvas, 2.5, 2.5, false),
  };
}

function makeBambooTextures(): TexturePair {
  const size = 512;
  const colorCanvas = document.createElement("canvas");
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext("2d")!;

  const bumpCanvas = document.createElement("canvas");
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext("2d")!;

  cCtx.fillStyle = "#b88a4c";
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = "#404040";
  bCtx.fillRect(0, 0, size, size);

  const strips = 24;
  const stripH = size / strips;
  for (let i = 0; i < strips; i++) {
    const y = i * stripH;
    const toneShift = (i % 3) * 8;
    const grad = cCtx.createLinearGradient(0, y, 0, y + stripH);
    grad.addColorStop(0, `rgb(${150 + toneShift}, ${110 + toneShift}, 56)`);
    grad.addColorStop(0.45, `rgb(${214 + toneShift}, ${176 + toneShift}, 110)`);
    grad.addColorStop(0.9, `rgb(${164 + toneShift}, ${124 + toneShift}, 66)`);
    grad.addColorStop(1, "#6e4d25");
    cCtx.fillStyle = grad;
    cCtx.fillRect(0, y, size, stripH);

    const bGrad = bCtx.createLinearGradient(0, y, 0, y + stripH);
    bGrad.addColorStop(0, "#4a4a4a");
    bGrad.addColorStop(0.5, "#ebebeb");
    bGrad.addColorStop(1, "#2a2a2a");
    bCtx.fillStyle = bGrad;
    bCtx.fillRect(0, y, size, stripH);
  }

  // Subtle vertical woven cross-ribs
  const ribs = 16;
  const ribW = size / ribs;
  for (let r = 0; r < ribs; r++) {
    const x = r * ribW;
    cCtx.fillStyle = "rgba(110, 74, 34, 0.28)";
    cCtx.fillRect(x, 0, 5, size);
    bCtx.fillStyle = "rgba(255, 255, 255, 0.22)";
    bCtx.fillRect(x, 0, 5, size);
  }

  return {
    map: configureTexture(colorCanvas, 2, 1.5, true),
    bumpMap: configureTexture(bumpCanvas, 2, 1.5, false),
  };
}

function makeLinenTextures(base: [number, number, number]): TexturePair {
  const size = 256;
  const colorCanvas = document.createElement("canvas");
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext("2d")!;

  const bumpCanvas = document.createElement("canvas");
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext("2d")!;

  const cImg = cCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const warp = Math.sin(x * 1.5) * 6;
      const weft = Math.sin(y * 1.5) * 6;
      const hash = Math.sin(x * 91.3 + y * 37.7) * 43758.5453;
      const grain = (hash - Math.floor(hash) - 0.5) * 10;
      const delta = warp + weft + grain;

      const idx = (y * size + x) * 4;
      cImg.data[idx] = Math.max(0, Math.min(255, Math.round(base[0] + delta)));
      cImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(base[1] + delta)));
      cImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(base[2] + delta)));
      cImg.data[idx + 3] = 255;

      const bVal = Math.max(0, Math.min(255, Math.round(128 + delta * 3)));
      bImg.data[idx] = bVal;
      bImg.data[idx + 1] = bVal;
      bImg.data[idx + 2] = bVal;
      bImg.data[idx + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  return {
    map: configureTexture(colorCanvas, 3, 3, true),
    bumpMap: configureTexture(bumpCanvas, 3, 3, false),
  };
}

function getSharedTextures(): CachedTextureBank {
  if (cachedTextures) return cachedTextures;
  cachedTextures = {
    teakMain: makeTeakTextures([168, 109, 60], [108, 63, 31], [202, 146, 90]),
    teakLight: makeTeakTextures([192, 134, 80], [134, 84, 45], [220, 168, 114]),
    teakDark: makeTeakTextures([124, 76, 40], [74, 42, 20], [156, 102, 58]),
    rattan: makeRattanTextures(),
    bamboo: makeBambooTextures(),
    linen: makeLinenTextures([232, 224, 210]),
    accentPillow: makeLinenTextures([114, 146, 138]),
  };
  return cachedTextures;
}

export function createPbrMaterialLibrary(isDark: boolean): PbrMaterialLibrary {
  const tex = getSharedTextures();

  const teakMain = new THREE.MeshPhysicalMaterial({
    map: tex.teakMain.map,
    bumpMap: tex.teakMain.bumpMap,
    bumpScale: 0.012,
    roughness: 0.44,
    metalness: 0.04,
    clearcoat: 0.18,
    clearcoatRoughness: 0.35,
  });

  const teakLight = new THREE.MeshPhysicalMaterial({
    map: tex.teakLight.map,
    bumpMap: tex.teakLight.bumpMap,
    bumpScale: 0.01,
    roughness: 0.42,
    metalness: 0.04,
    clearcoat: 0.2,
    clearcoatRoughness: 0.32,
  });

  const teakDark = new THREE.MeshPhysicalMaterial({
    map: tex.teakDark.map,
    bumpMap: tex.teakDark.bumpMap,
    bumpScale: 0.014,
    roughness: 0.48,
    metalness: 0.04,
    clearcoat: 0.14,
    clearcoatRoughness: 0.38,
  });

  const rattan = new THREE.MeshStandardMaterial({
    map: tex.rattan.map,
    bumpMap: tex.rattan.bumpMap,
    bumpScale: 0.022,
    roughness: 0.68,
    metalness: 0.02,
  });

  const bamboo = new THREE.MeshStandardMaterial({
    map: tex.bamboo.map,
    bumpMap: tex.bamboo.bumpMap,
    bumpScale: 0.018,
    roughness: 0.56,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });

  const bambooRib = new THREE.MeshStandardMaterial({
    map: tex.teakDark.map,
    bumpMap: tex.teakDark.bumpMap,
    bumpScale: 0.012,
    color: new THREE.Color(0xc59a5c),
    roughness: 0.52,
    metalness: 0.02,
  });

  const linen = new THREE.MeshStandardMaterial({
    map: tex.linen.map,
    bumpMap: tex.linen.bumpMap,
    bumpScale: 0.009,
    roughness: 0.9,
    metalness: 0.0,
  });

  const accentPillow = new THREE.MeshStandardMaterial({
    map: tex.accentPillow.map,
    bumpMap: tex.accentPillow.bumpMap,
    bumpScale: 0.01,
    roughness: 0.88,
    metalness: 0.0,
  });

  const brass = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xd9b057),
    metalness: 0.88,
    roughness: 0.24,
  });

  const cordDark = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x334155),
    roughness: 0.85,
    metalness: 0.08,
  });

  const bulbGlow = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xfff5d6),
    emissive: new THREE.Color(0xffb84d),
    emissiveIntensity: 1.75,
    roughness: 0.18,
    metalness: 0.0,
  });

  const wireframe = new THREE.MeshBasicMaterial({
    color: new THREE.Color(isDark ? 0x2dd4bf : 0x0f766e),
    wireframe: true,
    transparent: true,
    opacity: 0.85,
  });

  const allMaterials: THREE.Material[] = [
    teakMain,
    teakLight,
    teakDark,
    rattan,
    bamboo,
    bambooRib,
    linen,
    accentPillow,
    brass,
    cordDark,
    bulbGlow,
    wireframe,
  ];

  return {
    teakMain,
    teakLight,
    teakDark,
    rattan,
    bamboo,
    bambooRib,
    linen,
    accentPillow,
    brass,
    cordDark,
    bulbGlow,
    wireframe,
    dispose: () => {
      for (const m of allMaterials) {
        m.dispose();
      }
    },
  };
}

/**
 * Creates a rounded, softly beveled horizontal slab centered around (0, 0, 0).
 * Width along X, height along Y, depth along Z.
 */
function createRoundedSlab(
  width: number,
  height: number,
  depth: number,
  cornerRadius = 0.03,
  bevelSize = 0.012
): THREE.BufferGeometry {
  const b = Math.min(bevelSize, height * 0.35, width * 0.2, depth * 0.2);
  const w = Math.max(0.01, width - b * 2);
  const d = Math.max(0.01, depth - b * 2);
  const r = Math.min(cornerRadius, w * 0.45, d * 0.45);
  const hw = w / 2;
  const hd = d / 2;

  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hd);
  shape.lineTo(hw - r, -hd);
  shape.quadraticCurveTo(hw, -hd, hw, -hd + r);
  shape.lineTo(hw, hd - r);
  shape.quadraticCurveTo(hw, hd, hw - r, hd);
  shape.lineTo(-hw + r, hd);
  shape.quadraticCurveTo(-hw, hd, -hw, hd - r);
  shape.lineTo(-hw, -hd + r);
  shape.quadraticCurveTo(-hw, -hd, -hw + r, -hd);

  const extrudeDepth = Math.max(0.004, height - b * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: extrudeDepth,
    bevelEnabled: b > 0.001,
    bevelSegments: 3,
    steps: 1,
    bevelSize: b,
    bevelThickness: b,
    curveSegments: 8,
  });

  // Orient extruded depth along Y and center at origin
  geo.rotateX(-Math.PI / 2);
  geo.center();
  return geo;
}

function addPart(
  group: THREE.Group,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  pos: [number, number, number],
  rot?: [number, number, number]
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(pos[0], pos[1], pos[2]);
  if (rot) {
    mesh.rotation.set(rot[0], rot[1], rot[2]);
  }
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.pbrMaterial = material;
  group.add(mesh);
  return mesh;
}

export function buildFurnitureGroup(
  kind: FurnitureKind,
  m: PbrMaterialLibrary
): THREE.Group {
  const group = new THREE.Group();

  switch (kind) {
    case "chair": {
      // 4 turned tapered solid teak legs (rear legs gently splayed back)
      const frontLegGeo = new THREE.CylinderGeometry(0.028, 0.02, 0.46, 16);
      addPart(group, frontLegGeo, m.teakDark, [-0.26, 0.23, 0.24], [0.03, 0, -0.02]);
      addPart(group, frontLegGeo.clone(), m.teakDark, [0.26, 0.23, 0.24], [0.03, 0, 0.02]);

      const rearLegGeo = new THREE.CylinderGeometry(0.028, 0.021, 0.47, 16);
      addPart(group, rearLegGeo, m.teakDark, [-0.26, 0.235, -0.25], [-0.04, 0, -0.02]);
      addPart(group, rearLegGeo.clone(), m.teakDark, [0.26, 0.235, -0.25], [-0.04, 0, 0.02]);

      // Brass foot ferrules
      const ferruleGeo = new THREE.CylinderGeometry(0.0215, 0.0195, 0.045, 16);
      addPart(group, ferruleGeo, m.brass, [-0.263, 0.022, 0.246]);
      addPart(group, ferruleGeo.clone(), m.brass, [0.263, 0.022, 0.246]);
      addPart(group, ferruleGeo.clone(), m.brass, [-0.263, 0.022, -0.258]);
      addPart(group, ferruleGeo.clone(), m.brass, [0.263, 0.022, -0.258]);

      // Turned side & back H-stretchers
      const sideStretcher = new THREE.CylinderGeometry(0.014, 0.014, 0.48, 12);
      addPart(group, sideStretcher, m.teakMain, [-0.26, 0.17, -0.005], [Math.PI / 2, 0, 0]);
      addPart(group, sideStretcher.clone(), m.teakMain, [0.26, 0.17, -0.005], [Math.PI / 2, 0, 0]);
      const crossStretcher = new THREE.CylinderGeometry(0.014, 0.014, 0.51, 12);
      addPart(group, crossStretcher, m.teakMain, [0, 0.19, -0.24], [0, 0, Math.PI / 2]);

      // Beveled teak seat apron + contoured solid teak seat frame
      addPart(group, createRoundedSlab(0.56, 0.055, 0.52, 0.04, 0.01), m.teakMain, [0, 0.445, 0]);
      addPart(group, createRoundedSlab(0.61, 0.044, 0.56, 0.05, 0.012), m.teakLight, [0, 0.485, 0.005]);

      // Inset woven rattan seat pad
      addPart(group, createRoundedSlab(0.5, 0.024, 0.45, 0.04, 0.008), m.rattan, [0, 0.512, 0.012]);

      // Sculpted upper backrest stiles (gently reclined)
      const backStileGeo = new THREE.CylinderGeometry(0.024, 0.028, 0.48, 16);
      addPart(group, backStileGeo, m.teakDark, [-0.26, 0.71, -0.285], [-0.11, 0, 0]);
      addPart(group, backStileGeo.clone(), m.teakDark, [0.26, 0.71, -0.285], [-0.11, 0, 0]);

      // Arched Jepara backrest crest rail + lower lumbar rail
      addPart(group, createRoundedSlab(0.58, 0.088, 0.046, 0.022, 0.012), m.teakLight, [0, 0.92, -0.31], [-0.11, 0, 0]);
      addPart(group, createRoundedSlab(0.52, 0.046, 0.038, 0.015, 0.009), m.teakMain, [0, 0.61, -0.275], [-0.11, 0, 0]);

      // 3 carved vertical backrest slats (center wider)
      addPart(group, createRoundedSlab(0.064, 0.27, 0.026, 0.012, 0.006), m.teakMain, [-0.14, 0.765, -0.292], [-0.11, 0, 0]);
      addPart(group, createRoundedSlab(0.088, 0.28, 0.03, 0.014, 0.007), m.teakLight, [0, 0.765, -0.292], [-0.11, 0, 0]);
      addPart(group, createRoundedSlab(0.064, 0.27, 0.026, 0.012, 0.006), m.teakMain, [0.14, 0.765, -0.292], [-0.11, 0, 0]);
      break;
    }

    case "lamp": {
      // Sculpted ceiling canopy rose + cord + brass socket collar
      addPart(group, new THREE.CylinderGeometry(0.11, 0.13, 0.045, 24), m.cordDark, [0, 1.08, 0]);
      addPart(group, new THREE.CylinderGeometry(0.014, 0.014, 0.28, 12), m.cordDark, [0, 0.92, 0]);
      addPart(group, new THREE.CylinderGeometry(0.038, 0.044, 0.07, 20), m.brass, [0, 0.76, 0]);

      // Organic woven bamboo pendant dome via smooth LatheGeometry
      const domeProfile = [
        new THREE.Vector2(0.045, 0.73),
        new THREE.Vector2(0.14, 0.71),
        new THREE.Vector2(0.28, 0.62),
        new THREE.Vector2(0.39, 0.48),
        new THREE.Vector2(0.45, 0.32),
        new THREE.Vector2(0.43, 0.18),
        new THREE.Vector2(0.37, 0.1),
      ];
      const domeGeo = new THREE.LatheGeometry(domeProfile, 40);
      addPart(group, domeGeo, m.bamboo, [0, 0, 0]);

      // Braided dark bamboo rim rings (collar + waist + lower edge)
      addPart(group, new THREE.TorusGeometry(0.14, 0.014, 12, 36), m.bambooRib, [0, 0.71, 0], [Math.PI / 2, 0, 0]);
      addPart(group, new THREE.TorusGeometry(0.445, 0.012, 12, 40), m.bambooRib, [0, 0.32, 0], [Math.PI / 2, 0, 0]);
      addPart(group, new THREE.TorusGeometry(0.37, 0.016, 12, 40), m.bambooRib, [0, 0.1, 0], [Math.PI / 2, 0, 0]);

      // Inner warm Edison filament bulb + local warm point light
      addPart(group, new THREE.SphereGeometry(0.078, 24, 20), m.bulbGlow, [0, 0.34, 0]);
      const bulbLight = new THREE.PointLight(0xffbe64, 1.5, 2.8, 1.8);
      bulbLight.position.set(0, 0.33, 0);
      group.add(bulbLight);
      break;
    }

    case "sofa": {
      // 4 splayed tapered solid teak legs + brass tips
      const legGeo = new THREE.CylinderGeometry(0.032, 0.022, 0.22, 16);
      const legPositions: [number, number, number, number, number][] = [
        [-0.76, 0.11, 0.33, 0.08, -0.07],
        [0.76, 0.11, 0.33, 0.08, 0.07],
        [-0.76, 0.11, -0.33, -0.08, -0.07],
        [0.76, 0.11, -0.33, -0.08, 0.07],
      ];
      for (const [x, y, z, rx, rz] of legPositions) {
        addPart(group, legGeo.clone(), m.teakDark, [x, y, z], [rx, 0, rz]);
        addPart(group, new THREE.CylinderGeometry(0.023, 0.021, 0.035, 16), m.brass, [
          x + (rz > 0 ? 0.008 : -0.008),
          0.018,
          z + (rx > 0 ? 0.008 : -0.008),
        ]);
      }

      // Beveled teak plinth frame
      addPart(group, createRoundedSlab(1.68, 0.085, 0.8, 0.05, 0.014), m.teakMain, [0, 0.24, 0]);

      // Framed teak armrests with recessed woven rattan cane side panels
      for (const side of [-1, 1]) {
        const ax = side * 0.8;
        // Inset rattan cane panel
        addPart(group, createRoundedSlab(0.03, 0.34, 0.66, 0.01, 0.004), m.rattan, [ax, 0.45, 0]);
        // Front & back vertical armrest stiles
        addPart(group, createRoundedSlab(0.065, 0.42, 0.065, 0.018, 0.008), m.teakMain, [ax, 0.46, 0.35]);
        addPart(group, createRoundedSlab(0.065, 0.42, 0.065, 0.018, 0.008), m.teakMain, [ax, 0.46, -0.35]);
        // Sculpted overhanging teak armrest top cap
        addPart(group, createRoundedSlab(0.11, 0.05, 0.8, 0.03, 0.014), m.teakLight, [ax, 0.67, 0]);
      }

      // Reclined teak & woven rattan back frame
      addPart(group, createRoundedSlab(1.56, 0.48, 0.04, 0.02, 0.006), m.rattan, [0, 0.56, -0.365], [-0.1, 0, 0]);
      addPart(group, createRoundedSlab(1.66, 0.06, 0.075, 0.02, 0.012), m.teakLight, [0, 0.81, -0.39], [-0.1, 0, 0]);

      // Twin plush rounded-bevel linen seat cushions
      addPart(group, createRoundedSlab(0.73, 0.18, 0.7, 0.07, 0.042), m.linen, [-0.375, 0.37, 0.035]);
      addPart(group, createRoundedSlab(0.73, 0.18, 0.7, 0.07, 0.042), m.linen, [0.375, 0.37, 0.035]);

      // Twin plush reclined backrest cushions
      addPart(group, createRoundedSlab(0.71, 0.36, 0.17, 0.06, 0.04), m.linen, [-0.37, 0.6, -0.22], [-0.16, 0, 0]);
      addPart(group, createRoundedSlab(0.71, 0.36, 0.17, 0.06, 0.04), m.linen, [0.37, 0.6, -0.22], [-0.16, 0, 0]);

      // 2 sage-teal accent throw pillows
      addPart(group, createRoundedSlab(0.24, 0.24, 0.09, 0.05, 0.028), m.accentPillow, [-0.62, 0.56, -0.09], [-0.12, 0.42, 0.14]);
      addPart(group, createRoundedSlab(0.24, 0.24, 0.09, 0.05, 0.028), m.accentPillow, [0.62, 0.56, -0.09], [-0.12, -0.42, -0.14]);
      break;
    }

    case "cabinet": {
      // 4 splayed tapered solid teak legs + brass tips
      const legGeo = new THREE.CylinderGeometry(0.03, 0.02, 0.26, 16);
      const corners: [number, number, number, number][] = [
        [-0.72, 0.22, 0.06, -0.07],
        [0.72, 0.22, 0.06, 0.07],
        [-0.72, -0.22, -0.06, -0.07],
        [0.72, -0.22, -0.06, 0.07],
      ];
      for (const [x, z, rx, rz] of corners) {
        addPart(group, legGeo.clone(), m.teakDark, [x, 0.13, z], [rx, 0, rz]);
        addPart(group, new THREE.CylinderGeometry(0.021, 0.019, 0.04, 16), m.brass, [
          x + (rz > 0 ? 0.008 : -0.008),
          0.02,
          z + (rx > 0 ? 0.007 : -0.007),
        ]);
      }

      // Main credenza carcass + beveled overhanging top slab
      addPart(group, createRoundedSlab(1.62, 0.56, 0.52, 0.035, 0.012), m.teakMain, [0, 0.54, 0]);
      addPart(group, createRoundedSlab(1.7, 0.058, 0.58, 0.04, 0.014), m.teakLight, [0, 0.845, 0]);

      // Left & right framed doors with recessed woven rattan panels
      for (const side of [-1, 1]) {
        const dx = side * 0.525;
        // Outer teak door bezel
        addPart(group, createRoundedSlab(0.5, 0.48, 0.026, 0.018, 0.006), m.teakLight, [dx, 0.54, 0.265]);
        // Inset rattan cane webbing
        addPart(group, createRoundedSlab(0.41, 0.39, 0.022, 0.012, 0.004), m.rattan, [dx, 0.54, 0.273]);
        // Vertical brushed brass handle
        addPart(group, new THREE.CylinderGeometry(0.009, 0.009, 0.13, 12), m.brass, [
          side * 0.31,
          0.54,
          0.295,
        ]);
      }

      // Center twin beveled recessed drawers + horizontal brass pulls
      addPart(group, createRoundedSlab(0.48, 0.22, 0.028, 0.016, 0.007), m.teakLight, [0, 0.665, 0.266]);
      addPart(group, createRoundedSlab(0.48, 0.22, 0.028, 0.016, 0.007), m.teakLight, [0, 0.415, 0.266]);
      addPart(group, new THREE.CylinderGeometry(0.009, 0.009, 0.14, 12), m.brass, [0, 0.665, 0.296], [0, 0, Math.PI / 2]);
      addPart(group, new THREE.CylinderGeometry(0.009, 0.009, 0.14, 12), m.brass, [0, 0.415, 0.296], [0, 0, Math.PI / 2]);
      break;
    }

    case "table":
    default: {
      // 4 turned tapered solid teak console table legs + brass ferrules
      const legGeo = new THREE.CylinderGeometry(0.032, 0.021, 0.72, 16);
      const legs: [number, number][] = [
        [-0.72, 0.24],
        [0.72, 0.24],
        [-0.72, -0.24],
        [0.72, -0.24],
      ];
      for (const [x, z] of legs) {
        addPart(group, legGeo.clone(), m.teakDark, [x, 0.36, z]);
        addPart(group, new THREE.CylinderGeometry(0.022, 0.02, 0.045, 16), m.brass, [x, 0.022, z]);
      }

      // Slatted lower stretcher shelf
      addPart(group, createRoundedSlab(1.44, 0.032, 0.05, 0.01, 0.006), m.teakMain, [0, 0.19, 0.22]);
      addPart(group, createRoundedSlab(1.44, 0.032, 0.05, 0.01, 0.006), m.teakMain, [0, 0.19, -0.22]);
      for (let i = -3; i <= 3; i++) {
        addPart(group, createRoundedSlab(0.14, 0.024, 0.44, 0.01, 0.005), m.teakLight, [i * 0.19, 0.195, 0]);
      }

      // Apron carcass + twin beveled recessed drawer fronts + brushed-brass pulls
      addPart(group, createRoundedSlab(1.46, 0.155, 0.48, 0.025, 0.009), m.teakMain, [0, 0.645, 0]);
      addPart(group, createRoundedSlab(0.62, 0.115, 0.026, 0.014, 0.007), m.teakLight, [-0.35, 0.645, 0.245]);
      addPart(group, createRoundedSlab(0.62, 0.115, 0.026, 0.014, 0.007), m.teakLight, [0.35, 0.645, 0.245]);

      for (const dx of [-0.35, 0.35]) {
        addPart(group, new THREE.CylinderGeometry(0.0085, 0.0085, 0.14, 12), m.brass, [dx, 0.645, 0.278], [0, 0, Math.PI / 2]);
        addPart(group, new THREE.CylinderGeometry(0.006, 0.006, 0.026, 10), m.brass, [dx - 0.05, 0.645, 0.264], [Math.PI / 2, 0, 0]);
        addPart(group, new THREE.CylinderGeometry(0.006, 0.006, 0.026, 10), m.brass, [dx + 0.05, 0.645, 0.264], [Math.PI / 2, 0, 0]);
      }

      // Thick beveled solid teak tabletop
      addPart(group, createRoundedSlab(1.68, 0.068, 0.64, 0.055, 0.016), m.teakLight, [0, 0.755, 0]);
      break;
    }
  }

  return group;
}

export function buildCustomObjGroup(
  objText: string,
  m: PbrMaterialLibrary
): THREE.Group | null {
  try {
    const loader = new OBJLoader();
    const parsed = loader.parse(objText);
    let hasVertices = false;

    parsed.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        const geo = child.geometry;
        if (geo?.attributes?.position && geo.attributes.position.count >= 3) {
          hasVertices = true;
          if (!geo.attributes.normal) {
            geo.computeVertexNormals();
          }
          child.material = m.teakMain;
          child.castShadow = true;
          child.receiveShadow = true;
          child.userData.pbrMaterial = m.teakMain;
        }
      }
    });

    if (!hasVertices) {
      return null;
    }

    // Normalize scale & ground cleanly onto y = 0
    const box = new THREE.Box3().setFromObject(parsed);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const maxSpan = Math.max(size.x, size.y, size.z, 0.001);
    const normScale = 1.42 / maxSpan;
    parsed.scale.setScalar(normScale);

    // Recompute bounds after scaling and seat bottom at y = 0
    const scaledBox = new THREE.Box3().setFromObject(parsed);
    const scaledCenter = new THREE.Vector3();
    scaledBox.getCenter(scaledCenter);
    parsed.position.set(
      -scaledCenter.x,
      -scaledBox.min.y + 0.002,
      -scaledCenter.z
    );

    const wrapper = new THREE.Group();
    wrapper.add(parsed);
    return wrapper;
  } catch {
    return null;
  }
}

export function applyWireframeState(
  group: THREE.Object3D,
  wireframe: boolean,
  wireframeMat: THREE.Material
): void {
  group.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      const original = child.userData.pbrMaterial as THREE.Material | undefined;
      if (wireframe) {
        child.material = wireframeMat;
      } else if (original) {
        child.material = original;
      }
    }
  });
}

export function disposeObjectGeometries(group: THREE.Object3D): void {
  group.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.geometry?.dispose();
    }
  });
}

export interface CameraFit {
  center: THREE.Vector3;
  radius: number;
  fitDistance: number;
}

export function computeCameraFit(
  group: THREE.Object3D,
  fovDeg: number,
  aspect: number
): CameraFit {
  const box = new THREE.Box3().setFromObject(group);
  const sphere = new THREE.Sphere();
  box.getBoundingSphere(sphere);

  const radius = Math.max(0.35, sphere.radius);
  const vFov = THREE.MathUtils.degToRad(fovDeg);
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * Math.max(0.6, aspect));

  const distV = radius / Math.sin(vFov / 2);
  const distH = radius / Math.sin(hFov / 2);
  // 1.15 padding gives generous ~70% studio framing on both wide desktop and narrow mobile
  const fitDistance = Math.max(distV, distH) * 1.15;

  return {
    center: sphere.center.clone(),
    radius,
    fitDistance,
  };
}
