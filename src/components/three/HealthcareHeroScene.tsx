import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createGridTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#091E32';
  ctx.fillRect(0, 0, 512, 512);
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.16)';
  ctx.lineWidth = 2;
  const step = 64;
  for (let i = 0; i <= 512; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  return tex;
}

type CameraPreset = 'ecosystem' | 'dna' | 'hospital';

export function HealthcareHeroScene() {
  const mountRef = useRef<HTMLDivElement>(null);
  const presetRef = useRef<CameraPreset>('ecosystem');
  const [preset, setPreset] = useState<CameraPreset>('ecosystem');
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const reducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    presetRef.current = preset;
  }, [preset]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container || reducedMotion) return;

    const isSoftwareGl = detectSoftwareGl();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    const width = container.clientWidth || 720;
    const height = container.clientHeight || 480;
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#071A2B');
    scene.fog = new THREE.FogExp2('#071A2B', 0.032);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(6.5, 4.6, 8.2);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enablePan = false;
    controls.minDistance = 4.5;
    controls.maxDistance = 14;
    controls.maxPolarAngle = Math.PI / 2 - 0.08;
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;

    // 3-point warm/cool lighting rig
    const hemiLight = new THREE.HemisphereLight(0x7dd3fc, 0x0f172a, 0.9);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1e0, 2.2);
    keyLight.position.set(6, 10, 6);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.left = -8;
      keyLight.shadow.camera.right = 8;
      keyLight.shadow.camera.top = 8;
      keyLight.shadow.camera.bottom = -8;
      keyLight.shadow.bias = -0.0005;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x22d3ee, 1.1);
    rimLight.position.set(-7, 4, -6);
    scene.add(rimLight);

    // Ground disc with procedural grid texture
    const gridTex = createGridTexture();
    gridTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const groundGeo = new THREE.CircleGeometry(12, 48);
    const groundMat = new THREE.MeshStandardMaterial({
      map: gridTex,
      roughness: 0.8,
      metalness: 0.15,
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = !isSoftwareGl;
    scene.add(ground);

    // Contact shadow disc under central hub
    const shadowDisc = new THREE.Mesh(
      new THREE.CircleGeometry(3.2, 32),
      new THREE.MeshBasicMaterial({ color: 0x020617, transparent: true, opacity: 0.42, depthWrite: false })
    );
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.02;
    scene.add(shadowDisc);

    // Composite Hospital Architectural Core (5-part Group)
    const hospitalGroup = new THREE.Group();
    const whiteCeramic = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3, metalness: 0.08 });
    const tealGlass = new THREE.MeshPhysicalMaterial({
      color: 0x0d9488,
      roughness: 0.15,
      metalness: 0.1,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.88,
    });
    const blueMetal = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.25, metalness: 0.85 });

    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.5, 0.28, 32), blueMetal);
    plinth.position.y = 0.14;
    hospitalGroup.add(plinth);

    const mainTower = new THREE.Mesh(new THREE.BoxGeometry(2.0, 2.2, 1.5), whiteCeramic);
    mainTower.position.set(0, 1.38, 0);
    mainTower.castShadow = !isSoftwareGl;
    hospitalGroup.add(mainTower);

    const glassAtrium = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.1, 1.85), tealGlass);
    glassAtrium.position.set(0, 0.83, 0);
    hospitalGroup.add(glassAtrium);

    const helipadDeck = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 0.1, 24), blueMetal);
    helipadDeck.position.set(0, 2.53, 0);
    hospitalGroup.add(helipadDeck);

    // Composite Medical Cross Crest hovering above helipad
    const crossGroup = new THREE.Group();
    const crossMat = new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: 0x0891b2,
      emissiveIntensity: 0.45,
      roughness: 0.2,
      metalness: 0.7,
    });
    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.9, 0.2), crossMat);
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.28, 0.2), crossMat);
    crossGroup.add(crossV, crossH);
    crossGroup.position.set(0, 3.35, 0);
    hospitalGroup.add(crossGroup);
    scene.add(hospitalGroup);

    // Composite DNA Double Helix Column flanking right side
    const dnaGroup = new THREE.Group();
    dnaGroup.position.set(3.1, 0.4, -0.6);
    const strandMatA = new THREE.MeshStandardMaterial({ color: 0x22d3ee, roughness: 0.25, metalness: 0.6 });
    const strandMatB = new THREE.MeshStandardMaterial({ color: 0x10b981, roughness: 0.25, metalness: 0.6 });
    const rungMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.4, metalness: 0.4 });
    const sphereGeo = new THREE.SphereGeometry(0.11, 12, 12);
    const rungGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.9, 8);

    for (let i = 0; i < 14; i++) {
      const angle = i * 0.52;
      const y = i * 0.22;
      const x1 = Math.cos(angle) * 0.45;
      const z1 = Math.sin(angle) * 0.45;
      const nodeA = new THREE.Mesh(sphereGeo, strandMatA);
      nodeA.position.set(x1, y, z1);
      const nodeB = new THREE.Mesh(sphereGeo, strandMatB);
      nodeB.position.set(-x1, y, -z1);
      const rung = new THREE.Mesh(rungGeo, rungMat);
      rung.position.set(0, y, 0);
      rung.rotation.z = Math.PI / 2;
      rung.rotation.y = -angle;
      dnaGroup.add(nodeA, nodeB, rung);
    }
    scene.add(dnaGroup);

    // 6 Orbiting Healthcare Ecosystem Nodes + Tube Pathways
    const nodeColors = [0x2563eb, 0x0d9488, 0x10b981, 0x22d3ee, 0xf59e0b, 0xef4444];
    const orbitGroup = new THREE.Group();
    const orbitRadius = 4.1;
    nodeColors.forEach((col, i) => {
      const theta = (i / nodeColors.length) * Math.PI * 2;
      const nx = Math.cos(theta) * orbitRadius;
      const nz = Math.sin(theta) * orbitRadius;
      const ny = 0.85 + (i % 2) * 0.45;

      // Composite 3-part satellite node
      const pod = new THREE.Group();
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.38, 0.18, 16),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.7 })
      );
      const core = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.24, 1),
        new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.35, roughness: 0.2, metalness: 0.6 })
      );
      core.position.y = 0.26;
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.34, 0.025, 8, 24),
        new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.2, metalness: 0.85 })
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.26;
      pod.add(base, core, ring);
      pod.position.set(nx, ny, nz);
      orbitGroup.add(pod);

      // Curved TubeGeometry link to central hospital core
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(0, 1.1, 0),
        new THREE.Vector3(nx * 0.5, ny + 0.7, nz * 0.5),
        new THREE.Vector3(nx, ny, nz)
      );
      const tubeGeo = new THREE.TubeGeometry(curve, 20, 0.02, 6, false);
      const tubeMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.55 });
      orbitGroup.add(new THREE.Mesh(tubeGeo, tubeMat));
    });
    scene.add(orbitGroup);

    const targetCamPos = new THREE.Vector3(6.5, 4.6, 8.2);
    const targetLook = new THREE.Vector3(0, 1.3, 0);
    const currentLook = new THREE.Vector3(0, 1.3, 0);

    let frameId = 0;
    let disposed = false;
    const startTimeMs = performance.now();
    let prevTimeMs = startTimeMs;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const onControlsStart = () => {
      presetRef.current = 'ecosystem';
    };
    controls.addEventListener('start', onControlsStart);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    function tick() {
      if (disposed) return;
      const nowMs = performance.now();
      const dt = Math.min((nowMs - prevTimeMs) * 0.001, 0.1);
      prevTimeMs = nowMs;
      const elapsed = (nowMs - startTimeMs) * 0.001;

      crossGroup.rotation.y = elapsed * 0.8;
      crossGroup.position.y = 3.3 + Math.sin(elapsed * 2) * 0.1;
      dnaGroup.rotation.y = elapsed * 0.45;
      orbitGroup.rotation.y = elapsed * 0.12;

      if (presetRef.current === 'dna') {
        targetCamPos.set(5.4, 2.6, 3.2);
        targetLook.set(2.8, 1.8, -0.5);
      } else if (presetRef.current === 'hospital') {
        targetCamPos.set(3.8, 2.8, 4.4);
        targetLook.set(0, 1.6, 0);
      } else {
        targetCamPos.set(6.5, 4.6, 8.2);
        targetLook.set(0, 1.3, 0);
      }

      if (presetRef.current !== 'ecosystem') {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, targetCamPos.x, 4, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, targetCamPos.y, 4, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, targetCamPos.z, 4, dt);
      }
      currentLook.lerp(targetLook, 1 - Math.exp(-4 * dt));
      controls.target.copy(currentLook);
      controls.update();

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || 720;
      const h = container.clientHeight || 480;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      controls.removeEventListener('start', onControlsStart);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      controls.dispose();
      gridTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [reducedMotion]);

  if (reducedMotion || webglUnavailable) {
    return (
      <div
        data-testid="hero-3d-fallback"
        className="w-full h-[440px] lg:h-[520px] rounded-2xl bg-[#071A2B] border border-slate-800 flex flex-col items-center justify-center p-8 text-center text-white"
      >
        <div className="w-20 h-20 rounded-2xl bg-[#0D9488]/20 border border-[#22D3EE]/40 flex items-center justify-center mb-4">
          <span className="text-3xl font-bold text-[#22D3EE]">+</span>
        </div>
        <h3 className="text-lg font-semibold">Bharat HealthConnect Network Core</h3>
        <p className="mt-2 max-w-sm text-sm text-slate-300">
          Interactive 3D view paused for reduced motion or non-WebGL browser environment. All clinical services remain fully accessible.
        </p>
      </div>
    );
  }

  return (
    <div className="relative w-full h-[440px] lg:h-[520px] rounded-2xl overflow-hidden bg-[#071A2B] border border-slate-800/80 shadow-xl">
      <div ref={mountRef} data-testid="hero-3d-canvas" className="w-full h-full" />

      <div className="absolute top-4 left-4 pointer-events-none">
        <span className="text-xs font-medium text-cyan-200/90 tracking-wide">
          Interactive 3D Healthcare Ecosystem · Drag to Orbit
        </span>
      </div>

      {/* Collapsible bottom control dock */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex flex-col items-center z-10">
        <button
          type="button"
          onClick={() => setDockCollapsed((c) => !c)}
          className="px-3 py-1 text-[11px] font-medium text-slate-200 bg-[#071A2B]/90 border border-slate-700 rounded-t-lg hover:text-white transition-colors"
        >
          {dockCollapsed ? 'Show 3D View Controls' : 'Hide Controls'}
        </button>
        {!dockCollapsed && (
          <div className="flex items-center gap-1 p-1.5 bg-[#071A2B]/95 border border-slate-700 rounded-xl shadow-lg">
            {(
              [
                { id: 'ecosystem', label: 'Ecosystem Orbit' },
                { id: 'hospital', label: 'Hospital Core' },
                { id: 'dna', label: 'Genomics Strand' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setPreset(item.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                  preset === item.id
                    ? 'bg-[#2563EB] text-white'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
