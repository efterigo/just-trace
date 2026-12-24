import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import type { ThemeMode } from '../lib/theme';
import type { GlassRegistry } from '../lib/glassRegistry';

export interface LiquidGlassHandle {
  renderFromBackdrop: (sourceCanvas: HTMLCanvasElement) => void;
}

interface LiquidGlassLayerProps {
  registry: GlassRegistry;
  theme: ThemeMode;
}

const MAX_SHAPES = 8;

const VERT_SRC = `#version 300 es
precision highp float;
void main() {
  vec2 pos = vec2(
    gl_VertexID == 1 ? 3.0 : -1.0,
    gl_VertexID == 2 ? 3.0 : -1.0
  );
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;

const int MAX_SHAPES = 8;

uniform sampler2D uBackdrop;
uniform vec2 uResolution;
uniform float uDpr;
uniform float uTheme;
uniform int uCount;
uniform vec4 uRects[MAX_SHAPES];  // cx, cy, halfW, halfH in physical pixels (bottom-left origin)
uniform vec4 uParams[MAX_SHAPES]; // radius, kind, opacity, stretch

out vec4 outColor;

float sdRoundedBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + vec2(r);
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

vec3 sampleBlurred(vec2 uv, float spread) {
  vec2 o1 = vec2(spread, spread * 0.45);
  vec2 o2 = vec2(-spread * 0.55, spread);
  vec3 c = texture(uBackdrop, clamp(uv, 0.001, 0.999)).rgb * 0.36;
  c += texture(uBackdrop, clamp(uv + o1, 0.001, 0.999)).rgb * 0.16;
  c += texture(uBackdrop, clamp(uv - o1, 0.001, 0.999)).rgb * 0.16;
  c += texture(uBackdrop, clamp(uv + o2, 0.001, 0.999)).rgb * 0.16;
  c += texture(uBackdrop, clamp(uv - o2, 0.001, 0.999)).rgb * 0.16;
  return c;
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  vec2 baseUv = frag / uResolution;
  vec3 accumRgb = vec3(0.0);
  float accumA = 0.0;
  float eps = 1.5 * uDpr;

  for (int i = 0; i < MAX_SHAPES; i++) {
    if (i >= uCount) break;
    vec4 rect = uRects[i];
    vec4 par = uParams[i];
    float opacity = par.z;
    if (opacity <= 0.005) continue;

    vec2 p = frag - rect.xy;
    vec2 halfSize = rect.zw;
    float radius = min(par.x, min(halfSize.x, halfSize.y));
    float kind = par.y;

    float d = sdRoundedBox(p, halfSize, radius);
    float aa = max(1.0, uDpr * 1.1);
    float coverage = 1.0 - smoothstep(-aa * 0.65, aa * 0.65, d);
    if (coverage <= 0.001) continue;

    // Outward normal from SDF central differences.
    float dx = sdRoundedBox(p + vec2(eps, 0.0), halfSize, radius)
             - sdRoundedBox(p - vec2(eps, 0.0), halfSize, radius);
    float dy = sdRoundedBox(p + vec2(0.0, eps), halfSize, radius)
             - sdRoundedBox(p - vec2(0.0, eps), halfSize, radius);
    vec2 normal = normalize(vec2(dx, dy) + vec2(1e-5, 0.0));

    float minDim = max(1.0, min(halfSize.x, halfSize.y));
    float bevelPx = kind < 0.5
      ? min(34.0 * uDpr, minDim * 0.35)
      : kind < 1.5
        ? min(28.0 * uDpr, minDim * 0.92)
        : kind < 2.5
          ? min(22.0 * uDpr, minDim * 0.96)
          : min(16.0 * uDpr, minDim * 0.9);

    float edgeDist = clamp(-d / max(1.0, bevelPx), 0.0, 1.0);
    float rimFactor = pow(1.0 - edgeDist, 2.15);

    // Stronger convex lens bend on input capsule and sliding tab droplet.
    float refractPx = (kind < 0.5 ? 10.0 : kind < 1.5 ? 16.0 : kind < 2.5 ? 18.0 : 10.0) * uDpr;
    vec2 refractUv = -normal * rimFactor * refractPx / uResolution;

    if (kind > 1.5 && kind < 2.5) {
      // Gentle convex magnification across the sliding tab lens.
      vec2 rel = p / max(halfSize, vec2(1.0));
      refractUv -= rel * (0.0022 + par.w * 0.0015);
    }

    float caStrength = kind < 0.5 ? 0.0012 : kind < 1.5 ? 0.0022 : kind < 2.5 ? 0.0028 : 0.002;
    vec2 caOffset = normal * rimFactor * caStrength;

    float blurSpread = (kind < 0.5 ? 0.0042 : kind < 1.5 ? 0.0028 : kind < 2.5 ? 0.0016 : 0.0024)
                     * mix(1.0, 0.45, rimFactor);

    float rChan = sampleBlurred(baseUv + refractUv + caOffset, blurSpread).r;
    float gChan = sampleBlurred(baseUv + refractUv, blurSpread).g;
    float bChan = sampleBlurred(baseUv + refractUv - caOffset, blurSpread).b;
    vec3 refracted = vec3(rChan, gChan, bChan);

    // Directional Fresnel specular rim along curved top/bottom edges.
    float topMask = smoothstep(-0.2, 0.88, normal.y);
    float botMask = smoothstep(-0.2, 0.88, -normal.y);
    float sideMask = smoothstep(0.3, 0.95, abs(normal.x));
    float hairBand = 1.0 - smoothstep(0.0, 2.2 * uDpr, abs(d + 0.8 * uDpr));
    float innerSheen = pow(1.0 - edgeDist, 3.8);

    float darkTintA = kind < 0.5 ? 0.56 : kind < 1.5 ? 0.5 : kind < 2.5 ? 0.36 : 0.48;
    float lightTintA = kind < 0.5 ? 0.52 : kind < 1.5 ? 0.54 : kind < 2.5 ? 0.38 : 0.52;

    vec3 darkGlass = mix(refracted, vec3(0.047, 0.047, 0.055), darkTintA);
    vec3 lightGlass = mix(refracted, vec3(1.0), lightTintA);

    float topSpec = (kind < 0.5 ? 0.24 : kind < 1.5 ? 0.42 : kind < 2.5 ? 0.52 : 0.34);
    float botSpec = (kind < 0.5 ? 0.1 : kind < 1.5 ? 0.2 : kind < 2.5 ? 0.28 : 0.16);

    darkGlass += vec3(1.0) * (
      hairBand * (0.08 + topMask * topSpec + botMask * botSpec + sideMask * 0.08) +
      innerSheen * topMask * 0.11 +
      innerSheen * botMask * 0.05
    );

    lightGlass += vec3(1.0) * (
      hairBand * (0.28 + topMask * 0.6) +
      innerSheen * topMask * 0.16
    );
    lightGlass = mix(lightGlass, vec3(0.035, 0.035, 0.043), hairBand * (0.07 + botMask * 0.08));

    vec3 shapeRgb = mix(darkGlass, lightGlass, uTheme);
    float shapeA = coverage * opacity;

    // Standard premultiplied source-over compositing.
    accumRgb = shapeRgb * shapeA + accumRgb * (1.0 - shapeA);
    accumA = shapeA + accumA * (1.0 - shapeA);
  }

  outColor = vec4(accumRgb, accumA);
}
`;

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function effectiveOpacity(el: HTMLElement): number {
  let opacity = 1;
  let curr: HTMLElement | null = el;
  while (curr && curr !== document.body) {
    const style = window.getComputedStyle(curr);
    if (style.display === 'none' || style.visibility === 'hidden') return 0;
    const val = Number.parseFloat(style.opacity);
    if (Number.isFinite(val)) opacity *= val;
    if (opacity <= 0.005) return 0;
    curr = curr.parentElement;
  }
  return opacity;
}

