import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { HospitalBed } from '../../types/healthcare';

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

const BED_COLORS: Record<HospitalBed['status'], number> = {
  available: 0x10b981,
  occupied: 0x2563eb,
  reserved: 0xf59e0b,
  cleaning: 0x22d3ee,
  maintenance: 0x64748b,
};

interface Props {
  beds: HospitalBed[];
  selectedBedId: string | null;
  onSelectBed: (bedId: string) => void;
}

export function WardBed3DScene({ beds, selectedBedId, onSelectBed }: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const bedsRef = useRef(beds);
  const selectedRef = useRef(selectedBedId);
  const onSelectRef = useRef(onSelectBed);
  const renderRequestRef = useRef<() => void>(() => {});
  const syncMeshesRef = useRef<() => void>(() => {});

  useEffect(() => {
    bedsRef.current = beds;
    selectedRef.current = selectedBedId;
    onSelectRef.current = onSelectBed;
    syncMeshesRef.current();
    renderRequestRef.current();
  }, [beds, selectedBedId, onSelectBed]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: !isSoftwareGl });
    } catch {
      return;
    }

    const width = container.clientWidth || 700;
    const height = container.clientHeight || 340;
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0B1E33');

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 80);
    camera.position.set(11, 10, 12);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = false;
    controls.maxPolarAngle = Math.PI / 2 - 0.1;
    controls.target.set(0, 0, 0);

    scene.add(
      new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 1.0),
      (() => {
        const l = new THREE.DirectionalLight(0xfff7ed, 1.8);
        l.position.set(8, 14, 10);
        return l;
      })()
    );

    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(20, 0.16, 13),
      new THREE.MeshStandardMaterial({ color: 0x132a42, roughness: 0.85, metalness: 0.1 })
    );
    floor.position.y = -0.08;
    scene.add(floor);

    const interactables: THREE.Object3D[] = [];
    const mattressById = new Map<string, THREE.MeshStandardMaterial>();
    const frameById = new Map<string, THREE.MeshStandardMaterial>();

    const frameGeo = new THREE.BoxGeometry(1.4, 0.18, 2.2);
    const mattressGeo = new THREE.BoxGeometry(1.26, 0.22, 2.04);
    const headboardGeo = new THREE.BoxGeometry(1.4, 0.65, 0.14);
    const poleGeo = new THREE.CylinderGeometry(0.03, 0.03, 1.1, 8);

    const cols = 6;
    const spacingX = 2.7;
    const spacingZ = 3.1;

    bedsRef.current.forEach((bed, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = (col - (cols - 1) / 2) * spacingX;
      const z = (row - 1.5) * spacingZ;

      const group = new THREE.Group();
      group.position.set(x, 0, z);

      const frameMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.35, metalness: 0.7 });
      const matMat = new THREE.MeshStandardMaterial({
        color: BED_COLORS[bed.status],
        roughness: 0.45,
        metalness: 0.1,
      });

      const frame = new THREE.Mesh(frameGeo, frameMat);
      frame.position.y = 0.22;
      frame.userData.bedId = bed.id;

      const mattress = new THREE.Mesh(mattressGeo, matMat);
      mattress.position.y = 0.42;
      mattress.userData.bedId = bed.id;

      const headboard = new THREE.Mesh(headboardGeo, frameMat);
      headboard.position.set(0, 0.45, -1.03);
      headboard.userData.bedId = bed.id;

      const pole = new THREE.Mesh(poleGeo, frameMat);
      pole.position.set(0.75, 0.55, -0.85);

      group.add(frame, mattress, headboard, pole);
      scene.add(group);
      interactables.push(mattress, frame, headboard);
      mattressById.set(bed.id, matMat);
      frameById.set(bed.id, frameMat);
    });

    syncMeshesRef.current = () => {
      for (const bed of bedsRef.current) {
        const m = mattressById.get(bed.id);
        const f = frameById.get(bed.id);
        if (m) m.color.setHex(BED_COLORS[bed.status]);
        if (f) f.emissive.setHex(bed.id === selectedRef.current ? 0x22d3ee : 0x000000);
      }
    };

    let renderBusy = false;
    let renderDirty = false;
    let frameId = 0;
    let disposed = false;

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

    function requestRender() {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        controls.update();
        renderer.render(scene, camera);
        const done = () => {
          renderBusy = false;
          if (renderDirty) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }
    renderRequestRef.current = requestRender;

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const onPointerDown = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(interactables, false);
      if (hits.length > 0 && hits[0].object.userData.bedId) {
        onSelectRef.current(String(hits[0].object.userData.bedId));
      }
    };

    controls.addEventListener('change', requestRender);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || 700;
      const h = container.clientHeight || 340;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    window.addEventListener('resize', onResize);

    syncMeshesRef.current();
    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      controls.removeEventListener('change', requestRender);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      controls.dispose();
      frameGeo.dispose();
      mattressGeo.dispose();
      headboardGeo.dispose();
      poleGeo.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div className="relative w-full h-[340px] rounded-xl overflow-hidden bg-[#0B1E33] border border-slate-200 dark:border-slate-800">
      <div ref={mountRef} data-testid="ward-3d-canvas" className="w-full h-full cursor-pointer" />
      <div className="absolute bottom-3 left-3 flex flex-wrap items-center gap-3 px-3 py-1.5 rounded-lg bg-[#071A2B]/90 text-xs text-slate-200 border border-slate-700">
        <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#10B981]" /> Available</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#2563EB]" /> Occupied</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#F59E0B]" /> Reserved</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#22D3EE]" /> Cleaning</span>
        <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#64748B]" /> Maintenance</span>
      </div>
    </div>
  );
}
