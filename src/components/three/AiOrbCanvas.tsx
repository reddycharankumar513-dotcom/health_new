import { useEffect, useRef } from 'react';
import * as THREE from 'three';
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

export function AiOrbCanvas({ active = false }: { active?: boolean }) {
  const mountRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef(active);
  const reducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container || reducedMotion) return;

    const isSoftwareGl = detectSoftwareGl();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: !isSoftwareGl, alpha: true });
    } catch {
      return;
    }

    const size = container.clientWidth || 160;
    renderer.setSize(size, size);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 30);
    camera.position.set(0, 0, 4.2);

    const key = new THREE.DirectionalLight(0xffffff, 1.8);
    key.position.set(3, 4, 4);
    scene.add(key, new THREE.HemisphereLight(0x22d3ee, 0x071a2b, 0.9));

    // Composite 4-part AI Core Group
    const orbGroup = new THREE.Group();
    const coreMat = new THREE.MeshPhysicalMaterial({
      color: 0x0d9488,
      emissive: 0x2563eb,
      emissiveIntensity: 0.45,
      roughness: 0.15,
      metalness: 0.75,
      clearcoat: 1,
    });
    const innerCore = new THREE.Mesh(new THREE.IcosahedronGeometry(0.85, 1), coreMat);
    const ringMat = new THREE.MeshStandardMaterial({ color: 0x22d3ee, roughness: 0.2, metalness: 0.9 });
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.035, 10, 40), ringMat);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(1.36, 0.025, 10, 40), ringMat);
    ring2.rotation.x = Math.PI / 3;
    const ring3 = new THREE.Mesh(new THREE.TorusGeometry(1.52, 0.02, 10, 40), ringMat);
    ring3.rotation.y = Math.PI / 3;

    orbGroup.add(innerCore, ring1, ring2, ring3);
    scene.add(orbGroup);

    let frameId = 0;
    let disposed = false;
    const startTimeMs = performance.now();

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

    function tick() {
      if (disposed) return;
      const t = (performance.now() - startTimeMs) * 0.001;
      const speed = activeRef.current ? 1.9 : 0.7;
      innerCore.rotation.y = t * speed * 0.6;
      ring1.rotation.z = t * speed * 0.8;
      ring2.rotation.y = -t * speed * 0.7;
      ring3.rotation.x = t * speed * 0.5;
      const s = activeRef.current ? 1 + Math.sin(t * 6) * 0.05 : 1;
      innerCore.scale.set(s, s, s);

      renderer.render(scene, camera);
      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [reducedMotion]);

  if (reducedMotion) {
    return (
      <div className="w-36 h-36 rounded-full bg-gradient-to-br from-[#2563EB] to-[#0D9488] flex items-center justify-center text-white font-semibold text-sm">
        AI Core
      </div>
    );
  }

  return <div ref={mountRef} data-testid="ai-orb-canvas" className="w-36 h-36 mx-auto" />;
}
