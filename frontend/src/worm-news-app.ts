/**
 * Worm News App
 *
 * White paper with angry spirits beneath.
 * The reading is the surface; the restlessness is below.
 */

import { LitElement, html, css, type CSSResult } from 'lit'
import { customElement } from 'lit/decorators.js'

import './index.css'
import './components/twilight-fog.ts'
import './components/prufrock-essay.ts'

let wormStyleSheet: CSSStyleSheet | null = null

@customElement('worm-news-app')
export class WormNewsApp extends LitElement {
  createRenderRoot() {
    return this
  }

  private adoptStyles() {
    if (!wormStyleSheet) {
      wormStyleSheet = new CSSStyleSheet()
      wormStyleSheet.replaceSync((WormNewsApp.styles as CSSResult).cssText)
    }
    if (!document.adoptedStyleSheets.includes(wormStyleSheet)) {
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, wormStyleSheet]
    }
  }

  connectedCallback(): void {
    super.connectedCallback()
    this.adoptStyles()
  }

  static styles = css`
    worm-news-app {
      display: block;
      min-height: 100vh;
      position: relative;
    }

    .site-mark {
      position: fixed;
      bottom: 20px;
      right: 20px;
      font-family: var(--wn-font-display);
      font-size: 0.7rem;
      color: var(--wn-color-muted);
      opacity: 0.5;
      letter-spacing: 0.12em;
      text-transform: lowercase;
      z-index: 10;
      pointer-events: none;
    }

    @media (max-width: 600px) {
      .site-mark {
        bottom: 12px;
        right: 12px;
        font-size: 0.6rem;
      }
    }
  `

  render() {
    return html`
      <twilight-fog></twilight-fog>
      <main>
        <prufrock-essay></prufrock-essay>
      </main>
      <div class="site-mark">worm news</div>
    `
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'worm-news-app': WormNewsApp
  }
}
