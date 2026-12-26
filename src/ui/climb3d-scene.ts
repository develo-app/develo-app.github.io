// Draws the 3-D climb. Loaded only when a climb is opened, since the drawing library is large.
import { BufferAttribute, BufferGeometry, CanvasTexture, Color, DataTexture, DataUtils, DirectionalLight, DoubleSide, HalfFloatType, HemisphereLight, LinearFilter, Mesh, MeshBasicMaterial, MeshDepthMaterial, MeshLambertMaterial, PCFShadowMap, PerspectiveCamera, PlaneGeometry, RedFormat, RGBADepthPacking, Scene, ShaderMaterial, ShadowMaterial, SRGBColorSpace, Vector2, Vector3, WebGLRenderer } from 'three'
import type { Material } from 'three'
import { relief, type RealRelief } from './climb-terrain.ts'
import { clamp } from './climb3d-road.ts'
import type { Pose, Road3 } from './climb3d-road.ts'

/** `bands` has one color for each block of the road. */
export interface Look { dark: boolean; page: string; bands: string[]; lines: string[] }
export interface Stage {
  relief(on: boolean): void
  /** Puts the real land in place of the drawn hills. */
  land(l: RealRelief, map: HTMLCanvasElement): void
  /** Draws clear contours this far apart, in the units of the model. 0 leaves only the faint ones. */
  contours(gap: number): void
  look(l: Look): void
  size(width: number, height: number, ratio: number): void
  /** Draws a line along the middle of the road from one share of the climb to another, in the color of an attempt, or white for -1. `wide` and `edge` are the widths of the line and of its dark border in pixels. */
  line(i: number, from: number, to: number, attempt: number, wide: number, edge: number, clear: number): void
  /** The sun stands to the left of a camera that looks from this direction. */
  sunFrom(turn: number): void
  /** The distance between the marks on the road and the wall, in meters. */
  spacing(meters: number): void
  draw(p: Pose): void
  dispose(): void
}

const LINE = `float stroke(float d, float w, float f) { return clamp((w - abs(d)) / f + 0.5, 0.0, 1.0) * min(1.0, 2.0 * w / f); }
  float every(float x, float gap, float w, float most) { float f = max(fwidth(x), 1e-5); return stroke((fract(x / gap + 0.5) - 0.5) * gap, w, f) * smoothstep(most, most * 0.35, f / gap); }
  float contour(float x, float gap, float px) { float f = max(fwidth(x), 1e-5); return stroke((fract(x / gap + 0.5) - 0.5) * gap, f * px, f) * smoothstep(.34, .12, f / gap); }
  vec3 contours(vec3 c, float x, float gap) { return gap > 0. ? mix(c, vec3(.035, .05, .07), max(contour(x, gap, .4) * .42, contour(x, gap * 5., .75) * .7)) : c; }`

