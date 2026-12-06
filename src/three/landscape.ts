import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Sky } from 'three/addons/objects/Sky.js';
import {
  FOREST_ZONES,
  groundHeightAt,
  isDeepWaterAt,
  PLAYABLE_HALF_X,
  PLAYABLE_HALF_Z,
  riverCenterX,
  riverHalfWidth,
  roadCenterX,
  terrainNormalAt,
  WATER_LEVEL,
  WORLD_HALF_X,
  WORLD_HALF_Z,
} from '../game/terrain';
import type { WeatherConfig } from '../game/types';
import type { ProceduralTextureSet } from './textures';

export interface LandscapeController {
  terrainMesh: THREE.Mesh;
  update: (elapsed: number, weather?: WeatherConfig) => void;
  dispose: () => void;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Builds the entire realistic 3D European highland valley landscape:
 * - Physical Sky + RoomEnvironment PBR reflections + warm/cool 3-point lighting + horizon fog
 * - Sculpted vertex-colored & micro-textured terrain mesh
 * - Animated winding highland stream, stone ford, and composite timber footbridge
 * - Tall ruined stone watchtower landmark on the northern ridge (composite 10-part Group)
 * - Natural mountain/forest perimeter (instanced pine & oak trees, granite boulders)
 * - Medieval southern camp micro-vignette (tents, banner, supply barrels/crates, timber fences)
 */
export function buildRealisticLandscape(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
): LandscapeController {
  const disposables: Array<{ dispose: () => void }> = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  // 1. Physical Daytime Sky & Horizon Fog
  const sky = new Sky();
  sky.scale.setScalar(450);
  scene.add(sky);

  const skyUniforms = sky.material.uniforms;
  skyUniforms['turbidity'].value = 5.5;
  skyUniforms['rayleigh'].value = 1.65;
  skyUniforms['mieCoefficient'].value = 0.005;
  skyUniforms['mieDirectionalG'].value = 0.82;

  const sunVec = new THREE.Vector3();
  const phi = THREE.MathUtils.degToRad(90 - 23); // golden afternoon sun
  const theta = THREE.MathUtils.degToRad(142);
  sunVec.setFromSphericalCoords(1, phi, theta);
  skyUniforms['sunPosition'].value.copy(sunVec);

  const horizonColor = new THREE.Color(0xb8cad0);
  scene.background = horizonColor;
  scene.fog = new THREE.FogExp2(0xb8cad0, 0.0058);

  // Mandatory Studio PBR Environment Map (RoomEnvironment) for steel/armor specular realism
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.42;
  pmrem.dispose();
  disposables.push(envTex);

  // 2. Warm/Cool Outdoor Lighting Rig (1 shadow caster with tight frustum)
  const hemi = new THREE.HemisphereLight(0x9ec4e8, 0x453d2b, 0.85);
  scene.add(hemi);

  const sunLight = new THREE.DirectionalLight(0xffebd0, 2.25);
  sunLight.position.copy(sunVec).multiplyScalar(85);
  sunLight.castShadow = !isSoftwareGl;
  if (!isSoftwareGl) {
    sunLight.shadow.mapSize.set(1024, 1024);
    sunLight.shadow.camera.near = 15;
    sunLight.shadow.camera.far = 185;
    const d = 48;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.03;
  }
  scene.add(sunLight);

  // Subtle cool rim/fill from opposite sky dome
  const rimLight = new THREE.DirectionalLight(0xbad4ee, 0.36);
  rimLight.position.set(-45, 28, -40);
  scene.add(rimLight);

  // 3. Sculpted Valley Terrain Mesh (144m x 144m extending seamlessly into mountain rim)
  const segs = 128;
  const terrainGeo = trackGeo(
    new THREE.PlaneGeometry(WORLD_HALF_X * 2, WORLD_HALF_Z * 2, segs, segs),
  );
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);

  const cMeadow = new THREE.Color(0x47612d);
  const cSunGrass = new THREE.Color(0x647639);
  const cDarkGrass = new THREE.Color(0x314720);
  const cRoad = new THREE.Color(0x7c6645);
  const cBank = new THREE.Color(0x695e47);
  const cRock = new THREE.Color(0x52514c);
  const cHighRock = new THREE.Color(0x63615b);
  const cForestFloor = new THREE.Color(0x27381b);
  const tmpCol = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = groundHeightAt(x, z);
    posAttr.setY(i, y);

    const n = terrainNormalAt(x, z);
    const slope = 1 - n.ny; // 0 = flat, higher = steeper

    // Base lush European valley meadow with natural patch variation
    const patch =
      0.5 +
      0.32 * Math.sin(x * 0.13 + z * 0.08) +
      0.18 * Math.cos(x * 0.24 - z * 0.19);
    tmpCol.copy(cMeadow).lerp(cSunGrass, Math.max(0, Math.min(1, patch)));

    // Darker shaded grass in hollows and north slopes
    if (y < 0.35) {
      tmpCol.lerp(cDarkGrass, 0.36);
    }

