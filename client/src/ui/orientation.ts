// Landscape gate (mobile only).
//
// The colony is a wide, tilted-isometric field. Portrait shows a sliver of it —
// the camera has a fixed VERTICAL field of view, so a tall viewport buys height
// nobody needs and throws away the width the game is actually played across.
// Rather than degrade the layout twice, mobile asks for the phone to be turned.
//
// There is no way to force this. The Screen Orientation Lock API only works
// from fullscreen, and iOS Safari does not implement it at all — so the honest
// implementation is: try to lock where it exists, and otherwise put up a card
// asking the player to rotate. Desktop never sees any of it.

const PORTRAIT = '(orientation: portrait)';

export class OrientationGate {
  private readonly card: HTMLElement;
  private readonly media: MediaQueryList;

  constructor(host: HTMLElement) {
    this.card = document.createElement('div');
    this.card.className = 'rotate-gate';
    this.card.innerHTML = `
      <div class="rotate-icon" aria-hidden="true"></div>
      <div class="rotate-title">Turn your phone</div>
      <div class="rotate-sub">The Red Hollow is played in landscape</div>`;
    host.appendChild(this.card);

    this.media = window.matchMedia(PORTRAIT);
    // addEventListener on MediaQueryList is unsupported on older WebKit, which
    // is exactly the population this gate exists for — fall back rather than
    // throw and take the rest of the boot with it.
    if (typeof this.media.addEventListener === 'function') {
      this.media.addEventListener('change', () => this.sync());
    } else {
      window.addEventListener('resize', () => this.sync());
      window.addEventListener('orientationchange', () => this.sync());
    }

    void this.requestLock();
    this.sync();
  }

  /** Best effort: works on Android Chrome once fullscreen, no-op elsewhere. */
  private async requestLock(): Promise<void> {
    const orientation = screen.orientation as
      | (ScreenOrientation & { lock?: (o: string) => Promise<void> })
      | undefined;
    try {
      await orientation?.lock?.('landscape');
    } catch {
      /* not permitted outside fullscreen, and absent on iOS — the card covers it */
    }
  }

  private sync(): void {
    this.card.classList.toggle('on', this.media.matches);
  }
}
