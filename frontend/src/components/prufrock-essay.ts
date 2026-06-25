/**
 * Prufrock Essay Component
 *
 * The reading experience for "prufrock in mexico city"
 * White background, dark text, styled quotations.
 */

import { LitElement, html, css } from 'lit'
import { customElement, state } from 'lit/decorators.js'

@customElement('prufrock-essay')
export class PrufrockEssay extends LitElement {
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
    return html`
      <article class="essay-container">
        <header class="essay-header">
          <h1 class="essay-title">[draft] prufrock in mexico city</h1>
        </header>

        <section
          class="essay-section ${this.isVisible('s1') ? 'visible' : ''}"
          data-section="s1"
        >
          <header class="section-header">
            <span class="section-numeral">I</span>
            <h2 class="section-title">writing for you?</h2>
          </header>
          <p>
            <em>You</em> doesn't exist for me. <em>You</em> is a void. Fuck <em>You</em>.
            I don't want to write for anyone anymore (here I am).
          </p>
          <p>
            In memory I see the Golden Gate Bridge in the far-distance, parallax-shifting,
            coming in and out of view, hills and tunnels between me and its rust-red beauty.
            No cars now. A desolate vista. Fogged over. Crowded with scapegoats for my
            self-pitying little vignette, impotent rage of the exiled yuppie: all of the
            strivers and midwits of San Francisco, milling around on the bridge. So many.
            I had not thought the Machine God had summoned so many fucking idiots. I manifest
            The Big One. May all of you tumble into the waters. May you survive, miraculously,
            and may you float down to San Diego or Baja or some other fucking place.
          </p>
          <p>
            Sometimes I yearn for the apocalypse. I cannot speak.
            <span class="q">I am like an idiot. My mind is so empty.</span>
          </p>
          <p>
            In the first seasons of love I never think it will come to this.
            <span class="q">Love</span> here for a city. For a way of being.
            Someone knows me here, 6,500 miles away, at the supermarket.
            I feel like a ghost. What am I doing here? What am I doing anywhere?
            Near the Japanese Tea Garden, skating around with L., I felt like every moment
            I had ever lived had pointed to this one—the dewy green, the cool of the air,
            rubber wheels over cracked concrete. Walking up a hill to see the city below.
            Fading away now—I can't think of it now—pain.
          </p>
        </section>

        <section
          class="essay-section ${this.isVisible('s2') ? 'visible' : ''}"
          data-section="s2"
        >
          <header class="section-header">
            <span class="section-numeral">II</span>
            <h2 class="section-title">Wifeless in Mexico City</h2>
          </header>
          <p>
            My main observation of self-imposed exile is that while it may prevent ICE
            from getting you, you remain at the mercy of your own bottomless self-pity
            (the general <em>you</em> here is probably speaking to a rather specific subject).
            San Francisco to Las Vegas, Las Vegas to New York, and then France, Switzerland,
            France again, Buenos Aires, Uruguay, Mexico City, Uruguay again… sobbing in bed
            last night, I told my wife, Lucy,
            <span class="q">I'm sick of all this flying around.</span>
          </p>
          <p>
            Every now and then there are euphoric highs, or even just subdued states of calm
            where I can access the glamour and privilege that are certainly present in my
            experience. I've walked around Paris with the love of my life, and—cliché though
            it is—enjoyed a dinner cruise on the Seine (we were the photographer's favorite).
            I've biked from CERN through the center of Geneva out to its suburbs—gently sloping
            hills, old European facades, winding bike paths weaving through the city. I've
            camped on the miserably rainy grounds of a French château and seen the rolling
            hills of Aiguá in the center of Uruguay. I've been to a parillada where the owner
            keeps a shotgun and a revolver under the bar and tells you
            <span class="q">just come back and pay tomorrow if you didn't bring cash.</span>
            I have stumbled upon a Japanese restaurant in Mexico City and practically kissed
            the ground, lamenting the culinary poverty of Montevideo, my first home and my
            most beloved backwater. I have seen more of the world in three months than most
            people see in their lives, and mostly I just wish my travels would end.
          </p>
          <p>
            It's embarrassing to quote Gil Scott-Heron when you were introduced to him by
            <em>My Beautiful Dark Twisted Fantasy</em>, but:
          </p>
          <blockquote>
            <p>All I want is a good home and a wife<br>
            And children and some food to feed them every night</p>
          </blockquote>
          <p>
            During one of my stints in Mexico City, apart from my wife, I stayed in a
            long-term hotel geared towards tourists and corporate travelers. One afternoon,
            after trying and failing to buy a guitar, I sat on the roof and read some essays
            by Walter Benjamin. In one of them he talks about collecting books (assuring you
            with a smile that it is freakish behavior to collect books). Over the course of
            the essay, he narrates his past collecting and the ongoing process of unpacking—after
            two long years of constant migration—his library, which he has been dragging along
            in wooden crates.
          </p>
          <p>
            I felt bereft on that rooftop.
            <span class="q">Hold fast to what remains of you,</span> my wife loves to repeat.
            My grip feels slack. So much has slipped through my fingers. Family, friends,
            lovers, cities and ecologies. I live in awe of Benjamin. I am always sad when
            I think about him—his death is never too far away. Even more unsettling, then,
            the intense cheerfulness and sardonic joie de vivre in his earlier works.
            He clung to life. He made it sing. And then he couldn't do it anymore.
          </p>
          <p>
            Most days I feel like I am no Benjamin. I have no collection of books following
            me around. I have, frequently, a loose sense of myself and my future. I orbit
            around anchoring points: my wife, my loved ones, people who need me, who would
            be sad if I disappeared. I have this sense of a fate that I must see through.
            Technical work. Unfinished tasks. Children, one day. I would like to write a book.
            I would like my loved ones to know a Veronica who is more than a puddle of tears.
          </p>
          <p>
            Do you see the irony? Lachrymose reflections atop a semi-luxury high-rise in
            Mexico City. Lament of the yuppie exile. In the distance, a perfume ad taking
            up one side of a multi-story building. Mexico City sprawling all around, endless
            and bottomless as far I was concerned. That night I walked around the leafy, warmly
            lit streets and listened to sad country songs. I am generally depressive but
            actually quite happy in these moments—anonymous in a crowd, lost in thought,
            listening to Mickey Newbury or Townes Van Zandt lament the drug-soaked, failing
            remnants of a life. Their voices are so tired. They remind me that I still exist.
            <blockquote>
              <p>Some look like they'll cry forever—tell me what their laughter means.</p>
            </blockquote>
          </p>
        </section>

        <section
          class="essay-section ${this.isVisible('s3') ? 'visible' : ''}"
          data-section="s3"
        >
          <header class="section-header">
            <span class="section-numeral">III</span>
            <h2 class="section-title">Bees</h2>
          </header>
          <p>
            The trash cans near the Basilica de la Guadalupe were overflowing when I went
            with Lucy.
          </p>
          <p class="fragment-note">
            [to be continued]
          </p>
        </section>
      </article>
    `
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'prufrock-essay': PrufrockEssay
  }
}