    // Elevated central knoll sunlit heather tint
    if (y > 1.5 && y < 4.0) {
      tmpCol.lerp(cSunGrass, 0.35);
    }

    // Mossy forest floor tint inside tactical cover woods
    for (const fz of FOREST_ZONES) {
      const fd = Math.hypot(x - fz.x, z - fz.z);
      if (fd < fz.radius * 1.15) {
        const fb = 1 - THREE.MathUtils.smoothstep(fd, fz.radius * 0.45, fz.radius * 1.15);
        tmpCol.lerp(cForestFloor, fb * 0.72);
      }
    }

    // Dirt cart road linking south camp to northern watchtower
    const roadDist = Math.abs(x - roadCenterX(z));
    if (roadDist < 2.9 && z < 36 && z > -38) {
      const roadBlend = 1 - THREE.MathUtils.smoothstep(roadDist, 1.1, 2.9);
      tmpCol.lerp(cRoad, roadBlend * 0.85);
    }

    // Gravel & silt riverbank
    const rDist = Math.abs(x - riverCenterX(z));
    const rw = riverHalfWidth(z);
    if (rDist < rw + 2.4) {
      const bankBlend = 1 - THREE.MathUtils.smoothstep(rDist, rw * 0.5, rw + 2.4);
      tmpCol.lerp(cBank, bankBlend * 0.82);
    }

    // Exposed granite rock on steep cliffs & perimeter mountains
    if (slope > 0.14 || y > 5.0) {
      const rockBlend = Math.min(
        1,
        Math.max((slope - 0.14) * 3.8, (y - 4.8) * 0.14),
      );
      tmpCol.lerp(y > 9 ? cHighRock : cRock, rockBlend);
    }