export function createStage(canvas: HTMLCanvasElement, r: Road3, marks: { rung: number }, attempts: number): Stage {
  // Asking for the context here keeps a browser without WebGL from filling its log with errors.
  const context = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance' })
  if (!context) throw new Error('no WebGL')
  const renderer = new WebGLRenderer({ canvas, context, antialias: true, alpha: true })
  renderer.setClearColor(0, 0); renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFShadowMap; renderer.shadowMap.autoUpdate = false
  const scene = new Scene(), camera = new PerspectiveCamera(35, 1, 1, 4000), trash: { dispose(): void }[] = [], keep = <T extends { dispose(): void }>(x: T) => { trash.push(x); return x }
  const shared = { uBands: { value: null as DataTexture | null }, uDark: { value: 0 }, uMark: { value: 1000 }, uRung: { value: marks.rung }, uLong: { value: r.meters }, uFoot: { value: new Vector2(r.y[0]!, r.y[0]!) }, uTop: { value: r.box.hi[1] }, uWide: { value: r.width / r.scale }, /** How far the sides of the road reach down. */ uDeep: { value: 1e6 }, uBase: { value: r.base }, uLine: { value: 0 } }

  // Steepness along the road, as a strip of colors. 
  const strip = new Uint8Array(1024 * 4), bands = keep(new DataTexture(strip, 1024, 1)); bands.colorSpace = SRGBColorSpace; bands.minFilter = bands.magFilter = LinearFilter; shared.uBands.value = bands

  // Light and shadow only dim a color a little. Darker orange would look brown, and the steepness could be misread.
  const patch = (m: MeshLambertMaterial | MeshDepthMaterial, color = '', least = 1) => {
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, shared)
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aShare, aAcross; varying float vShare, vUp, vAcross;').replace('#include <begin_vertex>', 'vec3 transformed = position; vShare = aShare; vAcross = aAcross; vUp = transformed.y;')
      if (color) s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform sampler2D uBands; uniform float uDark, uMark, uRung, uLong, uTop, uWide, uDeep, uBase; uniform vec2 uFoot; varying float vShare, vUp, vAcross;\n${LINE}`).replace('#include <color_fragment>', color).replace('#include <opaque_fragment>', `float bright = dot(outgoingLight, vec3(1.0)) / max(dot(diffuseColor.rgb, vec3(1.0)), 1e-3); outgoingLight = diffuseColor.rgb * mix(${least.toFixed(2)}, 1.0, smoothstep(0.42, 1.0, bright));\n#include <opaque_fragment>`)
    }
    return keep(m)
  }
  const top = patch(new MeshLambertMaterial(), `
    vec3 band = texture2D(uBands, vec2(vShare, 0.5)).rgb; float across = vAcross, fw = max(fwidth(across), 1e-5), meters = vShare * uLong;
    vec3 tar = mix(vec3(0.028, 0.032, 0.06), vec3(0.06, 0.068, 0.12), uDark);
    float inside = clamp((0.66 - abs(across)) / fw + 0.5, 0.0, 1.0);
    vec3 c = mix(band, tar, inside);
    float dash = smoothstep(0.0, 0.06, fract(meters / (uWide * 1.5))) * smoothstep(0.56, 0.5, fract(meters / (uWide * 1.5)));
    c = mix(c, vec3(1.0), stroke(abs(across) - 0.66, 0.045, fw) * 0.95);
    c = mix(c, vec3(1.0), stroke(across, 0.035, fw) * mix(dash, 0.5, clamp(fwidth(meters) / uWide, 0.0, 1.0)) * 0.9);
    c = mix(c, vec3(1.0), every(meters, uMark, uWide * 0.09, 0.5) * step(uMark * 0.5, meters) * inside);
    float cell = mod(floor(meters / (uWide * 0.16)) + floor((across + 1.0) * 4.5), 2.0);
    c = mix(c, vec3(cell), step(meters, uWide * 0.48) * inside); diffuseColor.rgb = c;`, 0.7)
  const side = patch(new MeshLambertMaterial({ side: DoubleSide }), `
    vec3 band = texture2D(uBands, vec2(vShare, 0.5)).rgb; float meters = vShare * uLong;
    if ((vUp - uBase) * (1. / max(vAcross, 1e-3) - 1.) > uDeep) discard;
    vec3 c = band * mix(0.8, 1.0, smoothstep(0.0, 0.7, clamp(vAcross, 0.0, 1.0)));
    c = mix(c, vec3(1.0), every(vUp - uFoot.x, uRung, 0.05, 0.5) * 0.2);
    c = mix(c, vec3(1.0), every(meters, uMark, uWide * 0.05, 0.5) * step(uMark * 0.5, meters) * 0.42);
    diffuseColor.rgb = c;`, 0.76)
  const shadow = patch(new MeshDepthMaterial({ depthPacking: RGBADepthPacking, side: DoubleSide }))

  const geometry = (rows: { x: number; y: number; z: number; nx: number; ny: number; nz: number; share: number; across: number }[][], flip = false) => {
    const g = keep(new BufferGeometry()), count = rows.length * rows[0]!.length, p = new Float32Array(count * 3), q = new Float32Array(count * 3), sh = new Float32Array(count), ac = new Float32Array(count), index: number[] = [], k = rows[0]!.length
    rows.flat().forEach((v, i) => { p.set([v.x, v.y, v.z], i * 3); q.set([v.nx, v.ny, v.nz], i * 3); sh[i] = v.share; ac[i] = v.across })
    for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < k - 1; j++) { const a = i * k + j, b = a + 1, c = a + k, d = c + 1; index.push(...(flip ? [a, c, b, b, c, d] : [a, b, c, b, d, c])) }
    g.setIndex(index); g.setAttribute('position', new BufferAttribute(p, 3)); g.setAttribute('normal', new BufferAttribute(q, 3)); g.setAttribute('aShare', new BufferAttribute(sh, 1)); g.setAttribute('aAcross', new BufferAttribute(ac, 1)); return g
  }
  const add = (g: BufferGeometry, m: Material) => { const o = new Mesh(g, m); o.castShadow = o.receiveShadow = true; o.customDepthMaterial = shadow; o.frustumCulled = false; scene.add(o); return o }
  const steps = Array.from({ length: r.n + 1 }, (_, i) => i), half = r.width / 2
  // The painted lines keep their place in tight bends, where the road is drawn narrower on the inside.
  add(geometry(steps.map(i => { const s = i / r.n; return [[-1, r.left[i]!], [1, r.right[i]!]].map(([k, w]) => ({ x: r.x[i]! + r.ax[i]! * k! * w!, y: r.y[i]!, z: r.z[i]! + r.az[i]! * k! * w!, nx: 0, ny: 1, nz: 0, share: s, across: k! * Math.max(w! / half, 0.7) })) })), top)
  for (const k of [-1, 1]) add(geometry(steps.map(i => { const w = (k < 0 ? r.left : r.right)[i]!; return [1, 0].map(up => ({ x: r.x[i]! + r.ax[i]! * k * w, y: up ? r.y[i]! : r.base, z: r.z[i]! + r.az[i]! * k * w, nx: r.ax[i]! * k, ny: 0, nz: r.az[i]! * k, share: i / r.n, across: up })) }), k < 0), side)
  for (const i of [0, r.n]) { const way = i ? 1 : -1, nx = r.az[i]! * way, nz = -r.ax[i]! * way; add(geometry([-1, 1].map(k => { const w = (k < 0 ? r.left : r.right)[i]!; return [1, 0].map(up => ({ x: r.x[i]! + r.ax[i]! * k * w, y: up ? r.y[i]! : r.base, z: r.z[i]! + r.az[i]! * k * w, nx, ny: 0, nz, share: i / r.n, across: up })) })), side) }

  // Shade by elevation in the model. Contours use the same vertical scale as the road.
  const mesh = relief(r), reliefShape = keep(new BufferGeometry())
  reliefShape.setAttribute('position', new BufferAttribute(mesh.positions, 3))
  reliefShape.setIndex(mesh.triangles)
  reliefShape.computeVertexNormals()
  const land = keep(new MeshLambertMaterial({ flatShading: true, transparent: true }))
  land.onBeforeCompile = s => {
    Object.assign(s.uniforms, shared)
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float altitude;')
      .replace('#include <begin_vertex>', 'vec3 transformed = position; altitude = position.y;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      uniform float uTop, uDark, uRung, uLine; varying float altitude;
      ${LINE}`).replace('#include <color_fragment>', `
      if (altitude < .012) discard;
      diffuseColor.a = smoothstep(.01,.42,altitude);
      float v = clamp(altitude / max(1., uTop), 0., 1.);
      vec3 base = mix(vec3(.064,.224,.225), vec3(.225,.465,.348), smoothstep(0.,.43,v));
      base = mix(base, vec3(.59,.65,.45), smoothstep(.38,.73,v));
      base = mix(base, vec3(.89,.89,.77), smoothstep(.7,.99,v));
      base *= mix(1., .52, uDark);
      float faint = every(altitude, uRung * .5, .03, .65) * .28 + every(altitude, uRung, .04, .7) * .25;
      diffuseColor.rgb = contours(mix(base, base * .36, uLine > 0. ? 0. : faint), altitude, uLine);
      `)
  }
  const mountain = new Mesh(reliefShape, land)
  mountain.receiveShadow = true
  scene.add(mountain)
  let real: Mesh | null = null, on = true


  // The ground: a soft pool of light around the road that fades into the page. It shows no real land.
  const reach = 92, cells = 168, field = new Uint16Array(cells * cells), f = r.few
  for (let a = 0; a < cells; a++) for (let b = 0; b < cells; b++) {
    const px = (b + 0.5) / cells * 2 * reach - reach, pz = (a + 0.5) / cells * 2 * reach - reach; let near = 1e9
    for (let i = 1; i < f.length; i++) { const p = f[i - 1]!, q = f[i]!, ex = q[0] - p[0], ez = q[2] - p[2], t = clamp(((px - p[0]) * ex + (pz - p[2]) * ez) / (ex * ex + ez * ez || 1), 0, 1), dx = p[0] + ex * t - px, dz = p[2] + ez * t - pz, d = dx * dx + dz * dz; if (d < near) near = d }
    field[a * cells + b] = DataUtils.toHalfFloat(Math.sqrt(near))
  }
  const far = keep(new DataTexture(field, cells, cells, RedFormat, HalfFloatType)); far.minFilter = far.magFilter = LinearFilter; far.needsUpdate = true
  const paper = keep(new ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uFar: { value: far }, uReach: { value: reach }, uInner: { value: new Color() }, uShade: { value: new Color() }, uStrong: { value: 0.1 }, uPool: { value: 0.5 } },
    vertexShader: 'varying vec2 vAt; void main() { vAt = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D uFar; uniform float uReach, uStrong, uPool; uniform vec3 uInner, uShade; varying vec2 vAt;
      void main() {
        float d = texture2D(uFar, vAt / (2.0 * uReach) + 0.5).r, pool = uPool * pow(1.0 - smoothstep(0.0, 30.0, d), 1.6), near = uStrong * (exp(-d / 1.1) * 0.6 + exp(-d / 4.5) * 0.4), all = near + pool * (1.0 - near);
        gl_FragColor = vec4(mix(uInner, uShade, near / max(all, 1e-4)), all);
        #include <colorspace_fragment>
      }` }))
  const flat = keep(new PlaneGeometry(reach * 2, reach * 2)); flat.rotateX(-Math.PI / 2)
  const ground = new Mesh(flat, paper); ground.position.y = -0.06; ground.renderOrder = -2; scene.add(ground)
  const dim = keep(new ShadowMaterial({ opacity: 0.2 })); dim.depthWrite = false; dim.stencilWrite = false
  const floor = keep(new PlaneGeometry(reach * 2, reach * 2)); floor.rotateX(-Math.PI / 2)
  const shade = new Mesh(floor, dim); shade.position.set(0, -0.02, 0); shade.receiveShadow = true; shade.renderOrder = -1; scene.add(shade)

  const sky = new HemisphereLight(0xffffff, 0xc8cdf0, 1.9), sun = new DirectionalLight(0xfff4e2, 2.3)
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 3; sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.12
  const span = halfSpan(r); Object.assign(sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 1, far: 420 }); scene.add(sky, sun, sun.target)

  // How far each attempt has come: a line on the road with a width in pixels, so it can be seen from far away.
  const shape = keep(new BufferGeometry()), count = (r.n + 1) * 2, spot = new Float32Array(count * 3), way = new Float32Array(count * 3), side2 = new Float32Array(count), part = new Float32Array(count), order: number[] = []
  for (let i = 0; i <= r.n; i++) {
    const a = Math.max(0, i - 2), b = Math.min(r.n, i + 2), d = [r.x[b]! - r.x[a]!, r.y[b]! - r.y[a]!, r.z[b]! - r.z[a]!], q = Math.hypot(...d) || 1
    for (const k of [0, 1]) { const v = i * 2 + k; spot.set([r.x[i]!, r.y[i]! + 0.04, r.z[i]!], v * 3); way.set(d.map(x => x / q), v * 3); side2[v] = k * 2 - 1; part[v] = i / r.n }
    if (i < r.n) order.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
  }
  shape.setIndex(order); for (const [name, v, size] of [['position', spot, 3], ['aWay', way, 3], ['aSide', side2, 1], ['aShare', part, 1]] as const) shape.setAttribute(name, new BufferAttribute(v, size))
  const view = { value: new Vector2(1, 1) }, lines = Array.from({ length: attempts }, (_, i) => {
    const m = keep(new ShaderMaterial({ transparent: true, depthWrite: false, side: DoubleSide, uniforms: { uView: view, uFrom: { value: 0 }, uTo: { value: 0 }, uWide: { value: 3 }, uEdge: { value: 1.5 }, uLift: { value: r.width }, uColor: { value: new Color() }, uBorder: { value: new Color('#12142b') }, uClear: { value: 1 } },
      vertexShader: `attribute vec3 aWay; attribute float aSide, aShare; uniform vec2 uView; uniform float uWide, uEdge, uLift; varying float vOff, vShare;
        void main() {
          vec3 p = position; vec4 a = modelViewMatrix * vec4(p, 1.0), b = modelViewMatrix * vec4(p + aWay * 0.6, 1.0), c = projectionMatrix * a, e = projectionMatrix * b;
          vec2 d = (e.xy / e.w - c.xy / c.w) * uView; d = length(d) > 1e-5 ? normalize(d) : vec2(1.0, 0.0); float half_ = uWide * 0.5 + uEdge + 1.0;
          // A little nearer to the viewer than the road, so the road's own edge can't cover it.
          float z = a.z + uLift; c.z = (projectionMatrix[2][2] * z + projectionMatrix[3][2]) / -z * c.w; c.xy += vec2(-d.y, d.x) * aSide * half_ * 2.0 / uView * c.w; vOff = aSide * half_; vShare = aShare; gl_Position = c;
        }`,
      fragmentShader: `uniform float uFrom, uTo, uWide, uEdge, uClear; uniform vec3 uColor, uBorder; varying float vOff, vShare;
        void main() { if (vShare > uTo || vShare < uFrom) discard; float d = abs(vOff), core = clamp(uWide * 0.5 - d + 0.5, 0.0, 1.0), all = clamp(uWide * 0.5 + uEdge - d + 0.5, 0.0, 1.0); if (all <= 0.0) discard; gl_FragColor = vec4(mix(uBorder, uColor, core), all * uClear);
          #include <colorspace_fragment>
        }` })), o = new Mesh(shape, m); o.frustumCulled = false; o.renderOrder = 5 + i; scene.add(o); return { o, u: m.uniforms }
  })
  let paint: Color[] = []; const at = new Vector3(), white = new Color('#fff')
  return {
    relief(v) { on = v; mountain.visible = on && !real; if (real) real.visible = on; ground.visible = shade.visible = !(real && on); shared.uDeep.value = real && on ? r.width * 1.2 : 1e6 },
    land(l, map) {
      const g = keep(new BufferGeometry()), paint = keep(new CanvasTexture(map)); paint.colorSpace = SRGBColorSpace; paint.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
      g.setAttribute('position', new BufferAttribute(l.positions, 3)); g.setAttribute('uv', new BufferAttribute(l.uvs, 2)); g.setIndex(l.triangles); g.computeVertexNormals()
      const m = keep(new MeshLambertMaterial({ transparent: true }))
      m.onBeforeCompile = s => {
        Object.assign(s.uniforms, shared, { uMap: { value: paint }, uLow: { value: l.low }, uHigh: { value: l.high }, uSea: { value: l.sea } })
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float altitude; varying vec2 vOn;').replace('#include <begin_vertex>', 'vec3 transformed = position; altitude = position.y; vOn = uv;')
        s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
          uniform float uLow, uHigh, uSea, uDark, uRung, uLine; uniform sampler2D uMap; varying float altitude; varying vec2 vOn;
          ${LINE}`).replace('#include <color_fragment>', `
          // Round at the corners and soft at the edge, like the drawn hills.
          vec2 q = abs(vOn * 2. - 1.); float rim = pow(pow(q.x, 5.) + pow(q.y, 5.), .2); if (rim > .995) discard;
          diffuseColor.a = 1. - smoothstep(.8, .99, rim);
          float v = clamp((altitude - uLow) / max(1., uHigh - uLow), 0., 1.);
          vec3 base = mix(vec3(.064,.224,.225), vec3(.225,.465,.348), smoothstep(0.,.43,v));
          base = mix(base, vec3(.59,.65,.45), smoothstep(.38,.73,v));
          base = mix(base, vec3(.89,.89,.77), smoothstep(.7,.99,v));
          vec4 over = texture2D(uMap, vOn); float faint = every(altitude - uSea, uRung * .5, .03, .65) * .2 + every(altitude - uSea, uRung, .04, .7) * .2;
          base = mix(base, base * .4, uLine > 0. ? 0. : faint); base = contours(mix(base, over.rgb, over.a), altitude - uSea, uLine);
          base *= mix(1., .52, uDark); diffuseColor.rgb = base;`)
      }
      // The land is drawn into the depth first, so that a road behind it does not shine through where it fades.
      const veil = keep(new MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 })), back = new Mesh(g, veil); back.renderOrder = -10
      real = new Mesh(g, m); real.receiveShadow = true; real.add(back); scene.add(real); this.relief(on)
    },
    contours(gap) { shared.uLine.value = gap },
    look(l) {
      const tint = l.bands.map(c => new Color(c)), block = (v: number) => Math.max(0, r.blocks.findIndex(b => v < b.to))
      for (let i = 0; i < 1024; i++) { const c = tint[block((i + 0.5) / 1024)]!.getHex(SRGBColorSpace); strip.set([c >> 16, c >> 8 & 255, c & 255, 255], i * 4) }
      bands.needsUpdate = true; shared.uDark.value = l.dark ? 1 : 0
      const u = paper.uniforms; (u.uInner!.value as Color).set(l.dark ? '#262c52' : '#dde4fb'); (u.uShade!.value as Color).set(l.dark ? '#04050d' : '#3d4884'); u.uStrong!.value = l.dark ? 0.6 : 0.3; u.uPool!.value = l.dark ? 0.62 : 0.6
      sky.intensity = l.dark ? 2 : 2.05; sky.color.set(l.dark ? '#dfe4ff' : '#ffffff'); sky.groundColor.set(l.dark ? '#8a92c4' : '#b9c0e6'); sun.intensity = l.dark ? 2.3 : 2.1; dim.opacity = l.dark ? 0.4 : 0.15; dim.color.set(l.dark ? '#03040b' : '#27306b')
      paint = l.lines.map(c => new Color(c)); renderer.shadowMap.needsUpdate = true
    },
    size(width, height, ratio) { renderer.setPixelRatio(ratio); renderer.setSize(width, height, false); camera.aspect = width / height; view.value.set(width, height) },
    line(i, from, to, attempt, wide, edge, clear) { const { o, u } = lines[i]!; o.visible = clear > 0.01 && to > from; u.uFrom!.value = from; u.uTo!.value = to; (u.uColor!.value as Color).copy(paint[attempt] ?? white); u.uWide!.value = wide; u.uEdge!.value = edge; u.uClear!.value = clear },
    spacing(meters) { shared.uMark.value = meters },
    draw(p) {
      camera.position.set(...p.at); camera.fov = p.fov; camera.near = Math.max(1, Math.hypot(p.at[0] - p.to[0], p.at[1] - p.to[1], p.at[2] - p.to[2]) * 0.06); camera.up.set(0, 1, 0); camera.lookAt(at.set(...p.to)); camera.updateProjectionMatrix(); renderer.render(scene, camera)
    },
    dispose() {
      for (const t of trash) t.dispose(); sun.shadow.dispose(); sun.dispose(); sky.dispose(); scene.clear(); renderer.dispose(); if (!context.isContextLost()) renderer.forceContextLoss()
    },
    sunFrom(turn) { const a = turn - 0.95; sun.position.set(Math.cos(a) * 130, 190, Math.sin(a) * 130); renderer.shadowMap.needsUpdate = true },
  }
}
const halfSpan = (r: Road3) => Math.hypot(r.box.hi[0] - r.box.lo[0], r.box.hi[2] - r.box.lo[2], r.box.hi[1]) / 2 + 24
