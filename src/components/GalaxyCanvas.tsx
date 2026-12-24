import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { CycleData } from '../types/schema';
import type { ThemeMode } from '../lib/theme';
import { buildGalaxyStarfield } from '../lib/galaxyMath';

interface GalaxyCanvasProps {
  cycle: CycleData;
  today: string;
  burstTrigger: number;
  theme: ThemeMode;
  onAfterRender?: (canvas: HTMLCanvasElement) => void;
}

const VERTEX_SHADER = `
  attribute float aSize;
  attribute float aPhase;
  attribute float aAlpha;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uMotion;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vColor = color;
    float pulse = 1.0;
    if (aPhase > 0.0 && uMotion > 0.5) {
      pulse = 0.84 + 0.28 * sin(uTime * 2.2 + aPhase);
    }
    vAlpha = aAlpha * (aPhase > 0.0 ? (0.85 + 0.15 * pulse) : 1.0);
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    float dist = max(1.2, -mvPosition.z);
    gl_PointSize = clamp(aSize * pulse * uPixelRatio * (18.0 / dist), 1.2, 64.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const FRAGMENT_SHADER = `
  uniform float uTheme;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 centered = gl_PointCoord - vec2(0.5);
    float d = length(centered);
    if (d > 0.5) discard;
    float coreDark = exp(-d * d * 24.0);
    float haloDark = pow(max(0.0, 1.0 - d * 2.0), 2.4);
    float strengthDark = min(1.0, coreDark * 0.95 + haloDark * 0.65);

    // Slightly tighter falloff in light mode keeps ink particles crisp under NormalBlending.
    float coreLight = exp(-d * d * 32.0);
    float haloLight = pow(max(0.0, 1.0 - d * 2.0), 2.9);
    float strengthLight = min(1.0, coreLight * 0.95 + haloLight * 0.45);

    float strength = mix(strengthDark, strengthLight, uTheme);
    gl_FragColor = vec4(vColor, strength * vAlpha);
  }