    colors[i * 3] = tmpCol.r;
    colors[i * 3 + 1] = tmpCol.g;
    colors[i * 3 + 2] = tmpCol.b;
  }

  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      map: textures.terrainDetailMap,
      bumpMap: textures.terrainBumpMap,
      bumpScale: 0.24,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.22,
    }),
  );

  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  terrainMesh.name = 'terrain';
  scene.add(terrainMesh);

  // 4. Shimmering Highland Stream Surface (ribbon following riverCenterX)
  const riverSegsZ = 80;
  const riverGeo = trackGeo(new THREE.PlaneGeometry(14, WORLD_HALF_Z * 2, 10, riverSegsZ));
  riverGeo.rotateX(-Math.PI / 2);
  const rPos = riverGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < rPos.count; i++) {
    const localX = rPos.getX(i);
    const z = rPos.getZ(i);
    const cx = riverCenterX(z);
    rPos.setX(i, cx + localX);
    rPos.setY(i, WATER_LEVEL);
  }
  riverGeo.computeVertexNormals();

  const waterMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b6e7a,
      roughness: 0.16,
      metalness: 0.25,
      transparent: true,
      opacity: 0.84,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
  );
  const waterMesh = new THREE.Mesh(riverGeo, waterMat);
  waterMesh.receiveShadow = true;
  scene.add(waterMesh);

  // Stone Ford stepping cobbles at z ~ 1.5
  const fordMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x878377,
      map: textures.stoneMap,
      roughness: 0.88,
      metalness: 0.04,
    }),
  );
  const fordGeo = trackGeo(new THREE.CylinderGeometry(0.65, 0.82, 0.28, 7));
  const fordGroup = new THREE.Group();
  const rand = seededRand(8801);
  for (let i = 0; i < 24; i++) {
    const z = -2.0 + rand() * 7.0;
    const cx = riverCenterX(z);
    const x = cx + (rand() - 0.5) * 6.5;
    const stone = new THREE.Mesh(fordGeo, fordMat);
    stone.scale.set(0.6 + rand() * 0.9, 0.8 + rand() * 0.5, 0.6 + rand() * 0.8);
    stone.position.set(x, WATER_LEVEL - 0.06, z);
    stone.rotation.y = rand() * Math.PI;
    stone.receiveShadow = true;
    fordGroup.add(stone);
  }
  scene.add(fordGroup);

  // Composite Timber Footbridge across northern stream (z = -13)
  const bridgeGroup = buildTimberBridge(
    riverCenterX(-13),
    -13,
    textures,
    trackGeo,
    trackMat,
  );
  scene.add(bridgeGroup);

  // 5. Tall Silhouette Landmark: Northern Ruined Stone Watchtower on the Ridge
  const towerX = -12;
  const towerZ = -35;
  const towerY = groundHeightAt(towerX, towerZ);
  const { group: watchtower, bannerMesh: towerBanner } = buildWatchtowerRuin(
    towerX,
    towerY,
    towerZ,
    textures,
    trackGeo,
    trackMat,
  );
  scene.add(watchtower);

  // 6. Natural Perimeter Pine & Oak Forests (InstancedMesh, ±15% scale & tint)
  buildForestGroves(scene, rand, trackGeo, trackMat);

  // 7. Mossy Granite Boulders & Rock Outcrops (InstancedMesh with stone bump texture)
  buildRockOutcrops(scene, rand, textures, trackGeo, trackMat);

  // 7b. Valley Meadow Grass Tufts & Riverbank Reeds (InstancedMesh)
  buildMeadowTufts(scene, rand, trackGeo, trackMat);

  // 8. Southern Medieval Command Camp & Timber Pasture Fences (micro-vignettes)
  const campBanners = buildSouthernCamp(scene, textures, trackGeo, trackMat);

  // 9. Lightweight Rain Curtain (InstancedMesh, only visible in rain_fog weather)
  const rainCount = isSoftwareGl ? 140 : 320;
  const rainGeo = trackGeo(new THREE.CylinderGeometry(0.016, 0.016, 1.45, 3));
  const rainMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xcbe0ee,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
    }),
  );
  const rainInst = new THREE.InstancedMesh(rainGeo, rainMat, rainCount);
  rainInst.frustumCulled = false;
  rainInst.visible = false;
  scene.add(rainInst);

  const rainSeeds = Array.from({ length: rainCount }, () => ({
    x: (rand() - 0.5) * 76,
    y: rand() * 24,
    z: (rand() - 0.5) * 66,
    speed: 19 + rand() * 7,
  }));
  const rainDummy = new THREE.Object3D();
  const clearFogCol = new THREE.Color(0xb8cad0);
  const windyFogCol = new THREE.Color(0xa4b6c2);
  const rainFogCol = new THREE.Color(0x8899a4);
  const targetFogCol = new THREE.Color();

  return {
    terrainMesh,
    update: (elapsed: number, weather?: WeatherConfig) => {
      const wType = weather?.type ?? 'clear';
      const windX = weather?.windX ?? 0.8;
      const windZ = weather?.windZ ?? 0.3;
      const windMag = Math.hypot(windX, windZ);
      const windAngle = Math.atan2(windX, windZ);

      // Gentle shimmering water motion
      waterMesh.position.y = Math.sin(elapsed * 1.4) * 0.03;
      waterMat.roughness =
        wType === 'rain_fog'
          ? 0.28 + Math.sin(elapsed * 5.2) * 0.04
          : 0.14 + Math.sin(elapsed * 2.1) * 0.03;

      // Adapt atmosphere, fog, and sun intensity smoothly to stage weather
      const fog = scene.fog as THREE.FogExp2 | null;
      if (wType === 'rain_fog') {
        targetFogCol.copy(rainFogCol);
        if (fog) {
          fog.color.lerp(targetFogCol, 0.08);
          fog.density += (0.0118 - fog.density) * 0.08;
        }
        horizonColor.lerp(targetFogCol, 0.08);
        sunLight.intensity += (1.25 - sunLight.intensity) * 0.08;
        hemi.intensity += (0.72 - hemi.intensity) * 0.08;
        skyUniforms['turbidity'].value += (13.5 - skyUniforms['turbidity'].value) * 0.08;
      } else if (wType === 'windy') {
        targetFogCol.copy(windyFogCol);
        if (fog) {
          fog.color.lerp(targetFogCol, 0.08);
          fog.density += (0.0074 - fog.density) * 0.08;
        }
        horizonColor.lerp(targetFogCol, 0.08);
        sunLight.intensity += (1.88 - sunLight.intensity) * 0.08;
        hemi.intensity += (0.8 - hemi.intensity) * 0.08;
        skyUniforms['turbidity'].value += (8.2 - skyUniforms['turbidity'].value) * 0.08;
      } else {
        targetFogCol.copy(clearFogCol);
        if (fog) {
          fog.color.lerp(targetFogCol, 0.08);
          fog.density += (0.0058 - fog.density) * 0.08;
        }
        horizonColor.lerp(targetFogCol, 0.08);
        sunLight.intensity += (2.25 - sunLight.intensity) * 0.08;
        hemi.intensity += (0.85 - hemi.intensity) * 0.08;
        skyUniforms['turbidity'].value += (5.5 - skyUniforms['turbidity'].value) * 0.08;
      }

      // Wind-driven rain streaks in Stage III (rain_fog)
      if (wType === 'rain_fog') {
        rainInst.visible = true;
        const slantZ = -windX * 0.032;
        const slantX = windZ * 0.032;
        for (let i = 0; i < rainCount; i++) {
          const rs = rainSeeds[i];
          const fallY = ((rs.y - elapsed * rs.speed) % 24 + 24) % 24;
          const rx = ((rs.x + elapsed * windX * 0.9 + 38) % 76 + 76) % 76 - 38;
          const rz = ((rs.z + elapsed * windZ * 0.9 + 33) % 66 + 66) % 66 - 33;
          rainDummy.position.set(rx, fallY + 0.6, rz);
          rainDummy.rotation.set(slantX, 0, slantZ);
          rainDummy.scale.set(1, 1, 1);
          rainDummy.updateMatrix();
          rainInst.setMatrixAt(i, rainDummy.matrix);
        }
        rainInst.instanceMatrix.needsUpdate = true;
      } else if (rainInst.visible) {
        rainInst.visible = false;
      }

      // Wind flutter on watchtower and camp banners
      const flutterFreq = 2.4 + windMag * 0.55;
      const flutterAmp = 0.16 + Math.min(0.24, windMag * 0.04);
      towerBanner.rotation.y = windAngle + Math.sin(elapsed * flutterFreq) * flutterAmp;
      towerBanner.rotation.z = Math.cos(elapsed * (flutterFreq + 0.5)) * (0.04 + windMag * 0.01);
      campBanners.forEach((b, idx) => {
        b.rotation.y =
          windAngle + Math.sin(elapsed * flutterFreq + idx * 1.3) * flutterAmp;
      });
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}

function buildTimberBridge(
  centerX: number,
  centerZ: number,
  textures: ProceduralTextureSet,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
): THREE.Group {
  const group = new THREE.Group();
  const deckY = WATER_LEVEL + 0.95;
  group.position.set(centerX, 0, centerZ);

  const woodMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.woodMap,
      bumpMap: textures.woodBumpMap,
      bumpScale: 0.12,
      roughness: 0.85,
      metalness: 0.05,
    }),
  );
  const stoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.stoneMap,
      bumpMap: textures.stoneBumpMap,
      bumpScale: 0.15,
      roughness: 0.9,
      metalness: 0.03,
    }),
  );

  // Stone abutments at both ends
  const abutGeo = trackGeo(new THREE.BoxGeometry(2.1, 2.2, 4.4));
  [-5.2, 5.2].forEach((ox) => {
    const abut = new THREE.Mesh(abutGeo, stoneMat);
    abut.position.set(ox, deckY - 1.0, 0);
    abut.castShadow = true;
    abut.receiveShadow = true;
    group.add(abut);
  });

  // Vertical oak pilings seated into streambed
  const pileGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.22, 2.8, 8));
  [-2.6, 0, 2.6].forEach((ox) => {
    [-1.6, 1.6].forEach((oz) => {
      const pile = new THREE.Mesh(pileGeo, woodMat);
      pile.position.set(ox, deckY - 1.25, oz);
      pile.castShadow = true;
      group.add(pile);
    });
  });

  // Main deck planks (individual arched timber boards)
  const plankGeo = trackGeo(new THREE.BoxGeometry(0.68, 0.16, 3.8));
  for (let i = -7; i <= 7; i++) {
    const px = i * 0.72;
    const arch = Math.cos((i / 7.5) * Math.PI * 0.5) * 0.35;
    const plank = new THREE.Mesh(plankGeo, woodMat);
    plank.position.set(px, deckY + arch, 0);
    plank.castShadow = true;
    plank.receiveShadow = true;
    group.add(plank);
  }

  // Side timber railings & posts
  const railGeo = trackGeo(new THREE.BoxGeometry(10.6, 0.14, 0.14));
  const postGeo = trackGeo(new THREE.BoxGeometry(0.16, 1.05, 0.16));
  [-1.82, 1.82].forEach((oz) => {
    const rail = new THREE.Mesh(railGeo, woodMat);
    rail.position.set(0, deckY + 1.05, oz);
    rail.castShadow = true;
    group.add(rail);

    [-4.5, -2.2, 0, 2.2, 4.5].forEach((ox) => {
      const post = new THREE.Mesh(postGeo, woodMat);
      post.position.set(ox, deckY + 0.55, oz);
      post.castShadow = true;
      group.add(post);
    });
  });

  return group;
}

