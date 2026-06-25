/**
 * Essay Renderer Component
 *
 * Generic essay display component that receives essay data as props.
 * Preserves all styling and animations from the original prufrock-essay.ts.
 */

import { LitElement, html, css, nothing } from 'lit'
import { customElement, property, state } from 'lit/decorators.js'
import { unsafeHTML } from 'lit/directives/unsafe-html.js'
import type { EssayData } from '../../../content/_schema.js'

@customElement('essay-renderer')
export class EssayRenderer extends LitElement {
  @property({ type: Object }) essay?: EssayData
  @state() private visibleSections: Set<string> = new Set()
  private observer?: IntersectionObserver

  static styles = css`
    :host {
      display: block;
      position: relative;
      z-index: 1;
    }

    .essay-container {
      max-width: 640px;
      margin: 0 auto;
      padding: 0 24px;
      padding-bottom: 20vh;
      /* Subtle frosted glass effect for readability */
      background: linear-gradient(
        to bottom,
        rgba(255, 255, 255, 0) 0%,
        rgba(255, 255, 255, 0.7) 15%,
        rgba(255, 255, 255, 0.7) 85%,
        rgba(255, 255, 255, 0) 100%
      );
      padding-left: 48px;
      padding-right: 48px;
      position: relative;
    }

    /* Massive breathing room before the piece begins */
    .essay-header {
      padding-top: 20vh;
      padding-bottom: 10vh;
      text-align: center;
    }

    .essay-title {
      font-family: var(--wn-font-display);
      font-size: clamp(2.2rem, 5vw, 3.2rem);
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

    /* Sections */
    .essay-section {
      margin-bottom: 6vh;
      opacity: 0;
      transform: translateY(24px);
      transition: opacity 0.7s ease, transform 0.7s ease;
    }

    .essay-section.visible {
      opacity: 1;
      transform: translateY(0);
    }

    .section-header {
      margin: 0 0 2.5rem 0;
      padding-top: 5vh;
      text-align: center;
    }

    .section-header:first-of-type {
      padding-top: 0;
    }

    .section-numeral {
      font-family: var(--wn-font-sans);
      font-size: 0.75rem;
      font-weight: 500;
      color: var(--wn-color-muted);
      letter-spacing: 0.25em;
      margin-bottom: 0.75rem;
      display: block;
    }

    .section-title {
      font-family: var(--wn-font-sans);
      font-size: clamp(0.85rem, 1.8vw, 0.95rem);
      font-weight: 400;
      color: var(--wn-color-text);
      margin: 0;
      line-height: 1.4;
      letter-spacing: 0.02em;
    }

    /* Prose */
    p {
      font-family: var(--wn-font-body);
      font-size: clamp(1rem, 2vw, 1.1rem);
      line-height: 1.8;
      color: var(--wn-color-ink);
      margin: 0 0 1.4rem 0;
      text-align: left;
      hyphens: auto;
    }

    /* Emphasis styling */
    em {
      font-style: italic;
    }

    /* Inline quotes - styled with curly quotes */
    .q {
      quotes: """ """ "'" "'";
    }

    .q::before {
      content: open-quote;
      font-family: var(--wn-font-display);
      font-size: 1.1em;
      color: var(--wn-color-ink);
    }

    .q::after {
      content: close-quote;
      font-family: var(--wn-font-display);
      font-size: 1.1em;
      color: var(--wn-color-ink);
    }

    /* Block quotes - indented, no decorative marks */
    blockquote {
      margin: 2rem 0 2rem 1.5rem;
      padding-left: 1.5rem;
      border-left: 2px solid var(--wn-color-accent);
      font-style: italic;
    }

    blockquote p {
      color: var(--wn-color-ink);
      margin-bottom: 0;
    }

    /* Fragment indicator */
    .fragment-note {
      font-family: var(--wn-font-body);
      font-size: 0.9rem;
      color: var(--wn-color-muted);
      font-style: italic;
      margin-top: 2rem;
    }

    /* Animations */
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

    /* Responsive */
    @media (max-width: 480px) {
      .essay-container {
        padding: 0 20px;
        padding-left: 28px;
        padding-right: 28px;
      }

      .essay-header {
        padding-top: 12vh;
        padding-bottom: 6vh;
      }

      blockquote {
        margin-left: 0;
      }
    }
  `

  connectedCallback() {
    super.connectedCallback()
  }

  firstUpdated() {
    this.setupIntersectionObserver()
  }

  disconnectedCallback() {
    super.disconnectedCallback()
    this.observer?.disconnect()
  }

  updated(changedProperties: Map<string, unknown>) {
    // Re-setup observer when essay changes
    if (changedProperties.has('essay')) {
      this.visibleSections = new Set()
      this.observer?.disconnect()
      this.setupIntersectionObserver()
    }
  }

  private setupIntersectionObserver() {
    this.observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          const id = entry.target.getAttribute('data-section')
          if (id && entry.isIntersecting) {
            this.visibleSections = new Set([...this.visibleSections, id])
          }
        })
      },
      {
        threshold: 0.1,
        rootMargin: '0px 0px -10% 0px'
      }
    )

    this.updateComplete.then(() => {
      const sections = this.shadowRoot?.querySelectorAll('.essay-section')
      sections?.forEach((section) => this.observer?.observe(section))
    })
  }

  private isVisible(id: string): boolean {
    return this.visibleSections.has(id)
  }

  render() {
    if (!this.essay) return nothing

    return html`
      <article class="essay-container">
        <header class="essay-header">
          <h1 class="essay-title">${this.essay.title}</h1>
        </header>

        ${this.essay.sections.map(
          (section) => html`
            <section
              class="essay-section ${this.isVisible(section.id) ? 'visible' : ''}"
              data-section="${section.id}"
            >
              <header class="section-header">
                <span class="section-numeral">${section.numeral}</span>
                <h2 class="section-title">${section.title}</h2>
              </header>
              <div class="section-content">
                ${unsafeHTML(section.content)}
              </div>
            </section>
          `
        )}
      </article>
    `
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'essay-renderer': EssayRenderer
  }
}
