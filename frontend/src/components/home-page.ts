/**
 * Home Page Component
 *
 * Lists available essays. Clean, centered, breathing room.
 */

import { LitElement, html, css } from 'lit'
import { customElement, state } from 'lit/decorators.js'
import type { EssayMeta } from '../../../content/_schema.js'

@customElement('home-page')
export class HomePage extends LitElement {
  @state() private essays: EssayMeta[] = []

  static styles = css`
    :host {
      display: block;
      position: relative;
      z-index: 1;
    }

    .home-container {
      max-width: 640px;
      margin: 0 auto;
      padding: 0 48px;
      padding-bottom: 20vh;
      background: linear-gradient(
        to bottom,
        rgba(255, 255, 255, 0) 0%,
        rgba(255, 255, 255, 0.7) 15%,
        rgba(255, 255, 255, 0.7) 85%,
        rgba(255, 255, 255, 0) 100%
      );
    }

    .home-header {
      padding-top: 20vh;
      padding-bottom: 12vh;
      text-align: center;
    }

    .site-title {
      font-family: var(--wn-font-display);
      font-size: clamp(2.4rem, 5vw, 3.4rem);
      font-weight: 400;
      font-style: italic;
      color: var(--wn-color-ink);
      margin: 0;
      letter-spacing: 0.01em;
      line-height: 1.15;
      opacity: 0;
      transform: translateY(16px);
      animation: fadeInUp 1s ease forwards;
      animation-delay: 0.2s;
    }

    .essay-list {
      list-style: none;
      padding: 0;
      margin: 0;
    }

    .essay-item {
      margin-bottom: 4rem;
      text-align: center;
      opacity: 0;
      transform: translateY(16px);
      animation: fadeInUp 0.7s ease forwards;
    }

    .essay-item:nth-child(1) { animation-delay: 0.5s; }
    .essay-item:nth-child(2) { animation-delay: 0.7s; }
    .essay-item:nth-child(3) { animation-delay: 0.9s; }
    .essay-item:nth-child(4) { animation-delay: 1.1s; }

    .essay-link {
      text-decoration: none;
      display: block;
    }

    .essay-title {
      font-family: var(--wn-font-display);
      font-size: clamp(1.4rem, 3vw, 1.8rem);
      font-weight: 400;
      font-style: italic;
      color: var(--wn-color-ink);
      margin: 0 0 0.4rem 0;
      line-height: 1.3;
      transition: color var(--wn-transition-fast);
    }

    .essay-link:hover .essay-title {
      color: var(--wn-color-accent);
    }

    .essay-description {
      font-family: var(--wn-font-sans);
      font-size: 0.85rem;
      color: var(--wn-color-muted);
      letter-spacing: 0.04em;
      margin: 0;
    }

    @keyframes fadeInUp {
      from {
        opacity: 0;
        transform: translateY(16px);
      }
      to {
        opacity: 1;
        transform: translateY(0);
      }
    }

    @media (max-width: 480px) {
      .home-container {
        padding-left: 28px;
        padding-right: 28px;
      }

      .home-header {
        padding-top: 12vh;
        padding-bottom: 6vh;
      }
    }
  `

  connectedCallback() {
    super.connectedCallback()
    this.loadEssays()
  }

  private async loadEssays() {
    try {
      const module = await import(/* @vite-ignore */ 'virtual:essays')
      // Sort by date, newest first
      this.essays = (module.essays as EssayMeta[]).sort(
        (a, b) => b.date.localeCompare(a.date)
      )
    } catch (err) {
      console.error('Failed to load essays', err)
    }
  }

  render() {
    return html`
      <div class="home-container">
        <header class="home-header">
          <h1 class="site-title">worm news</h1>
        </header>
        <ul class="essay-list">
          ${this.essays.map(
            (essay) => html`
              <li class="essay-item">
                <a class="essay-link" href="/${essay.slug}">
                  <h2 class="essay-title">${essay.title}</h2>
                  ${essay.description
                    ? html`<p class="essay-description">${essay.description}</p>`
                    : ''}
                </a>
              </li>
            `
          )}
        </ul>
      </div>
    `
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'home-page': HomePage
  }
}