function buildWatchtowerRuin(
  x: number,
  y: number,
  z: number,
  textures: ProceduralTextureSet,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
): { group: THREE.Group; bannerMesh: THREE.Mesh } {
  const group = new THREE.Group();
  group.position.set(x, y - 0.5, z);

  const stoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.stoneMap,
      bumpMap: textures.stoneBumpMap,
      bumpScale: 0.24,
      roughness: 0.9,
      metalness: 0.04,
    }),
  );
  const darkStoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x5c5850,
      roughness: 0.94,
      metalness: 0.02,
    }),
  );
  const woodMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.woodMap,
      roughness: 0.85,
      metalness: 0.05,
    }),
  );
  const ironMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2d2c2b,
      roughness: 0.35,
      metalness: 0.82,
    }),
  );
  const emberMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xff6b22,
      emissive: 0xd9480f,
      emissiveIntensity: 1.6,
      roughness: 0.6,
    }),
  );
  const bannerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x9c2824,
      roughness: 0.78,
      metalness: 0.04,
      side: THREE.DoubleSide,
    }),
  );

  // 1. Stepped masonry foundation plinth
  const plinth = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(3.8, 4.4, 2.2, 8)),
    stoneMat,
  );
  plinth.position.y = 1.1;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  group.add(plinth);

  // 2. Main tapered stone keep shaft
  const shaft = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(2.9, 3.45, 9.8, 8)),
    stoneMat,
  );
  shaft.position.y = 6.9;
  shaft.castShadow = true;
  shaft.receiveShadow = true;
  group.add(shaft);

  // 3. Four corner stone buttresses
  const buttGeo = trackGeo(new THREE.BoxGeometry(0.95, 5.4, 1.3));
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const butt = new THREE.Mesh(buttGeo, stoneMat);
    butt.position.set(Math.cos(a) * 3.3, 3.6, Math.sin(a) * 3.3);
    butt.rotation.y = -a;
    butt.castShadow = true;
    group.add(butt);
  }

  // 4. Recessed doorway framed by solid stone jambs & timber lintel
  const jambGeo = trackGeo(new THREE.BoxGeometry(0.45, 2.6, 0.85));
  [-0.95, 0.95].forEach((ox) => {
    const jamb = new THREE.Mesh(jambGeo, stoneMat);
    jamb.position.set(ox, 2.9, 3.35);
    group.add(jamb);
  });
  const lintel = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.5, 0.4, 0.95)),
    woodMat,
  );
  lintel.position.set(0, 4.35, 3.35);
  group.add(lintel);
  const doorRecess = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.5, 2.5, 0.45)),
    darkStoneMat,
  );
  doorRecess.position.set(0, 2.9, 3.15);
  group.add(doorRecess);

  // 5. Overhanging stone parapet ring
  const parapet = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(3.4, 3.05, 1.15, 8)),
    stoneMat,
  );
  parapet.position.y = 12.1;
  parapet.castShadow = true;
  group.add(parapet);

  // 6. Crenellations (merlons with 2 crumbled gaps for ruin character)
  const merlonGeo = trackGeo(new THREE.BoxGeometry(1.15, 1.25, 0.65));
  for (let i = 0; i < 8; i++) {
    if (i === 2 || i === 5) continue; // weathered ruin gap
    const a = (i * Math.PI) / 4;
    const merlon = new THREE.Mesh(merlonGeo, stoneMat);
    merlon.position.set(Math.cos(a) * 3.0, 13.25, Math.sin(a) * 3.0);
    merlon.rotation.y = -a + Math.PI / 2;
    merlon.castShadow = true;
    group.add(merlon);
  }

  // 7. Timber lookout platform & low crumbled curtain wall wing
  const roofFloor = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(2.75, 2.75, 0.25, 8)),
    woodMat,
  );
  roofFloor.position.y = 12.65;
  group.add(roofFloor);

  const ruinWall = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(6.4, 3.2, 1.1)),
    stoneMat,
  );
  ruinWall.position.set(5.4, 1.8, 0.4);
  ruinWall.rotation.y = -0.22;
  ruinWall.castShadow = true;
  ruinWall.receiveShadow = true;
  group.add(ruinWall);

  // 8. Signal Brazier with glowing embers
  const brazier = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.65, 0.35, 0.6, 8)),
    ironMat,
  );
  brazier.position.set(-0.9, 13.2, 0.8);
  group.add(brazier);
  const embers = new THREE.Mesh(
    trackGeo(new THREE.DodecahedronGeometry(0.45, 0)),
    emberMat,
  );
  embers.position.set(-0.9, 13.5, 0.8);
  group.add(embers);

  // 9. Tall Watchtower Banner Pole & Fluttering Pennant
  const pole = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.08, 0.1, 5.2, 6)),
    woodMat,
  );
  pole.position.set(1.1, 15.2, -0.4);
  pole.castShadow = true;
  group.add(pole);

  const bannerGeo = trackGeo(new THREE.PlaneGeometry(2.3, 1.15));
  bannerGeo.translate(1.15, 0, 0); // pivot on pole
  const bannerMesh = new THREE.Mesh(bannerGeo, bannerMat);
  bannerMesh.position.set(1.1, 17.0, -0.4);
  group.add(bannerMesh);

  return { group, bannerMesh };
}