`;

const BURST_VERTEX = `
  attribute vec3 aVelocity;
  attribute float aSize;
  uniform float uProgress;
  uniform float uPixelRatio;
  varying float vFade;

  void main() {
    float ease = 1.0 - pow(1.0 - uProgress, 3.0);
    vec3 displaced = position + aVelocity * ease;
    vFade = (1.0 - uProgress) * smoothstep(0.0, 0.08, uProgress);
    vec4 mvPosition = modelViewMatrix * vec4(displaced, 1.0);
    float dist = max(1.5, -mvPosition.z);
    gl_PointSize = clamp(aSize * uPixelRatio * (20.0 / dist), 1.5, 42.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const BURST_FRAGMENT = `
  uniform float uTheme;
  varying float vFade;

  void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    if (d > 0.5) discard;
    float glow = pow(max(0.0, 1.0 - d * 2.0), 2.1);
    vec3 tint = mix(vec3(0.96, 0.96, 0.98), vec3(0.06, 0.06, 0.08), uTheme);
    gl_FragColor = vec4(tint, glow * vFade * 0.95);
  }
`;

interface GalaxySceneHandles {
  renderer: THREE.WebGLRenderer;
  points: THREE.Points;
  material: THREE.ShaderMaterial;
  burstMaterial: THREE.ShaderMaterial;
  burstStartRef: { value: number };
  clock: THREE.Clock;
}

export function GalaxyCanvas({
  cycle,
  today,
  burstTrigger,
  theme,
  onAfterRender,
}: GalaxyCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const handlesRef = useRef<GalaxySceneHandles | null>(null);
  const onAfterRenderRef = useRef(onAfterRender);
  const themeRef = useRef(theme);
  const [webglFailed, setWebglFailed] = useState(false);

  onAfterRenderRef.current = onAfterRender;
  themeRef.current = theme;

  const starData = useMemo(
    () => buildGalaxyStarfield(cycle, today, theme),
    [cycle, today, theme]
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reducedMotion = motionQuery.matches;
    const isLight = themeRef.current === 'light';

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setClearColor(isLight ? 0xf5f5f7 : 0x060607, 1);
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      52,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.1,
      120
    );
    camera.position.set(0, 6.2, 11.4);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = 4.5;
    controls.maxDistance = 22;
    controls.autoRotate = !reducedMotion;
    controls.autoRotateSpeed = 0.35;
    controls.target.set(0, -0.25, 0);
    controls.update();

    const geometry = new THREE.BufferGeometry();
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: isLight ? THREE.NormalBlending : THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: dpr },
        uMotion: { value: reducedMotion ? 0 : 1 },
        uTheme: { value: isLight ? 1 : 0 },
      },
    });
    const points = new THREE.Points(geometry, material);
    scene.add(points);

    // Transient burst points expanding outward when a trace or audit is saved.
    const burstCount = 72;
    const burstPos = new Float32Array(burstCount * 3);
    const burstVel = new Float32Array(burstCount * 3);
    const burstSizes = new Float32Array(burstCount);
    for (let i = 0; i < burstCount; i++) {
      const angle = (i / burstCount) * Math.PI * 2 + (i % 3) * 0.4;
      const speed = 1.8 + ((i * 37) % 100) / 19;
      burstPos[i * 3] = Math.cos(angle) * 0.25;
      burstPos[i * 3 + 1] = (((i * 13) % 20) - 10) * 0.03;
      burstPos[i * 3 + 2] = Math.sin(angle) * 0.25;
      burstVel[i * 3] = Math.cos(angle) * speed;
      burstVel[i * 3 + 1] = (((i * 29) % 20) - 10) * 0.08;
      burstVel[i * 3 + 2] = Math.sin(angle) * speed;
      burstSizes[i] = 2.6 + (i % 5) * 0.7;
    }
    const burstGeo = new THREE.BufferGeometry();
    burstGeo.setAttribute('position', new THREE.BufferAttribute(burstPos, 3));
    burstGeo.setAttribute('aVelocity', new THREE.BufferAttribute(burstVel, 3));
    burstGeo.setAttribute('aSize', new THREE.BufferAttribute(burstSizes, 1));
    const burstMaterial = new THREE.ShaderMaterial({
      vertexShader: BURST_VERTEX,
      fragmentShader: BURST_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: isLight ? THREE.NormalBlending : THREE.AdditiveBlending,
      uniforms: {
        uProgress: { value: 1 },
        uPixelRatio: { value: dpr },
        uTheme: { value: isLight ? 1 : 0 },
      },
    });
    const burstPoints = new THREE.Points(burstGeo, burstMaterial);
    scene.add(burstPoints);

    const clock = new THREE.Clock();
    const burstStartRef = { value: -10 };
    handlesRef.current = {
      renderer,
      points,
      material,
      burstMaterial,
      burstStartRef,
      clock,
    };

    const onResize = () => {
      if (!container) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(nextDpr);
      renderer.setSize(w, h);
      material.uniforms.uPixelRatio.value = nextDpr;
      burstMaterial.uniforms.uPixelRatio.value = nextDpr;
    };

    const onMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
      controls.autoRotate = !reducedMotion;
      material.uniforms.uMotion.value = reducedMotion ? 0 : 1;
    };

    window.addEventListener('resize', onResize);
    motionQuery.addEventListener('change', onMotionChange);

    let rafId = 0;
    const animate = () => {
      rafId = window.requestAnimationFrame(animate);
      const elapsed = clock.getElapsedTime();
      material.uniforms.uTime.value = elapsed;

      if (burstStartRef.value >= 0) {
        const dt = elapsed - burstStartRef.value;
        const duration = reducedMotion ? 0.01 : 1.45;
        const p = Math.min(1, dt / duration);
        burstMaterial.uniforms.uProgress.value = p;
        if (p >= 1) burstStartRef.value = -10;
      }

      controls.update();
      renderer.render(scene, camera);
      // Sample the live WebGL framebuffer in the same RAF turn to avoid blank reads without preserveDrawingBuffer.
      onAfterRenderRef.current?.(renderer.domElement);
    };
    animate();

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      motionQuery.removeEventListener('change', onMotionChange);
      controls.dispose();
      points.geometry.dispose();
      material.dispose();
      burstGeo.dispose();
      burstMaterial.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      handlesRef.current = null;
    };
  }, []);

  useEffect(() => {
    const handles = handlesRef.current;
    if (!handles) return;
    const isLight = theme === 'light';
    handles.renderer.setClearColor(isLight ? 0xf5f5f7 : 0x060607, 1);
    handles.material.blending = isLight ? THREE.NormalBlending : THREE.AdditiveBlending;
    handles.material.uniforms.uTheme.value = isLight ? 1 : 0;
    handles.material.needsUpdate = true;
    handles.burstMaterial.blending = isLight ? THREE.NormalBlending : THREE.AdditiveBlending;
    handles.burstMaterial.uniforms.uTheme.value = isLight ? 1 : 0;
    handles.burstMaterial.needsUpdate = true;
  }, [theme]);

  useEffect(() => {
    const handles = handlesRef.current;
    if (!handles) return;

    const nextGeo = new THREE.BufferGeometry();
    nextGeo.setAttribute('position', new THREE.BufferAttribute(starData.positions, 3));
    nextGeo.setAttribute('color', new THREE.BufferAttribute(starData.colors, 3));
    nextGeo.setAttribute('aSize', new THREE.BufferAttribute(starData.sizes, 1));
    nextGeo.setAttribute('aPhase', new THREE.BufferAttribute(starData.phases, 1));
    nextGeo.setAttribute('aAlpha', new THREE.BufferAttribute(starData.alphas, 1));

    const prevGeo = handles.points.geometry;
    handles.points.geometry = nextGeo;
    prevGeo.dispose();
  }, [starData]);

  useEffect(() => {
    if (burstTrigger === 0) return;
    const handles = handlesRef.current;
    if (!handles) return;
    handles.burstStartRef.value = handles.clock.getElapsedTime();
    handles.burstMaterial.uniforms.uProgress.value = 0;
  }, [burstTrigger]);

  return (
    <div
      className="fixed inset-0 z-0 overflow-hidden bg-[var(--color-canvas)]"
      aria-label="Interactive 3D galaxy visualization of your annual cycle"
    >
      <div
        ref={containerRef}
        className="h-full w-full cursor-grab active:cursor-grabbing"
      />
      {webglFailed && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <p className="rounded-[8px] border border-[var(--color-border-subtle)] bg-[var(--color-card)]/90 px-3 py-1.5 text-xs text-[var(--color-ink-muted)]">
            3D WebGL unavailable on this display; showing monochrome backdrop.
          </p>
        </div>
      )}
    </div>
  );
}