interface GlResources {
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  vao: WebGLVertexArrayObject;
  texture: WebGLTexture;
  uBackdrop: WebGLUniformLocation | null;
  uResolution: WebGLUniformLocation | null;
  uDpr: WebGLUniformLocation | null;
  uTheme: WebGLUniformLocation | null;
  uCount: WebGLUniformLocation | null;
  uRects: WebGLUniformLocation | null;
  uParams: WebGLUniformLocation | null;
  rectsData: Float32Array;
  paramsData: Float32Array;
}

export const LiquidGlassLayer = forwardRef<LiquidGlassHandle, LiquidGlassLayerProps>(
  function LiquidGlassLayer({ registry, theme }, ref) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const glResRef = useRef<GlResources | null>(null);
    const themeRef = useRef(theme);
    const registryRef = useRef(registry);

    themeRef.current = theme;
    registryRef.current = registry;

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const gl = canvas.getContext('webgl2', {
        alpha: true,
        antialias: true,
        premultipliedAlpha: true,
        powerPreference: 'high-performance',
      });
      if (!gl) {
        document.documentElement.removeAttribute('data-liquid-glass');
        return;
      }

      const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
      const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
      if (!vs || !fs) {
        if (vs) gl.deleteShader(vs);
        if (fs) gl.deleteShader(fs);
        document.documentElement.removeAttribute('data-liquid-glass');
        return;
      }

      const program = gl.createProgram();
      if (!program) {
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        document.documentElement.removeAttribute('data-liquid-glass');
        return;
      }
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);

      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        gl.deleteProgram(program);
        document.documentElement.removeAttribute('data-liquid-glass');
        return;
      }

      const vao = gl.createVertexArray();
      const texture = gl.createTexture();
      if (!vao || !texture) {
        if (vao) gl.deleteVertexArray(vao);
        if (texture) gl.deleteTexture(texture);
        gl.deleteProgram(program);
        document.documentElement.removeAttribute('data-liquid-glass');
        return;
      }

      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);

      const resize = () => {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const cr = canvas.getBoundingClientRect();
        const w = Math.max(1, Math.round(cr.width * dpr));
        const h = Math.max(1, Math.round(cr.height * dpr));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        gl.viewport(0, 0, w, h);
      };
      resize();
      window.addEventListener('resize', resize);

      glResRef.current = {
        gl,
        program,
        vao,
        texture,
        uBackdrop: gl.getUniformLocation(program, 'uBackdrop'),
        uResolution: gl.getUniformLocation(program, 'uResolution'),
        uDpr: gl.getUniformLocation(program, 'uDpr'),
        uTheme: gl.getUniformLocation(program, 'uTheme'),
        uCount: gl.getUniformLocation(program, 'uCount'),
        uRects: gl.getUniformLocation(program, 'uRects[0]'),
        uParams: gl.getUniformLocation(program, 'uParams[0]'),
        rectsData: new Float32Array(MAX_SHAPES * 4),
        paramsData: new Float32Array(MAX_SHAPES * 4),
      };

      document.documentElement.setAttribute('data-liquid-glass', 'active');

      return () => {
        window.removeEventListener('resize', resize);
        document.documentElement.removeAttribute('data-liquid-glass');
        const res = glResRef.current;
        if (res) {
          res.gl.deleteTexture(res.texture);
          res.gl.deleteVertexArray(res.vao);
          res.gl.deleteProgram(res.program);
        }
        glResRef.current = null;
      };
    }, []);

    useImperativeHandle(ref, () => ({
      renderFromBackdrop(sourceCanvas: HTMLCanvasElement) {
        const res = glResRef.current;
        const canvas = canvasRef.current;
        if (!res || !canvas) return;
        const { gl } = res;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const canvasRect = canvas.getBoundingClientRect();
        const targetW = Math.max(1, Math.round(canvasRect.width * dpr));
        const targetH = Math.max(1, Math.round(canvasRect.height * dpr));
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
          gl.viewport(0, 0, targetW, targetH);
        }

        const entries = registryRef.current.snapshot();
        let count = 0;

        for (let i = 0; i < entries.length && count < MAX_SHAPES; i++) {
          const entry = entries[i];
          if (!entry.element.isConnected) continue;
          const opacity = effectiveOpacity(entry.element);
          if (opacity <= 0.005) continue;
          const rect = entry.element.getBoundingClientRect();
          if (rect.width < 2 || rect.height < 2) continue;

          const relLeft = rect.left - canvasRect.left;
          const relTop = rect.top - canvasRect.top;

          const base = count * 4;
          res.rectsData[base] = (relLeft + rect.width * 0.5) * dpr;
          res.rectsData[base + 1] = (canvasRect.height - (relTop + rect.height * 0.5)) * dpr;
          res.rectsData[base + 2] = rect.width * 0.5 * dpr;
          res.rectsData[base + 3] = rect.height * 0.5 * dpr;

          const stretchAttr = Number.parseFloat(entry.element.dataset.glassStretch ?? '0');
          res.paramsData[base] = entry.radius * dpr;
          res.paramsData[base + 1] = entry.kind;
          res.paramsData[base + 2] = opacity;
          res.paramsData[base + 3] = Number.isFinite(stretchAttr) ? stretchAttr : 0;
          count += 1;
        }

        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        if (count === 0) return;

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, res.texture);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);

        gl.useProgram(res.program);
        gl.bindVertexArray(res.vao);
        gl.uniform1i(res.uBackdrop, 0);
        gl.uniform2f(res.uResolution, canvas.width, canvas.height);
        gl.uniform1f(res.uDpr, dpr);
        gl.uniform1f(res.uTheme, themeRef.current === 'light' ? 1 : 0);
        gl.uniform1i(res.uCount, count);
        gl.uniform4fv(res.uRects, res.rectsData);
        gl.uniform4fv(res.uParams, res.paramsData);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      },
    }));

    return (
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[5] h-full w-full"
      />
    );
  }
);