function buildForestGroves(
  scene: THREE.Scene,
  rand: () => number,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
): void {
  interface TreeSpot {
    x: number;
    y: number;
    z: number;
    scale: number;
    rot: number;
    tint: number;
  }

  const pines: TreeSpot[] = [];
  const oaks: TreeSpot[] = [];

  // Populate named tactical forest cover zones (spaced so regiments remain readable inside)
  for (const zone of FOREST_ZONES) {
    const treeCount = Math.round(zone.radius * 2.1);
    for (let i = 0; i < treeCount; i++) {
      const goldenAng = i * 2.399963 + zone.x * 0.3;
      const radialFrac = Math.sqrt((i + 0.6) / treeCount);
      const r = radialFrac * (zone.radius - 0.9);
      const tx = zone.x + Math.cos(goldenAng) * r + (rand() - 0.5) * 0.8;
      const tz = zone.z + Math.sin(goldenAng) * r + (rand() - 0.5) * 0.8;
      if (isDeepWaterAt(tx, tz)) continue;
      if (Math.abs(tx - riverCenterX(tz)) < riverHalfWidth(tz) + 1.6) continue;
      if (Math.abs(tx - roadCenterX(tz)) < 3.4) continue;
      const spot: TreeSpot = {
        x: tx,
        y: groundHeightAt(tx, tz),
        z: tz,
        scale: 0.92 + rand() * 0.34,
        rot: rand() * Math.PI * 2,
        tint: rand(),
      };
      if (rand() < 0.58) pines.push(spot);
      else oaks.push(spot);
    }
  }

  for (let i = 0; i < 320; i++) {
    const x = (rand() - 0.5) * (WORLD_HALF_X * 1.85);
    const z = (rand() - 0.5) * (WORLD_HALF_Z * 1.85);

    // Keep playable battlefield open outside tactical forest zones & far flank edges
    const insidePlayable =
      Math.abs(x) < PLAYABLE_HALF_X + 1.5 && Math.abs(z) < PLAYABLE_HALF_Z + 1.5;
    if (insidePlayable) {
      const isFlankEdge = Math.abs(x) > PLAYABLE_HALF_X - 4.5 && Math.abs(z) > 6;
      if (!isFlankEdge) continue;
    }

    // Keep clear of river, cart road, and watchtower footprint
    if (isDeepWaterAt(x, z)) continue;
    if (Math.abs(x - riverCenterX(z)) < riverHalfWidth(z) + 2.2) continue;
    if (Math.abs(x - roadCenterX(z)) < 4.5 && z > -38 && z < 36) continue;
    if (Math.hypot(x + 12, z + 35) < 9.5) continue;
    if (Math.hypot(x, z - 31) < 11) continue; // southern camp clearing

    const y = groundHeightAt(x, z);
    const spot: TreeSpot = {
      x,
      y,
      z,
      scale: 0.85 + rand() * 0.48,
      rot: rand() * Math.PI * 2,
      tint: rand(),
    };
    if (rand() < 0.72) pines.push(spot);
    else oaks.push(spot);
  }

  const dummy = new THREE.Object3D();
  const col = new THREE.Color();

  // Pine trees: composite 4-part InstancedMesh (trunk + 3 tiered conical foliage crowns)
  if (pines.length > 0) {
    const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.34, 2.2, 6));
    trunkGeo.translate(0, 1.1, 0);
    const tier1Geo = trackGeo(new THREE.ConeGeometry(1.9, 3.2, 7));
    tier1Geo.translate(0, 3.1, 0);
    const tier2Geo = trackGeo(new THREE.ConeGeometry(1.45, 2.8, 7));
    tier2Geo.translate(0, 4.7, 0);
    const tier3Geo = trackGeo(new THREE.ConeGeometry(0.95, 2.2, 7));
    tier3Geo.translate(0, 6.0, 0);

    const trunkMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x422d1c,
        roughness: 0.96,
        metalness: 0.0,
        envMapIntensity: 0.15,
      }),
    );
    const leafMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.92,
        metalness: 0.0,
        envMapIntensity: 0.16,
      }),
    );

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, pines.length);
    const t1 = new THREE.InstancedMesh(tier1Geo, leafMat, pines.length);
    const t2 = new THREE.InstancedMesh(tier2Geo, leafMat, pines.length);
    const t3 = new THREE.InstancedMesh(tier3Geo, leafMat, pines.length);

    pines.forEach((p, idx) => {
      dummy.position.set(p.x, p.y - 0.15, p.z);
      dummy.rotation.set(0, p.rot, 0);
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      trunks.setMatrixAt(idx, dummy.matrix);
      t1.setMatrixAt(idx, dummy.matrix);
      t2.setMatrixAt(idx, dummy.matrix);
      t3.setMatrixAt(idx, dummy.matrix);

      // Deep realistic alpine spruce & pine greens
      col.setHSL(0.32 + (p.tint - 0.5) * 0.05, 0.36, 0.095 + p.tint * 0.045);
      t1.setColorAt(idx, col);
      col.offsetHSL(0.008, 0.02, 0.022);
      t2.setColorAt(idx, col);
      col.offsetHSL(0.008, 0.02, 0.022);
      t3.setColorAt(idx, col);
    });

    [trunks, t1, t2, t3].forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.castShadow = true;
      m.receiveShadow = true;
      m.computeBoundingSphere();
      scene.add(m);
    });
  }

  // Broadleaf Oak trees: composite 3-part InstancedMesh (trunk + dual organic canopy puffs)
  if (oaks.length > 0) {
    const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.42, 2.6, 6));
    trunkGeo.translate(0, 1.3, 0);
    const canopyMainGeo = trackGeo(new THREE.DodecahedronGeometry(2.05, 1));
    canopyMainGeo.scale(1.15, 0.85, 1.05);
    canopyMainGeo.translate(0, 3.8, 0);
    const canopySideGeo = trackGeo(new THREE.DodecahedronGeometry(1.45, 0));
    canopySideGeo.translate(1.1, 3.2, 0.6);

    const trunkMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x473321,
        roughness: 0.95,
        envMapIntensity: 0.15,
      }),
    );
    const oakLeafMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.9,
        envMapIntensity: 0.18,
      }),
    );

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, oaks.length);
    const c1 = new THREE.InstancedMesh(canopyMainGeo, oakLeafMat, oaks.length);
    const c2 = new THREE.InstancedMesh(canopySideGeo, oakLeafMat, oaks.length);

    oaks.forEach((o, idx) => {
      dummy.position.set(o.x, o.y - 0.15, o.z);
      dummy.rotation.set(0, o.rot, 0);
      dummy.scale.setScalar(o.scale);
      dummy.updateMatrix();
      trunks.setMatrixAt(idx, dummy.matrix);
      c1.setMatrixAt(idx, dummy.matrix);
      c2.setMatrixAt(idx, dummy.matrix);

      // Deep realistic European oak olive & warm late-summer canopy
      col.setHSL(0.23 + (o.tint - 0.5) * 0.08, 0.36, 0.14 + o.tint * 0.055);
      c1.setColorAt(idx, col);
      col.offsetHSL(-0.02, 0.04, 0.025);
      c2.setColorAt(idx, col);
    });

    [trunks, c1, c2].forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.castShadow = true;
      m.receiveShadow = true;
      m.computeBoundingSphere();
      scene.add(m);
    });
  }
}

