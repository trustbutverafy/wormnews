/**
 * Breathing Point Cloud
 *
 * Amorphous, high-density points drifting beneath the page.
 * A texture that breathes but never distracts.
 */

import { LitElement, html, css } from 'lit'
import { customElement } from 'lit/decorators.js'
import * as THREE from 'three'

const vertexShader = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const fragmentShader = `
  precision highp float;

  uniform float uTime;
  uniform vec2 uResolution;

  varying vec2 vUv;

  // Simplex noise for organic movement
  vec3 permute(vec3 x) { return mod(((x*34.0)+1.0)*x, 289.0); }

  float snoise(vec2 v) {
    const vec4 C = vec4(0.211324865405187, 0.366025403784439,
                        -0.577350269189626, 0.024390243902439);
    vec2 i  = floor(v + dot(v, C.yy));
    vec2 x0 = v - i + dot(i, C.xx);
    vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
    vec4 x12 = x0.xyxy + C.xxzz;
    x12.xy -= i1;
    i = mod(i, 289.0);
    vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
    vec3 m = max(0.5 - vec3(dot(x0,x0), dot(x12.xy,x12.xy), dot(x12.zw,x12.zw)), 0.0);
    m = m*m;
    m = m*m;
    vec3 x = 2.0 * fract(p * C.www) - 1.0;
    vec3 h = abs(x) - 0.5;
    vec3 ox = floor(x + 0.5);
    vec3 a0 = x - ox;
    m *= 1.79284291400159 - 0.85373472095314 * (a0*a0 + h*h);
    vec3 g;
    g.x  = a0.x  * x0.x  + h.x  * x0.y;
    g.yz = a0.yz * x12.xz + h.yz * x12.yw;
    return 130.0 * dot(m, g);
  }

  // Hash for point distribution
  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  vec2 hash2(vec2 p) {
    return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453);
  }

  void main() {
    vec2 uv = vUv;
    vec2 p = uv;
    p.x *= uResolution.x / uResolution.y;

    float t = uTime * 0.04; // Very slow

    // Warm paper base
    vec3 paper = vec3(0.98, 0.97, 0.95);
    vec3 color = paper;

    // Point cloud parameters
    float pointDensity = 0.0;

    // Multiple scales of point grids for depth
    for (float scale = 1.0; scale <= 3.0; scale += 1.0) {
      float gridSize = 60.0 * scale;
      vec2 gridUv = p * gridSize;
      vec2 gridId = floor(gridUv);
      vec2 gridFract = fract(gridUv);

      // Check neighboring cells for points
      for (float dx = -1.0; dx <= 1.0; dx++) {
        for (float dy = -1.0; dy <= 1.0; dy++) {
          vec2 neighbor = vec2(dx, dy);
          vec2 cellId = gridId + neighbor;

          // Random point position within cell
          vec2 pointOffset = hash2(cellId * scale * 0.7);

          // Animate point position with noise
          float noiseX = snoise(cellId * 0.1 + vec2(t * 0.5, 0.0)) * 0.3;
          float noiseY = snoise(cellId * 0.1 + vec2(0.0, t * 0.4)) * 0.3;
          pointOffset += vec2(noiseX, noiseY);

          // Breathing: points drift in and out
          float breath = sin(t * 2.0 + hash(cellId) * 6.28) * 0.5 + 0.5;
          float visibility = smoothstep(0.3, 0.7, breath);

          // Distance to point
          vec2 pointPos = neighbor + pointOffset;
          float dist = length(gridFract - pointPos);

          // Point size varies with breath and depth
          float baseSize = 0.02 + hash(cellId * 1.3) * 0.035;
          float size = baseSize * (0.7 + breath * 0.3) / scale;

          // Soft point falloff
          float point = smoothstep(size, size * 0.3, dist);
          point *= visibility;

          // Depth affects opacity - further = fainter
          float depthFade = 1.0 / scale;

          pointDensity += point * depthFade * 0.4;
        }
      }
    }

    // Point color - darker, more presence
    vec3 pointColor = vec3(0.25, 0.23, 0.22);

    // Color variation based on position
    float colorVar = snoise(p * 2.0 + t * 0.1) * 0.5 + 0.5;
    pointColor = mix(pointColor, vec3(0.35, 0.20, 0.18), colorVar * 0.3);

    // Apply points to paper
    color = mix(color, pointColor, pointDensity * 0.7);

    // Extremely subtle paper grain
    float grain = hash(uv * 800.0 + t * 0.1);
    color += (grain - 0.5) * 0.008;

    gl_FragColor = vec4(color, 1.0);
  }
`

@customElement('twilight-fog')
export class TwilightFog extends LitElement {
  private scene?: THREE.Scene
  private camera?: THREE.OrthographicCamera
  private renderer?: THREE.WebGLRenderer
  private material?: THREE.ShaderMaterial
  private animationId?: number
  private startTime = Date.now()

  static styles = css`
    :host {
      position: fixed;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      z-index: -1;
      pointer-events: none;
    }

    canvas {
      display: block;
      width: 100%;
      height: 100%;
    }
  `

  connectedCallback() {
    super.connectedCallback()
    this.startTime = Date.now()
  }

  firstUpdated() {
    this.initThree()
    this.animate()
    window.addEventListener('resize', this.handleResize)
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    if (this.animationId) {
      cancelAnimationFrame(this.animationId)
    }
    window.removeEventListener('resize', this.handleResize)
    this.renderer?.dispose()
  }

  private initThree() {
    const container = this.shadowRoot?.querySelector('.canvas-container')
    if (!container) return

    this.scene = new THREE.Scene()
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)

    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      alpha: false,
      powerPreference: 'low-power'
    })
    this.renderer.setSize(window.innerWidth, window.innerHeight)
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    container.appendChild(this.renderer.domElement)

    const geometry = new THREE.PlaneGeometry(2, 2)
    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        uTime: { value: 0 },
        uResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) }
      }
    })

    const mesh = new THREE.Mesh(geometry, this.material)
    this.scene.add(mesh)
  }

  private animate = () => {
    this.animationId = requestAnimationFrame(this.animate)

    if (this.material && this.renderer && this.scene && this.camera) {
      const elapsed = (Date.now() - this.startTime) / 1000
      this.material.uniforms.uTime.value = elapsed
      this.renderer.render(this.scene, this.camera)
    }
  }

  private handleResize = () => {
    if (this.renderer && this.material) {
      this.renderer.setSize(window.innerWidth, window.innerHeight)
      this.material.uniforms.uResolution.value.set(window.innerWidth, window.innerHeight)
    }
  }

  render() {
    return html`<div class="canvas-container"></div>`
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'twilight-fog': TwilightFog
  }
}
