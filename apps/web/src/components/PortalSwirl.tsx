import { useEffect, useRef } from 'react'
import { ANIMATIONS_OFF, useReducedMotion } from '../motion.js'

/*
 * The portal's swirl, drawn by the graphics card: arms of blue light wound
 * round a white-hot eye, turning inward, a turbulence running through them,
 * and stars carried round as they twinkle. One fragment shader on a quad.
 * Where there is no WebGL (or under test) the canvas stays empty and its CSS
 * gradient is what is seen; where the player asked for less motion, one
 * still frame.
 */
const VERTEX = `
attribute vec2 corner;
void main() { gl_Position = vec4(corner, 0.0, 1.0); }
`

const FRAGMENT = `
precision mediump float;
uniform vec2 size;
uniform float time;
uniform vec2 eye;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = p * 2.03 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}
// one layer of stars on a grid of dense cells a unit: all but a fraction (1 - few) of them dark, each big across
float stars(vec2 p, float dense, float few, float big, float time) {
  vec2 cell = p * dense;
  vec2 id = floor(cell);
  float h = hash(id);
  vec2 spot = fract(cell) - 0.5 - (vec2(hash(id + 3.1), hash(id + 7.7)) - 0.5) * 0.6;
  return step(few, h) * smoothstep(big, 0.0, length(spot)) * (0.45 + 0.55 * sin(time * 3.0 + h * 40.0));
}

void main() {
  // centred on the eye, in units of the shorter side
  vec2 uv = (gl_FragCoord.xy - eye * size) / min(size.x, size.y);
  float r = length(uv);
  float a = atan(uv.y, uv.x);

  // wound tighter toward the eye, and turning inward with time
  float wind = a + 2.2 * log(r + 0.03) * -1.0 - time * 0.55;
  vec2 q = vec2(cos(wind), sin(wind)) * r;
  float turb = fbm(q * 4.0 + vec2(time * 0.15, -time * 0.1));
  float arms = 0.5 + 0.5 * sin(3.0 * wind + turb * 4.0);
  arms = pow(arms, 2.5);
  float wisps = fbm(vec2(wind * 1.5, r * 9.0 - time * 1.2));

  float fall = smoothstep(0.95, 0.05, r);
  float light = (arms * (0.55 + 0.9 * turb) + wisps * 0.35) * fall;

  vec3 deep = vec3(0.01, 0.05, 0.2);
  vec3 blue = vec3(0.08, 0.45, 1.0);
  vec3 cyan = vec3(0.45, 0.9, 1.0);
  vec3 color = mix(deep, blue, clamp(light * 1.2, 0.0, 1.0));
  color += cyan * pow(light, 2.2) * 0.9;
  color += vec3(0.9, 0.97, 1.0) * pow(light, 4.0) * 0.8;

  // the eye, white-hot, pulsing a little
  float core = exp(-r * (7.5 + sin(time * 1.7) * 0.8));
  color += vec3(0.75, 0.92, 1.0) * core * 1.3;

  // stars, carried round with the arms, each twinkling on its own clock: a
  // fine dust of them, a scatter of bigger ones, and a few that flare; they
  // reach out into the dark rim, where the arms have faded
  float reach = smoothstep(1.25, 0.1, r);
  color += vec3(0.8, 0.93, 1.0) * stars(q, 46.0, 0.86, 0.09, time) * reach * 0.8;
  color += vec3(0.85, 0.95, 1.0) * stars(q + 11.3, 26.0, 0.88, 0.13, time) * reach;
  float flare = stars(q - 5.7, 13.0, 0.9, 0.08, time * 0.7);
  color += vec3(0.9, 0.97, 1.0) * flare * reach * 1.4;

  gl_FragColor = vec4(color, 1.0);
}
`

function compile(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.warn('portal shader:', gl.getShaderInfoLog(shader))
    return null
  }
  return shader
}

/** `eye`: where the swirl turns about, as fractions of the canvas from its bottom left. */
export function PortalSwirl({ className, eye = [0.5, 0.45] }: { className?: string; eye?: [number, number] }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const still = useReducedMotion()

  useEffect(() => {
    const element = canvas.current
    if (ANIMATIONS_OFF) return
    let gl: WebGLRenderingContext | null = null
    try {
      gl = element?.getContext('webgl', { antialias: false, premultipliedAlpha: false }) ?? null
    } catch {
      gl = null
    }
    if (!element || !gl) return
    const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX)
    const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT)
    const program = gl.createProgram()
    if (!vertex || !fragment || !program) return
    gl.attachShader(program, vertex)
    gl.attachShader(program, fragment)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return
    gl.useProgram(program)
    const quad = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, quad)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    const corner = gl.getAttribLocation(program, 'corner')
    gl.enableVertexAttribArray(corner)
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0)
    const size = gl.getUniformLocation(program, 'size')
    const time = gl.getUniformLocation(program, 'time')
    gl.uniform2f(gl.getUniformLocation(program, 'eye'), eye[0], eye[1])
    element.dataset.lit = 'true'

    // drawn at the screen's sharpness, up to 1.5x: a swirl needs no more, and a phone's card thanks it
    const fit = () => {
      const scale = Math.min(window.devicePixelRatio || 1, 1.5)
      const width = Math.max(1, Math.round(element.clientWidth * scale))
      const height = Math.max(1, Math.round(element.clientHeight * scale))
      if (element.width !== width || element.height !== height) {
        element.width = width
        element.height = height
      }
      gl!.viewport(0, 0, width, height)
      gl!.uniform2f(size, width, height)
    }
    const draw = (seconds: number) => {
      fit()
      gl!.uniform1f(time, seconds)
      gl!.drawArrays(gl!.TRIANGLE_STRIP, 0, 4)
    }

    let frame = 0
    const start = performance.now()
    const tick = (now: number) => {
      draw((now - start) / 1000)
      frame = requestAnimationFrame(tick)
    }
    if (still) draw(4)
    else frame = requestAnimationFrame(tick)
    const resized = new ResizeObserver(() => still && draw(4))
    resized.observe(element)
    return () => {
      cancelAnimationFrame(frame)
      resized.disconnect()
      // the context is not thrown away: React may run this again on the same canvas (in development, twice)
    }
  }, [still, eye[0], eye[1]])

  return <canvas ref={canvas} className={className} aria-hidden="true" />
}