function buildRockOutcrops(
  scene: THREE.Scene,
  rand: () => number,
  textures: ProceduralTextureSet,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
): void {
  const rockGeo = trackGeo(new THREE.DodecahedronGeometry(1.15, 0));
  const rockMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      bumpMap: textures.stoneBumpMap,
      bumpScale: 0.25,
      roughness: 0.95,
      metalness: 0.02,
      envMapIntensity: 0.16,
      flatShading: true,
    }),
  );

  const rocks: Array<{
    x: number;
    y: number;
    z: number;
    sx: number;
    sy: number;
    sz: number;
    rx: number;
    ry: number;
    shade: number;
  }> = [];

  for (let i = 0; i < 110; i++) {
    const x = (rand() - 0.5) * (WORLD_HALF_X * 1.75);
    const z = (rand() - 0.5) * (WORLD_HALF_Z * 1.75);
    // Keep playable valley clear except scattered low boulders along stream & ridges
    const inCenter = Math.abs(x) < 28 && Math.abs(z) < 22;
    const nearStream = Math.abs(x - riverCenterX(z)) < riverHalfWidth(z) + 3.2;
    if (inCenter && !nearStream) continue;

    const y = groundHeightAt(x, z);
    const baseScale = nearStream ? 0.45 + rand() * 0.65 : 0.9 + rand() * 1.9;
    rocks.push({
      x,
      y: y - baseScale * 0.25,
      z,
      sx: baseScale * (0.85 + rand() * 0.5),
      sy: baseScale * (0.55 + rand() * 0.45),
      sz: baseScale * (0.85 + rand() * 0.5),
      rx: rand() * 0.5,
      ry: rand() * Math.PI * 2,
      shade: 0.19 + rand() * 0.11,
    });
  }

  const inst = new THREE.InstancedMesh(rockGeo, rockMat, rocks.length);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();

  rocks.forEach((r, idx) => {
    dummy.position.set(r.x, r.y, r.z);
    dummy.rotation.set(r.rx, r.ry, 0);
    dummy.scale.set(r.sx, r.sy, r.sz);
    dummy.updateMatrix();
    inst.setMatrixAt(idx, dummy.matrix);
    // Weathered mossy granite grey-brown
    col.setRGB(r.shade * 0.96, r.shade * 0.98, r.shade * 0.9);
    inst.setColorAt(idx, col);
  });
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  inst.castShadow = true;
  inst.receiveShadow = true;
  inst.computeBoundingSphere();
  scene.add(inst);
}

