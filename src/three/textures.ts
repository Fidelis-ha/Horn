import * as THREE from 'three';

export interface ProceduralTextureSet {
  terrainDetailMap: THREE.CanvasTexture;
  terrainBumpMap: THREE.CanvasTexture;
  stoneMap: THREE.CanvasTexture;
  stoneBumpMap: THREE.CanvasTexture;
  woodMap: THREE.CanvasTexture;
  woodBumpMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  dispose: () => void;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function configureTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  repeatX: number,
  repeatY: number,
  maxAniso: number,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAniso;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

export function createProceduralTextures(
  renderer: THREE.WebGLRenderer,
): ProceduralTextureSet {
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const rand = mulberry32(42197);

  // 1. Neutral-bright micro-detail terrain texture (multiplied with vertex colors)
  const [terrCanvas, tCtx] = makeCanvas(512);
  tCtx.fillStyle = '#e8ebe2';
  tCtx.fillRect(0, 0, 512, 512);

  // Soft mottled organic patches
  for (let i = 0; i < 420; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const r = 10 + rand() * 34;
    const shade = 206 + Math.floor(rand() * 44);
    tCtx.fillStyle = `rgba(${shade}, ${shade + 4}, ${shade - 4}, 0.22)`;
    tCtx.beginPath();
    tCtx.arc(x, y, r, 0, Math.PI * 2);
    tCtx.fill();
  }
  // Fine grass blades & soil grain strokes
  for (let i = 0; i < 4600; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const len = 3 + rand() * 8;
    const ang = -Math.PI * 0.5 + (rand() - 0.5) * 1.1;
    const v = 175 + Math.floor(rand() * 75);
    tCtx.strokeStyle = `rgba(${v}, ${Math.min(255, v + 6)}, ${Math.max(0, v - 10)}, 0.34)`;
    tCtx.lineWidth = 1;
    tCtx.beginPath();
    tCtx.moveTo(x, y);
    tCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    tCtx.stroke();
  }

  // Terrain grayscale bump map
  const [terrBumpCanvas, tbCtx] = makeCanvas(256);
  tbCtx.fillStyle = '#808080';
  tbCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2400; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const r = 1 + rand() * 3.5;
    const g = 75 + Math.floor(rand() * 110);
    tbCtx.fillStyle = `rgba(${g},${g},${g},0.4)`;
    tbCtx.beginPath();
    tbCtx.arc(x, y, r, 0, Math.PI * 2);
    tbCtx.fill();
  }

  // 2. Weathered Ashlar Stone Masonry (Watchtower & Bridge Abutments)
  const [stoneCanvas, sCtx] = makeCanvas(512);
  const [stoneBumpCanvas, sbCtx] = makeCanvas(512);
  sCtx.fillStyle = '#6c685e';
  sCtx.fillRect(0, 0, 512, 512);
  sbCtx.fillStyle = '#303030';
  sbCtx.fillRect(0, 0, 512, 512);

  const rows = 12;
  const rowH = 512 / rows;
  for (let r = 0; r < rows; r++) {
    const cols = 6;
    const colW = 512 / cols;
    const offset = (r % 2) * (colW * 0.5);
    for (let c = -1; c <= cols; c++) {
      const bx = c * colW + offset;
      const by = r * rowH;
      const base = 112 + Math.floor(rand() * 44);
      const warm = Math.floor(rand() * 14);
      const moss = rand() > 0.78 ? 14 : 0;
      sCtx.fillStyle = `rgb(${base + warm - moss}, ${base + Math.floor(warm * 0.7)}, ${base - 8 - moss})`;
      sCtx.fillRect(bx + 3, by + 3, colW - 6, rowH - 6);

      // Subtle bevel highlight
      sCtx.fillStyle = 'rgba(255,248,230,0.12)';
      sCtx.fillRect(bx + 3, by + 3, colW - 6, 4);

      const bVal = 170 + Math.floor(rand() * 60);
      sbCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
      sbCtx.fillRect(bx + 3, by + 3, colW - 6, rowH - 6);
    }
  }
  // Stone pitting grain
  for (let i = 0; i < 1800; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const dark = rand() > 0.5;
    sCtx.fillStyle = dark ? 'rgba(28,25,20,0.18)' : 'rgba(230,225,210,0.12)';
    sCtx.fillRect(x, y, 2 + rand() * 3, 2 + rand() * 2);
  }

  // 3. Rough Hewn Timber Grain (Fortifications, Bridge, Camp)
  const [woodCanvas, wCtx] = makeCanvas(256);
  const [woodBumpCanvas, wbCtx] = makeCanvas(256);
  wCtx.fillStyle = '#6f4e32';
  wCtx.fillRect(0, 0, 256, 256);
  wbCtx.fillStyle = '#808080';
  wbCtx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 320; i++) {
    const y = rand() * 256;
    const h = 1 + rand() * 3;
    const shade = 72 + Math.floor(rand() * 58);
    wCtx.fillStyle = `rgba(${shade + 22}, ${shade}, ${Math.max(20, shade - 24)}, 0.48)`;
    wCtx.fillRect(0, y, 256, h);

    const bg = 90 + Math.floor(rand() * 90);
    wbCtx.fillStyle = `rgba(${bg},${bg},${bg},0.5)`;
    wbCtx.fillRect(0, y, 256, h);
  }

  // 4. Soft radial contact shadow disc
  const [shadowCanvas, shCtx] = makeCanvas(128);
  const grad = shCtx.createRadialGradient(64, 64, 8, 64, 64, 60);
  grad.addColorStop(0, 'rgba(12, 10, 8, 0.72)');
  grad.addColorStop(0.55, 'rgba(12, 10, 8, 0.34)');
  grad.addColorStop(1, 'rgba(12, 10, 8, 0.0)');
  shCtx.fillStyle = grad;
  shCtx.fillRect(0, 0, 128, 128);
  const contactShadowMap = new THREE.CanvasTexture(shadowCanvas);
  contactShadowMap.colorSpace = THREE.SRGBColorSpace;
  contactShadowMap.needsUpdate = true;

  const terrainDetailMap = configureTexture(terrCanvas, true, 22, 22, maxAniso);
  const terrainBumpMap = configureTexture(terrBumpCanvas, false, 22, 22, maxAniso);
  const stoneMap = configureTexture(stoneCanvas, true, 3, 4, maxAniso);
  const stoneBumpMap = configureTexture(stoneBumpCanvas, false, 3, 4, maxAniso);
  const woodMap = configureTexture(woodCanvas, true, 2, 2, maxAniso);
  const woodBumpMap = configureTexture(woodBumpCanvas, false, 2, 2, maxAniso);

  return {
    terrainDetailMap,
    terrainBumpMap,
    stoneMap,
    stoneBumpMap,
    woodMap,
    woodBumpMap,
    contactShadowMap,
    dispose: () => {
      terrainDetailMap.dispose();
      terrainBumpMap.dispose();
      stoneMap.dispose();
      stoneBumpMap.dispose();
      woodMap.dispose();
      woodBumpMap.dispose();
      contactShadowMap.dispose();
    },
  };
}
