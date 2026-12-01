// Worm News page script: the ink field (undulating shelves and inkwork borders along the text column) and the
// reveal of an essay's sections. It enhances pages that are complete without it.
//
// The fragment shader is the one in frontend/src/components/twilight-fog.ts, unchanged; it runs here on raw WebGL
// (a full-screen triangle) instead of three.js, so the page no longer carries half a megabyte of script.
// With prefers-reduced-motion the field is drawn still (redrawn on scroll and resize only).

const vertexShader = `
  attribute vec2 position;
  varying vec2 vUv;
  void main() {
    vUv = position * 0.5 + 0.5;
    gl_Position = vec4(position, 0.0, 1.0);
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

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)')

/** The field's clock carries over from page to page within a visit, as it did when the site was one page. */
function startTime() {
  try {
    const kept = Number(sessionStorage.getItem('wn-ink-t0'))
    if (kept > 0 && Date.now() - kept < 6 * 3600 * 1000) return kept
    const now = Date.now()
    sessionStorage.setItem('wn-ink-t0', String(now))
    return now
  } catch {
    return Date.now()
  }
}

function compile(gl, type, source) {
  const shader = gl.createShader(type)
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader)
    gl.deleteShader(shader)
    throw new Error(`ink field: shader did not compile: ${log}`)
  }
  return shader
}

function inkField() {
  const canvas = document.createElement('canvas')
  canvas.className = 'ink-field'
  canvas.setAttribute('aria-hidden', 'true')
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' })
  if (!gl) return // no WebGL: the paper stays plain
  const program = gl.createProgram()
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, vertexShader))
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragmentShader))
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`ink field: ${gl.getProgramInfoLog(program)}`)
  gl.useProgram(program)

  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const position = gl.getAttribLocation(program, 'position')
  gl.enableVertexAttribArray(position)
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)

  const uTime = gl.getUniformLocation(program, 'uTime')
  const uScroll = gl.getUniformLocation(program, 'uScroll')
  const uResolution = gl.getUniformLocation(program, 'uResolution')

  const t0 = startTime()
  let frame = 0

  function resize() {
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5)
    canvas.width = Math.round(window.innerWidth * ratio)
    canvas.height = Math.round(window.innerHeight * ratio)
    gl.viewport(0, 0, canvas.width, canvas.height)
    // The shader measures in CSS pixels, as it did under three.js.
    gl.uniform2f(uResolution, window.innerWidth, window.innerHeight)
  }

  function draw() {
    gl.uniform1f(uTime, (Date.now() - t0) / 1000)
    gl.uniform1f(uScroll, window.scrollY)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  function tick() {
    draw()
    frame = requestAnimationFrame(tick)
  }

  function still() {
    cancelAnimationFrame(frame)
    frame = 0
    draw()
  }

  resize()
  document.body.prepend(canvas)
  window.addEventListener('resize', () => {
    resize()
    if (!frame) draw()
  })
  window.addEventListener('scroll', () => {
    if (!frame) draw()
  }, { passive: true })
  const choose = () => (reduceMotion.matches ? still() : frame || tick())
  reduceMotion.addEventListener?.('change', choose)
  // A hidden tab stops drawing.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      cancelAnimationFrame(frame)
      frame = 0
    } else {
      choose()
    }
  })
  choose()
}

function revealSections() {
  const sections = document.querySelectorAll('.essay-section')
  if (!sections.length) return
  if (!('IntersectionObserver' in window)) {
    sections.forEach(section => section.classList.add('visible'))
    return
  }
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.isIntersecting) {
        entry.target.classList.add('visible')
        observer.unobserve(entry.target)
      }
    }
  }, { threshold: 0.1, rootMargin: '0px 0px -10% 0px' })
  sections.forEach(section => observer.observe(section))
}

revealSections()
try {
  inkField()
} catch (error) {
  console.warn(String(error))
}