function buildMeadowTufts(
  scene: THREE.Scene,
  rand: () => number,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
): void {
  const tuftGeo = trackGeo(new THREE.ConeGeometry(0.28, 0.65, 5));
  tuftGeo.translate(0, 0.3, 0);
  const tuftMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.94,
      metalness: 0,
      envMapIntensity: 0.12,
    }),
  );

  const spots: Array<{ x: number; y: number; z: number; s: number; rot: number; isReed: boolean }> = [];
  for (let i = 0; i < 240; i++) {
    const x = (rand() - 0.5) * 92;
    const z = (rand() - 0.5) * 74;
    if (isDeepWaterAt(x, z)) continue;
    if (Math.abs(x - roadCenterX(z)) < 3.2) continue;
    const nearStream = Math.abs(x - riverCenterX(z)) < riverHalfWidth(z) + 2.4;
    const y = groundHeightAt(x, z);
    if (y > 6.5) continue;
    spots.push({
      x,
      y,
      z,
      s: nearStream ? 0.9 + rand() * 0.7 : 0.45 + rand() * 0.45,
      rot: rand() * Math.PI * 2,
      isReed: nearStream,
    });
  }

  const inst = new THREE.InstancedMesh(tuftGeo, tuftMat, spots.length);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  spots.forEach((p, i) => {
    dummy.position.set(p.x, p.y - 0.05, p.z);
    dummy.rotation.set((rand() - 0.5) * 0.15, p.rot, (rand() - 0.5) * 0.15);
    dummy.scale.set(p.s, p.s * (p.isReed ? 1.65 : 0.9), p.s);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
    if (p.isReed) {
      col.setHSL(0.18 + rand() * 0.06, 0.32, 0.22 + rand() * 0.06);
    } else {
      col.setHSL(0.25 + rand() * 0.06, 0.34, 0.17 + rand() * 0.07);
    }
    inst.setColorAt(i, col);
  });
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  inst.computeBoundingSphere();
  scene.add(inst);
}

