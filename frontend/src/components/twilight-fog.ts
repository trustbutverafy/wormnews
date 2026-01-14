/**
 * Undulating Shelves
 *
 * Gentle, organic curves flowing across the page.
 * Cel-shaded, minimal, like wavy plywood furniture.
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

  void main() {
    vec2 uv = vUv;
    float aspect = uResolution.x / uResolution.y;

    // Very slow time
    float t = uTime * 0.015;

    // Palette - subtle warm tones, barely different from each other
    vec3 color0 = vec3(0.98, 0.97, 0.95);  // warm white (paper)
    vec3 color1 = vec3(0.95, 0.93, 0.90);  // slightly darker
    vec3 color2 = vec3(0.92, 0.89, 0.85);  // warm sand
    vec3 color3 = vec3(0.88, 0.85, 0.80);  // deeper sand

    // Create flowing wave field
    // Multiple sine waves at different frequencies create organic curves
    float wave = 0.0;

    // Primary wave - slow, large
    wave += sin(uv.x * 3.0 + uv.y * 2.0 + t * 0.3) * 0.4;

    // Secondary wave - perpendicular flow
    wave += sin(uv.y * 4.0 - uv.x * 1.5 + t * 0.2 + 1.0) * 0.3;

    // Tertiary wave - adds complexity
    wave += sin(uv.x * 2.0 + uv.y * 5.0 - t * 0.25 + 2.0) * 0.2;

    // Subtle high-frequency detail
    wave += sin(uv.x * 7.0 + uv.y * 3.0 + t * 0.4) * 0.1;

    // Normalize to 0-1 range
    wave = wave * 0.5 + 0.5;

    // Cel-shading: quantize into discrete bands
    vec3 color;
    if (wave < 0.35) {
      color = color0;
    } else if (wave < 0.5) {
      color = color1;
    } else if (wave < 0.65) {
      color = color2;
    } else {
      color = color3;
    }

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
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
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
