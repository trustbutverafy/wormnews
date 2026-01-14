/**
 * Undulating Shelves + Procedural Illumination
 *
 * Gentle organic curves with medieval-inspired geometric borders.
 * All procedural, all in the shader.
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
  uniform float uScroll;
  uniform vec2 uResolution;

  varying vec2 vUv;

  // ---- Noise for organic movement ----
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

  // Distance to a flowing line
  float lineDist(vec2 p, float seed, float time) {
    // The line's x position undulates based on y
    float lineX = 0.0;
    lineX += sin(p.y * 0.008 + time * 0.3 + seed) * 6.0;
    lineX += sin(p.y * 0.015 + time * 0.2 + seed * 2.0) * 4.0;
    lineX += snoise(vec2(p.y * 0.01, time * 0.1 + seed)) * 3.0;

    return abs(p.x - lineX);
  }

  void main() {
    vec2 uv = vUv;
    vec2 pixel = uv * uResolution;

    // Very slow time
    float t = uTime * 0.015;

    // ---- BACKGROUND: Undulating color bands ----

    vec3 color0 = vec3(0.98, 0.96, 0.93);
    vec3 color1 = vec3(0.95, 0.91, 0.86);
    vec3 color2 = vec3(0.91, 0.86, 0.80);
    vec3 color3 = vec3(0.86, 0.80, 0.74);
    vec3 color4 = vec3(0.82, 0.75, 0.70);
    vec3 color5 = vec3(0.78, 0.72, 0.68);

    float wave = 0.0;
    wave += sin(uv.x * 3.0 + uv.y * 2.0 + t * 0.3) * 0.4;
    wave += sin(uv.y * 4.0 - uv.x * 1.5 + t * 0.2 + 1.0) * 0.3;
    wave += sin(uv.x * 2.0 + uv.y * 5.0 - t * 0.25 + 2.0) * 0.2;
    wave += sin(uv.x * 7.0 + uv.y * 3.0 + t * 0.4) * 0.1;
    wave = wave * 0.5 + 0.5;

    vec3 bgColor;
    if (wave < 0.2) bgColor = color0;
    else if (wave < 0.35) bgColor = color1;
    else if (wave < 0.5) bgColor = color2;
    else if (wave < 0.65) bgColor = color3;
    else if (wave < 0.8) bgColor = color4;
    else bgColor = color5;

    // ---- INKWORK LINES ----

    // Calculate text column bounds
    float columnWidth = min(640.0, uResolution.x - 48.0);
    float columnLeft = (uResolution.x - columnWidth) * 0.5;
    float columnRight = columnLeft + columnWidth;

    // Vertical fade
    float vertFade = smoothstep(0.0, 0.18, uv.y) * smoothstep(1.0, 0.82, uv.y);

    // Scroll affects the y coordinate for parallax
    float scrollY = pixel.y + uScroll * 0.3;

    // Ink color
    vec3 inkColor = vec3(0.35, 0.15, 0.12);

    float inkMask = 0.0;

    // Left border - confident brushstrokes
    float leftEdge = columnLeft - 12.0;
    vec2 leftP = vec2(pixel.x - leftEdge, scrollY);

    for (float i = 0.0; i < 3.0; i++) {
      float dist = lineDist(leftP, i * 3.14159, uTime * 0.08);
      // Solid line thickness with subtle breathing
      float thickness = 1.2 + sin(uTime * 0.25 + i * 2.0) * 0.3;
      // Sharp edges - confident strokes
      float line = step(dist, thickness);
      // Fade lines based on distance from edge
      float edgeFade = smoothstep(35.0, 5.0, abs(leftP.x));
      inkMask += line * edgeFade * (0.35 - i * 0.1);
    }

    // Right border - mirror
    float rightEdge = columnRight + 12.0;
    vec2 rightP = vec2(rightEdge - pixel.x, scrollY);

    for (float i = 0.0; i < 3.0; i++) {
      float dist = lineDist(rightP, i * 3.14159 + 1.0, uTime * 0.08);
      float thickness = 1.2 + sin(uTime * 0.25 + i * 2.0 + 1.5) * 0.3;
      float line = step(dist, thickness);
      float edgeFade = smoothstep(35.0, 5.0, abs(rightP.x));
      inkMask += line * edgeFade * (0.35 - i * 0.1);
    }

    inkMask *= vertFade;
    inkMask = clamp(inkMask, 0.0, 0.5);

    // ---- COMPOSITE ----

    vec3 finalColor = mix(bgColor, inkColor, inkMask);

    gl_FragColor = vec4(finalColor, 1.0);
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
    window.addEventListener('scroll', this.handleScroll, { passive: true })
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
    window.removeEventListener('scroll', this.handleScroll)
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
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
    container.appendChild(this.renderer.domElement)

    const geometry = new THREE.PlaneGeometry(2, 2)
    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        uTime: { value: 0 },
        uScroll: { value: 0 },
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

  private handleScroll = () => {
    if (this.material) {
      this.material.uniforms.uScroll.value = window.scrollY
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