function buildSouthernCamp(
  scene: THREE.Scene,
  textures: ProceduralTextureSet,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
): THREE.Mesh[] {
  const banners: THREE.Mesh[] = [];
  const canvasMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd9cdb2,
      roughness: 0.88,
      metalness: 0.02,
    }),
  );
  const blueTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2a5188,
      roughness: 0.78,
      side: THREE.DoubleSide,
    }),
  );
  const woodMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.woodMap,
      roughness: 0.86,
    }),
  );

  // 3 composite command tents behind player deployment zone
  const tentSpots = [
    { x: -11, z: 31, rot: 0.35, scale: 1.15 },
    { x: -3, z: 33.5, rot: -0.1, scale: 1.0 },
    { x: 9, z: 31.5, rot: -0.42, scale: 1.05 },
  ];

  const tentBodyGeo = trackGeo(new THREE.CylinderGeometry(2.0, 2.35, 1.85, 6));
  const tentRoofGeo = trackGeo(new THREE.ConeGeometry(2.55, 1.9, 6));
  const poleGeo = trackGeo(new THREE.CylinderGeometry(0.06, 0.08, 4.6, 6));
  const pennantGeo = trackGeo(new THREE.PlaneGeometry(1.2, 0.55));
  pennantGeo.translate(0.6, 0, 0);
  const crateGeo = trackGeo(new THREE.BoxGeometry(0.85, 0.72, 0.85));

  tentSpots.forEach((spot) => {
    const g = new THREE.Group();
    const gy = groundHeightAt(spot.x, spot.z);
    g.position.set(spot.x, gy - 0.05, spot.z);
    g.rotation.y = spot.rot;
    g.scale.setScalar(spot.scale);

    const body = new THREE.Mesh(tentBodyGeo, canvasMat);
    body.position.y = 0.92;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    const roof = new THREE.Mesh(tentRoofGeo, blueTrimMat);
    roof.position.y = 2.75;
    roof.castShadow = true;
    g.add(roof);

    const pole = new THREE.Mesh(poleGeo, woodMat);
    pole.position.y = 2.3;
    g.add(pole);

    const pennant = new THREE.Mesh(pennantGeo, blueTrimMat);
    pennant.position.set(0, 4.35, 0);
    g.add(pennant);
    banners.push(pennant);

    // Supply crates clustered beside tent base
    const crate1 = new THREE.Mesh(crateGeo, woodMat);
    crate1.position.set(2.4, 0.36, 0.7);
    crate1.rotation.y = 0.25;
    crate1.castShadow = true;
    g.add(crate1);

    const crate2 = new THREE.Mesh(crateGeo, woodMat);
    crate2.scale.setScalar(0.82);
    crate2.position.set(2.7, 0.3, -0.35);
    crate2.rotation.y = -0.3;
    crate2.castShadow = true;
    g.add(crate2);

    scene.add(g);
  });

  // Low wooden pasture fence sections flanking the cart road
  const postGeo = trackGeo(new THREE.CylinderGeometry(0.08, 0.1, 1.25, 6));
  const railGeo = trackGeo(new THREE.BoxGeometry(0.09, 0.12, 3.6));
  const fenceZ = [25.5, 22.0, 18.5];
  fenceZ.forEach((fz) => {
    const rx = roadCenterX(fz) - 4.2;
    const fy = groundHeightAt(rx, fz);
    const post = new THREE.Mesh(postGeo, woodMat);
    post.position.set(rx, fy + 0.55, fz);
    post.castShadow = true;
    scene.add(post);

    if (fz > 19) {
      const rail = new THREE.Mesh(railGeo, woodMat);
      rail.position.set(rx, fy + 0.85, fz - 1.75);
      scene.add(rail);
    }
  });

  return banners;
}
