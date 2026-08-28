// S1–S7 + cross-cutting states (docs/ui-wireframes.html; R-60..R-63).
// Screen models render FROM the snapshot/authority and route actions back
// through callbacks — no game rules live here (T-10 invariant).

import { HEROES, PLACEABLES, COLONY_MAP, DEFAULT_CONFIG, xpThresholdForLevel } from '@red-hollow/sim';
import type { SimEvent, StateSnapshot } from '@red-hollow/sim';
import type { LeaderboardRow, LobbyView } from '../authority/authority.js';
import { Minimap } from './minimap.js';

export type ScreenId =
  | 'title' | 'lobby' | 'planning' | 'combat' | 'interstitial' | 'defeat' | 'leaderboard';

export interface UICallbacks {
  hostGame(callsign: string): Promise<void>;
  joinGame(callsign: string, code: string): Promise<void>;
  pickClass(cls: string): void;
  ready(): void;
  selectShopItem(type: string | null): void;
  sell(placeableId: string): void;
  spendSkillPoint(choice: string): void;
  recordRun(name: string): void;
  retry(): void;
  mainMenu(): void;
  fetchLeaderboard(): Promise<LeaderboardRow[]>;
  peekProfile(callsign: string): { level: number; lifetimeXp: number } | null;
  setVolume(v: number): void;
}

export interface UIFrame {
  snapshot: StateSnapshot;
  events: SimEvent[];
  lobby: LobbyView | null;
  ownPlayerId: string;
  ownCallsign: string;
  selectedShopItem: string | null;
  ghostValid: boolean | null;
  hoveredPlaceableId: string | null;
  now: number;
}

const CLASS_INFO: Record<string, { name: string; desc: string; img: string }> = {
  gunslinger: { name: 'Gunslinger', desc: 'longest range · every 4th shot crits', img: '/art/characters/gunslinger-portrait_v1_512.png' },
  rancher: { name: 'Rancher', desc: 'hits 2 targets · lasso slows 3 for 5s', img: '/art/characters/rancher-portrait_v1_512.png' },
  sawbones: { name: 'Sawbones', desc: 'melee tank · 30% damage reduction', img: '/art/characters/sawbones-portrait_v2_512.png' },
};

const SHOP_ITEMS: { type: string; name: string; icon: string }[] = [
  // interim icon: the Colonist's own shop icon is on the art backlog (DEC-030)
  { type: 'colonist', name: 'Colonist', icon: '/art/icons/civilian_v1_256.png' },
  { type: 'spike_trap', name: 'Spike Trap', icon: '/art/icons/spike-trap_v1_256.png' },
  { type: 'dynamite_trap', name: 'Dynamite', icon: '/art/icons/dynamite-trap_v1_256.png' },
  { type: 'turret', name: 'Turret', icon: '/art/icons/auto-turret_v1_256.png' },
  { type: 'med_station', name: 'Med Station', icon: '/art/icons/med-station_v1_256.png' },
];

const ABILITY_ICONS: Record<string, { basic: string; Q: string; E: string }> = {
  gunslinger: { basic: '/art/icons/gs-revolver-shot_v1_256.png', Q: '/art/icons/gs-fan-hammer_v1_256.png', E: '/art/icons/gs-deadeye_v1_256.png' },
  rancher: { basic: '/art/icons/rn-shotgun-blast_v1_256.png', Q: '/art/icons/rn-lasso_v1_256.png', E: '/art/icons/rn-stampede_v1_256.png' },
  sawbones: { basic: '/art/icons/sb-saw-cleave_v1_256.png', Q: '/art/icons/sb-whirl_v1_256.png', E: '/art/icons/sb-bulwark_v1_256.png' },
};

const HOTSPOT_LABEL: Record<string, string> = {
  hs_saloon: 'Saloon', hs_chapel: 'Chapel', hs_homestead: 'Homestead',
};

function el(tag: string, cls?: string, html?: string): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}

export class UIController {
  private root: HTMLElement;
  private screens = new Map<ScreenId, HTMLElement>();
  private current: ScreenId = 'title';
  private toasts: HTMLElement;
  private redFlash: HTMLElement;

  // title
  private callsignInput!: HTMLInputElement;
  private joinCodeInput!: HTMLInputElement;
  private titleError!: HTMLElement;
  private titleProfile!: HTMLElement;
  private titleBoard!: HTMLElement;
  // lobby
  private lobbyCode!: HTMLElement;
  private lobbyPlayers!: HTMLElement;
  private lobbyCards!: HTMLElement;
  private lobbyHint!: HTMLElement;
  // hud
  private hudTop!: HTMLElement;
  private minimap!: Minimap;
  private shopBar!: HTMLElement;
  private readyPanel!: HTMLElement;
  private selfBar!: HTMLElement;
  private deathOverlay!: HTMLElement;
  private levelupOverlay!: HTMLElement;
  private escMenu!: HTMLElement;
  private sellTip!: HTMLElement;
  private ghostNote!: HTMLElement;
  private partyPoolNote!: HTMLElement;
  private howToNote!: HTMLElement;
  private interstitialBanner!: HTMLElement;
  private waveBanner!: HTMLElement;
  private spPrompt!: HTMLElement;
  private waveBannerUntil = 0;
  // defeat
  private defeatPanel!: HTMLElement;
  private partyNameInput!: HTMLInputElement;
  private recordBtn!: HTMLButtonElement;
  private recordCountdown!: HTMLElement;
  private defeatBoard!: HTMLElement;
  private defeatStats!: HTMLElement;
  private recordDeadline: number | null = null;
  private defeatIsHost = false;
  private defeatNow = 0;
  private runRecorded = false;
  private recordedRows: LeaderboardRow[] | null = null;
  // leaderboard
  private boardList!: HTMLElement;
  private boardReturn: ScreenId = 'title';

  levelupOpen = false;
  private ownSkillPoints = 0;
  private ownAbilities: { Q: number; E: number } = { Q: 0, E: 0 };
  /** Allocation the picker cards were last built for. Rebuilding them every
   * frame killed the click: the card under the cursor was replaced between
   * mousedown and mouseup, so the browser fired `click` on the overlay
   * instead of the card and nothing was ever spent (playtest bug). */
  private levelupCardsKey = '';
  escOpen = false;

  constructor(
    root: HTMLElement,
    private readonly cb: UICallbacks,
  ) {
    this.root = root;
    this.toasts = el('div', 'toast-stack overlay');
    this.redFlash = el('div', 'red-flash');
    this.buildTitle();
    this.buildLobby();
    this.buildPlanning();
    this.buildCombat();
    this.buildInterstitial();
    this.buildDefeat();
    this.buildLeaderboard();
    root.appendChild(this.redFlash);
    root.appendChild(this.toasts);
    this.show('title');
  }

  show(id: ScreenId): void {
    this.current = id;
    for (const [sid, e] of this.screens) e.style.display = sid === id ? '' : 'none';
    const inMatch = id === 'planning' || id === 'combat';
    if (this.hudTop) this.hudTop.style.display = inMatch ? '' : 'none';
    if (this.minimap) this.minimap.setVisible(inMatch);
    if (id === 'defeat') {
      this.runRecorded = false;
      this.recordedRows = null;
      this.recordDeadline = null;
    }
  }

  currentScreen(): ScreenId {
    return this.current;
  }

  toast(text: string, kind: 'danger' | 'info' = 'danger'): void {
    // Collapse duplicates and cap the stack — event bursts must not wall the screen.
    const existing = [...this.toasts.children] as HTMLElement[];
    const dup = existing.find((t) => t.dataset.text === text);
    if (dup) {
      const n = Number(dup.dataset.count ?? 1) + 1;
      dup.dataset.count = String(n);
      dup.innerHTML = `${text} <b>×${n}</b>`;
      return;
    }
    while (this.toasts.children.length >= 4) this.toasts.firstChild?.remove();
    const t = el('div', `toast ${kind === 'info' ? 'info' : ''}`, text);
    t.dataset.text = text;
    this.toasts.appendChild(t);
    setTimeout(() => t.remove(), 3200);
  }

  flashRed(): void {
    this.redFlash.classList.add('on');
    setTimeout(() => this.redFlash.classList.remove('on'), 220);
  }

  // ---------------- S1 title ----------------

  private buildTitle(): void {
    const s = el('div', 'screen title-screen');

    // Scene remains pointer-transparent so only the menu receives input.
    const scene = el('div', 'title-scene');
    scene.innerHTML = `
      <div class="tl-layer tl-art" data-par="3"></div>
      <div class="tl-layer tl-monster-glow" data-par="7"></div>
      <div class="tl-layer tl-fog tl-fog-far" data-par="10"></div>
      <div class="tl-layer tl-fog tl-fog-near" data-par="18"></div>
      <div class="tl-layer tl-motes" data-par="14"></div>
      <div class="tl-layer tl-menu-wash"></div>
      <div class="tl-layer tl-vignette"></div>
      <div class="tl-layer tl-grain"></div>
      <div class="tl-frame tl-frame-top"></div>
      <div class="tl-frame tl-frame-bottom"></div>`;
    s.appendChild(scene);

    // --- menu column ---
    const menu = el('div', 'title-menu');

    const crest = el('div', 'tl-crest');
    crest.innerHTML = `
      <span class="tl-crest-mark"><img src="/art/icons/wave-skull_v1_256.png" alt=""></span>`;
    menu.appendChild(crest);

    const logo = el('h1', 'game-logo');
    logo.innerHTML = `<span class="tl-the">The</span> <span class="tl-red">Red</span> <span class="tl-hollow">Hollow</span>`;
    menu.appendChild(logo);

    const rule = el('div', 'tl-rule');
    rule.innerHTML = `<span class="bar"></span><span class="diamond"></span><span class="bar"></span>`;
    menu.appendChild(rule);
    const intro = el('div', 'tl-intro');
    intro.innerHTML = `<span class="game-tagline">Mars Colony Defense Command</span><span class="tl-deck">1&ndash;4 player</span>`;
    menu.appendChild(intro);

    const command = el('div', 'title-command');
    const commandHead = el('div', 'tl-command-head');
    commandHead.innerHTML = `<span>Expedition terminal</span><span class="tl-online"><i></i> network ready</span>`;
    command.appendChild(commandHead);

    const plate = el('div', 'title-account');
    const accountHead = el('div', 'tl-account-head');
    const callsignLabel = el('label', 'tl-label', 'Callsign') as HTMLLabelElement;
    callsignLabel.htmlFor = 'title-callsign';
    accountHead.appendChild(callsignLabel);
    this.titleProfile = el('div', 'title-profile', '');
    accountHead.appendChild(this.titleProfile);
    plate.appendChild(accountHead);
    this.callsignInput = el('input', 'rh-input') as HTMLInputElement;
    this.callsignInput.id = 'title-callsign';
    this.callsignInput.placeholder = 'your callsign';
    this.callsignInput.maxLength = 16;
    this.callsignInput.value = localStorage.getItem('red-hollow/callsign') ?? '';
    this.callsignInput.addEventListener('input', () => this.refreshTitleProfile());
    plate.appendChild(this.callsignInput);
    command.appendChild(plate);

    const actions = el('div', 'title-actions');

    const hostBtn = el('button', 'rh-btn primary', '') as HTMLButtonElement;
    hostBtn.innerHTML = `
      <img class="ico" src="/art/icons/gs-revolver-shot_v1_256.png" alt="">
      <span class="tl-btn-copy"><b>Host Game</b></span>
      <span class="tl-mode">Solo / co-op</span>`;
    hostBtn.addEventListener('click', () => this.submitHost());
    actions.appendChild(hostBtn);

    const joinLabel = el('div', 'tl-section-label');
    joinLabel.innerHTML = `<span>Join an existing crew</span><span></span>`;
    actions.appendChild(joinLabel);

    const joinRow = el('div', 'tl-join-row');
    this.joinCodeInput = el('input', 'rh-input') as HTMLInputElement;
    this.joinCodeInput.placeholder = 'ABC123';
    this.joinCodeInput.maxLength = 8;
    this.joinCodeInput.setAttribute('aria-label', 'Expedition code');
    joinRow.appendChild(this.joinCodeInput);
    const joinBtn = el('button', 'rh-btn', '<span>Join</span><span class="tl-arrow">&#8594;</span>') as HTMLButtonElement;
    joinBtn.addEventListener('click', () => this.submitJoin());
    joinRow.appendChild(joinBtn);
    actions.appendChild(joinRow);

    this.titleError = el('div', 'error-text', '');
    actions.appendChild(this.titleError);

    const lbBtn = el('button', 'rh-btn tl-minor', '') as HTMLButtonElement;
    lbBtn.innerHTML = `<img class="ico" src="/art/icons/skill-star_v1_256.png" alt=""><span>Leaderboard</span><span class="tl-arrow">&#8594;</span>`;
    lbBtn.addEventListener('click', () => void this.openLeaderboard('title'));
    actions.appendChild(lbBtn);

    command.appendChild(actions);
    menu.appendChild(command);
    s.appendChild(menu);

    const omen = el('div', 'tl-omen');
    omen.innerHTML = `<span>Seam activity</span><b>Uncontained</b><i aria-hidden="true"></i>`;
    s.appendChild(omen);

    const footer = el('div', 'tl-footer');
    footer.innerHTML = `<span>Red Hollow Field Office</span><i></i><span>Hold the line until dawn</span>`;
    s.appendChild(footer);

    // --- top-right board preview, real rows (hidden until they load) ---
    this.titleBoard = el('div', 'title-board');
    this.titleBoard.style.display = 'none';
    this.titleBoard.addEventListener('click', () => void this.openLeaderboard('title'));
    s.appendChild(this.titleBoard);

    this.screens.set('title', s);
    this.root.appendChild(s);
    this.startTitleParallax(s);
    this.refreshTitleProfile();
    void this.refreshTitleBoard();
  }

  /** Top-four preview of the real board. Silent on failure — the title screen
   * must never depend on the server being up (the Host button says that). */
  private async refreshTitleBoard(): Promise<void> {
    try {
      const rows = (await this.cb.fetchLeaderboard()).slice(0, 4);
      if (!rows.length) {
        this.titleBoard.style.display = 'none';
        return;
      }
      const own = (localStorage.getItem('red-hollow/callsign') ?? '').trim();
      this.titleBoard.innerHTML =
        `<div class="hd"><img src="/art/icons/wave-skull_v1_256.png" alt="">The Hollow Remembers</div>` +
        rows
          .map((r) => {
            const mine = own && r.members.includes(own) ? ' mine' : '';
            return `<div class="line${mine}"><b>${escapeHtml(r.name)}</b> — wave ${r.wave_reached}</div>`;
          })
          .join('');
      this.titleBoard.style.display = '';
    } catch {
      this.titleBoard.style.display = 'none';
    }
  }

  /** Damped mouse parallax across the scene's depth planes. The loop only
   * spins while the title is on screen and the offset is still settling, so
   * it costs nothing during a match. */
  private startTitleParallax(screen: HTMLElement): void {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const layers = [...screen.querySelectorAll<HTMLElement>('[data-par]')];
    let tx = 0, ty = 0, cx = 0, cy = 0, running = false;
    const step = (): void => {
      if (this.current !== 'title') { running = false; return; }
      cx += (tx - cx) * 0.06;
      cy += (ty - cy) * 0.06;
      for (const l of layers) {
        const d = Number(l.dataset.par);
        // Individual layers own their transform-based ambient animation; the
        // independent translate property adds parallax without cancelling it.
        l.style.translate = `${-cx * d}px ${-cy * d * 0.45}px`;
      }
      if (Math.abs(tx - cx) < 0.0005 && Math.abs(ty - cy) < 0.0005) { running = false; return; }
      requestAnimationFrame(step);
    };
    window.addEventListener('mousemove', (e) => {
      if (this.current !== 'title') return;
      tx = e.clientX / window.innerWidth - 0.5;
      ty = e.clientY / window.innerHeight - 0.5;
      if (!running) { running = true; requestAnimationFrame(step); }
    });
  }

  private refreshTitleProfile(): void {
    const cs = this.callsignInput.value.trim();
    if (!cs) {
      this.titleProfile.textContent = '';
      return;
    }
    const p = this.cb.peekProfile(cs);
    this.titleProfile.textContent = p
      ? `Lv ${p.level} · ${p.lifetimeXp} XP lifetime`
      : 'new callsign';
  }

  private takeCallsign(): string | null {
    const cs = this.callsignInput.value.trim();
    if (!cs) {
      this.titleError.textContent = 'enter a callsign first';
      return null;
    }
    localStorage.setItem('red-hollow/callsign', cs);
    this.titleError.textContent = '';
    return cs;
  }

  private async submitHost(): Promise<void> {
    const cs = this.takeCallsign();
    if (!cs) return;
    try {
      await this.cb.hostGame(cs);
    } catch (err) {
      this.titleError.textContent = String((err as Error).message ?? err);
    }
  }

  private async submitJoin(): Promise<void> {
    const cs = this.takeCallsign();
    if (!cs) return;
    const code = this.joinCodeInput.value.trim().toUpperCase();
    if (!code) {
      this.titleError.textContent = 'enter a join code';
      return;
    }
    try {
      await this.cb.joinGame(cs, code);
    } catch (err) {
      this.titleError.textContent = `join failed: ${String((err as Error).message ?? err)}`;
    }
  }

  // ---------------- S2 lobby ----------------

  private buildLobby(): void {
    const s = el('div', 'screen lobby-screen');
    const panel = el('div', 'rh-panel lobby-panel');
    panel.appendChild(el('div', 'rh-title', 'Muster the posse'));
    const codeRow = el('div', 'join-code-row');
    this.lobbyCode = el('span', 'join-code', '');
    this.lobbyCode.title = 'click to copy';
    this.lobbyCode.addEventListener('click', () => {
      const code = this.lobbyCode.textContent ?? '';
      if (code && code !== 'SOLO') void navigator.clipboard?.writeText(code);
      this.toast('join code copied', 'info');
    });
    codeRow.appendChild(this.lobbyCode);
    this.lobbyHint = el('span', 'hint-text', '');
    codeRow.appendChild(this.lobbyHint);
    panel.appendChild(codeRow);

    this.lobbyCards = el('div', 'class-cards');
    for (const [cls, info] of Object.entries(CLASS_INFO)) {
      const card = el('div', 'class-card');
      card.dataset.cls = cls;
      card.innerHTML = `<img src="${info.img}" alt=""><div class="cls-name">${info.name}</div><div class="cls-desc">${info.desc}</div>`;
      card.addEventListener('click', () => this.cb.pickClass(cls));
      this.lobbyCards.appendChild(card);
    }
    panel.appendChild(this.lobbyCards);

    this.lobbyPlayers = el('div', 'player-list');
    panel.appendChild(this.lobbyPlayers);

    const readyBtn = el('button', 'rh-btn primary', 'Ready') as HTMLButtonElement;
    readyBtn.addEventListener('click', () => this.cb.ready());
    panel.appendChild(readyBtn);
    panel.appendChild(el('div', 'hint-text', ' match starts when all connected players are ready'));

    s.appendChild(panel);
    this.screens.set('lobby', s);
    this.root.appendChild(s);
  }

  private updateLobby(frame: UIFrame): void {
    const lobby = frame.lobby;
    if (!lobby) return;
    this.lobbyCode.textContent = lobby.joinCode ?? 'SOLO';
    this.lobbyHint.textContent = lobby.joinCode
      ? lobby.players.length <= 1 ? '— share this code with your posse' : '— share with friends'
      : 'solo run — in-browser, no server';
    const own = frame.snapshot.players.find((p) => p.id === frame.ownPlayerId);
    for (const card of this.lobbyCards.children) {
      const c = card as HTMLElement;
      c.classList.toggle('picked', own?.heroClass === c.dataset.cls);
    }
    this.lobbyPlayers.innerHTML = '';
    for (const p of lobby.players) {
      const row = el('div', 'player-row');
      row.innerHTML = `<span style="flex:1">${p.callsign}${p.id === frame.ownPlayerId ? ' (you)' : ''}</span>
        <span style="flex:1">${p.heroClass ? CLASS_INFO[p.heroClass]?.name ?? p.heroClass : '—'}</span>
        <span class="${p.ready ? 'ready-yes' : 'ready-no'}">${p.ready ? '✓ ready' : '✗ not ready'}</span>`;
      this.lobbyPlayers.appendChild(row);
    }
  }

  // ---------------- S3 planning HUD ----------------

  private buildPlanning(): void {
    // top bar is shared by S3 and S4 — lives at root, toggled by phase
    this.hudTop = el('div', 'hud-top overlay');
    this.hudTop.style.display = 'none';
    this.root.appendChild(this.hudTop);

    // the minimap is shared by S3 and S4 like the top bar, and lives at root
    // so it survives the screen swap between them
    this.minimap = new Minimap();
    this.minimap.setVisible(false);
    this.root.appendChild(this.minimap.root);

    const s = el('div', 'screen');
    s.style.pointerEvents = 'none';

    this.shopBar = el('div', 'shop-bar overlay');
    for (const item of SHOP_ITEMS) {
      const spec = PLACEABLES[item.type as keyof typeof PLACEABLES];
      const d = el('div', 'shop-item');
      d.dataset.type = item.type;
      d.innerHTML = `<img src="${item.icon}" alt=""><div class="cost">${spec.cost}</div><div class="nm">${item.name}</div>`;
      d.addEventListener('click', () => {
        if (d.classList.contains('unaffordable')) return;
        // the shell owns the toggle — re-clicking a selected card deselects
        this.cb.selectShopItem(item.type);
      });
      this.shopBar.appendChild(d);
    }
    s.appendChild(this.shopBar);

    this.readyPanel = el('div', 'ready-panel overlay');
    const count = el('div', 'ready-count', '');
    this.readyPanel.appendChild(count);
    const btn = el('button', 'rh-btn primary', 'Play') as HTMLButtonElement;
    btn.addEventListener('click', () => this.cb.ready());
    this.readyPanel.appendChild(btn);
    s.appendChild(this.readyPanel);

    this.sellTip = el('div', 'sell-tip', '');
    this.sellTip.style.display = 'none';
    s.appendChild(this.sellTip);

    this.ghostNote = el('div', 'ghost-invalid-note', '');
    s.appendChild(this.ghostNote);

    // party pot reminder: the gold in the top bar is one shared team pool,
    // so a teammate's turret spends your gold too.
    // First planning phase only (the long 60s one): the controls are never
    // taught anywhere else.
    this.howToNote = el('div', 'howto-note');
    this.howToNote.innerHTML = `<div class="howto-title">how to play</div>
      <div><b>W A S D</b> to move</div>
      <div><b>Q</b>, <b>E</b> for special</div>
      <div>tap or hold to shoot</div>`;
    this.howToNote.style.display = 'none';
    s.appendChild(this.howToNote);

    this.partyPoolNote = el('div', 'party-pool-note');
    this.partyPoolNote.innerHTML =
      '<b>shared party gold</b> — every purchase spends the same pot';
    this.partyPoolNote.style.display = 'none';
    s.appendChild(this.partyPoolNote);

    this.screens.set('planning', s);
    this.root.appendChild(s);
  }

  private updateTopBar(frame: UIFrame, mode: 'planning' | 'combat'): void {
    const snap = frame.snapshot;
    const civ = ['hs_saloon', 'hs_chapel', 'hs_homestead']
      .map((id) => {
        const hs = snap.hotspots.find((h) => h.id === id);
        const n = hs?.civilians ?? 0;
        return `<span class="${n === 0 ? 'lost' : ''}">${HOTSPOT_LABEL[id]} ${n}</span>`;
      })
      .join(' <span style="opacity:.4">|</span> ');

    let middle: string;
    if (mode === 'planning') {
      const cfgPlanning =
        snap.wave.number <= 1
          ? DEFAULT_CONFIG.firstWavePlanningSeconds
          : DEFAULT_CONFIG.planningDurationSeconds;
      const remaining = Math.max(0, cfgPlanning - (snap.simElapsed - snap.planningStartedAt));
      const mm = Math.floor(remaining / 60);
      const ss = Math.floor(remaining % 60).toString().padStart(2, '0');
      middle = `<span class="stat hud-timer">⏱ ${mm}:${ss}</span>`;
    } else {
      middle = `<span class="stat"><img class="ico" src="/art/icons/wave-skull_v1_256.png" alt="">monsters left <b>${snap.wave.livingMonsterIds.length + snap.wave.spawnQueue.length}</b></span>`;
    }

    this.hudTop.innerHTML = `
      <span class="stat">Wave <b>${snap.wave.number}</b></span>
      ${middle}
      <span class="stat hud-civ"><img class="ico" src="/art/icons/civilian_v1_256.png" alt="">${civ}</span>
      <span class="stat"><img class="ico" src="/art/icons/scrip-coin_v1_256.png" alt="">gold <b>${snap.team.scrip}</b></span>`;
  }

  private updatePlanning(frame: UIFrame): void {
    this.updateTopBar(frame, 'planning');
    this.minimap.update(frame.snapshot, frame.ownPlayerId, frame.now);
    const snap = frame.snapshot;
    for (const child of this.shopBar.children) {
      const d = child as HTMLElement;
      const type = d.dataset.type!;
      const spec = PLACEABLES[type as keyof typeof PLACEABLES];
      d.classList.toggle('unaffordable', snap.team.scrip < spec.cost);
      d.classList.toggle('selected', frame.selectedShopItem === type);
    }
    this.howToNote.style.display = snap.wave.number <= 1 ? '' : 'none';
    const connected = snap.players.filter((p) => p.connected);
    this.partyPoolNote.style.display = connected.length > 1 ? '' : 'none';
    const readyN = connected.filter((p) => p.ready).length;
    (this.readyPanel.querySelector('.ready-count') as HTMLElement).textContent =
      `${readyN}/${connected.length} ready`;

    if (frame.selectedShopItem && frame.ghostValid === false) {
      this.ghostNote.textContent = 'invalid placement — keep off buildings, tunnel mouths and other defenses';
    } else {
      this.ghostNote.textContent = frame.selectedShopItem ? 'click ground to place · click a defense to sell (50%)' : '';
    }

    // sell tooltip on hovered placeable
    if (frame.hoveredPlaceableId && !frame.selectedShopItem) {
      const pl = snap.placeables.find((p) => p.id === frame.hoveredPlaceableId && p.exists);
      if (pl) {
        this.sellTip.style.display = '';
        this.sellTip.textContent = `SELL ${pl.type.replace('_', ' ')} → +${Math.floor(pl.purchaseCost / 2)} gold (50%)`;
        this.sellTip.onclick = () => this.cb.sell(pl.id);
      }
    } else {
      this.sellTip.style.display = 'none';
    }
  }

  placeSellTip(x: number, y: number): void {
    this.sellTip.style.left = `${x}px`;
    this.sellTip.style.top = `${y}px`;
  }

  rejectGhost(): void {
    this.ghostNote.classList.remove('shake');
    void this.ghostNote.offsetWidth;
    this.ghostNote.classList.add('shake');
  }

  // ---------------- S4 combat HUD ----------------

  private buildCombat(): void {
    const s = el('div', 'screen');
    s.style.pointerEvents = 'none';
    this.selfBar = el('div', 'self-bar overlay');
    s.appendChild(this.selfBar);

    this.deathOverlay = el('div', 'death-overlay');
    this.deathOverlay.style.display = 'none';
    this.deathOverlay.innerHTML = `<div class="big">You went down</div><div class="sub"></div>`;
    s.appendChild(this.deathOverlay);

    this.waveBanner = el('div', 'center-banner');
    this.waveBanner.style.display = 'none';
    s.appendChild(this.waveBanner);

    this.escMenu = el('div', 'esc-menu overlay');
    this.escMenu.style.display = 'none';
    const escPanel = el('div', 'rh-panel');
    escPanel.appendChild(el('div', 'rh-title', 'Hold up'));
    escPanel.appendChild(el('div', 'hint-text', 'the colony does not pause'));
    const vol = el('input') as HTMLInputElement;
    vol.type = 'range'; vol.min = '0'; vol.max = '1'; vol.step = '0.05'; vol.value = '0.7';
    vol.addEventListener('input', () => this.cb.setVolume(Number(vol.value)));
    const volRow = el('div');
    volRow.appendChild(el('span', 'hint-text', 'volume '));
    volRow.appendChild(vol);
    escPanel.appendChild(volRow);
    const resume = el('button', 'rh-btn', 'Back to it') as HTMLButtonElement;
    resume.addEventListener('click', () => this.toggleEsc(false));
    escPanel.appendChild(resume);
    const leaveBtn = el('button', 'rh-btn', 'Leave match') as HTMLButtonElement;
    leaveBtn.addEventListener('click', () => {
      this.toggleEsc(false);
      this.cb.mainMenu();
    });
    escPanel.appendChild(leaveBtn);
    this.escMenu.appendChild(escPanel);
    this.root.appendChild(this.escMenu); // overlays any in-match screen (R-55)

    this.spPrompt = el('div', 'sp-prompt overlay');
    this.spPrompt.style.display = 'none';
    this.spPrompt.addEventListener('click', () => this.toggleLevelup(true));
    this.root.appendChild(this.spPrompt);

    // The picker overlays any in-match screen too: a point banked mid-wave is
    // usually spent in the planning phase that follows, where the combat
    // screen — and anything parented to it — is hidden.
    this.levelupOverlay = el('div', 'levelup-overlay overlay');
    this.levelupOverlay.style.display = 'none';
    this.root.appendChild(this.levelupOverlay);

    this.screens.set('combat', s);
    this.root.appendChild(s);
  }

  toggleEsc(open?: boolean): void {
    this.escOpen = open ?? !this.escOpen;
    this.escMenu.style.display = this.escOpen ? '' : 'none';
  }

  toggleLevelup(open?: boolean): void {
    const next = open ?? !this.levelupOpen;
    if (next && this.ownSkillPoints === 0) {
      // Opening an empty picker reads as a dead key — say why instead.
      this.toast('No skill points to spend — level up first', 'info');
      return;
    }
    this.levelupOpen = next;
    this.levelupOverlay.style.display = this.levelupOpen ? '' : 'none';
    if (this.levelupOpen) this.renderLevelupCards(this.ownAbilities);
    else this.levelupCardsKey = '';
  }

  private updateCombat(frame: UIFrame): void {
    this.updateTopBar(frame, 'combat');
    this.minimap.update(frame.snapshot, frame.ownPlayerId, frame.now);
    const snap = frame.snapshot;
    const hero = snap.heroes.find((h) => h.id === frame.ownPlayerId);
    const player = snap.players.find((p) => p.id === frame.ownPlayerId);
    const profile = snap.profiles.find((pr) => pr.accountId === player?.accountId);
    if (!hero || !profile) return;

    const heroSpec = HEROES[hero.heroClass];
    const icons = ABILITY_ICONS[hero.heroClass]!;
    const xpBase = xpThresholdForLevel(profile.level);
    const xpNext = xpThresholdForLevel(profile.level + 1);
    const xpFrac = Math.min(1, (profile.lifetimeXp - xpBase) / (xpNext - xpBase));

    const slotHtml = (slot: 'basic' | 'Q' | 'E'): string => {
      const key = slot === 'basic' ? 'CLICK' : slot;
      const icon = icons[slot];
      if (slot !== 'basic' && hero.abilities[slot] === 0) {
        return `<div class="slot locked"><img src="${icon}" alt=""><div class="padlock"><img src="/art/icons/state-locked_v1_256.png" style="width:26px;height:26px" alt="locked"></div><span class="keycap">${key}</span></div>`;
      }
      let sweep = '';
      if (slot !== 'basic') {
        const remaining = hero.cooldownUntil[slot] - snap.simElapsed;
        if (remaining > 0) {
          const total = heroSpec.cooldowns[slot];
          const frac = Math.min(1, remaining / total);
          sweep = `<div class="cd-sweep" style="transform: scaleY(${frac.toFixed(3)})">${Math.ceil(remaining)}</div>`;
        }
      }
      const rank = slot !== 'basic' ? `<span class="keycap" style="left:2px;right:auto">r${hero.abilities[slot]}</span>` : '';
      return `<div class="slot"><img src="${icon}" alt="">${sweep}${rank}<span class="keycap">${key}</span></div>`;
    };

    this.selfBar.innerHTML = `
      <img class="self-portrait" src="${CLASS_INFO[hero.heroClass]!.img}" alt="">
      <div class="bars">
        <div class="bar"><div class="fill" style="transform: scaleX(${(hero.hp / hero.maxHp).toFixed(3)})"></div><div class="bar-label">${Math.ceil(hero.hp)} / ${hero.maxHp}</div></div>
        <div class="bar xp"><div class="fill" style="transform: scaleX(${xpFrac.toFixed(3)})"></div></div>
      </div>
      <div class="slots">${slotHtml('basic')}${slotHtml('Q')}${slotHtml('E')}</div>
      <div class="level-chip" style="position:relative"><b>${profile.level}</b>level${profile.skillPoints > 0 ? `<div class="sp-badge" data-badge>${profile.skillPoints}</div>` : ''}</div>`;
    this.selfBar.style.pointerEvents = 'auto';
    const badge = this.selfBar.querySelector('[data-badge]');
    // pointerdown, not click: the self-bar is rebuilt every frame, so the badge
    // node never survives long enough to receive a click (same bug as the cards).
    badge?.addEventListener('pointerdown', () => this.toggleLevelup());

    // death overlay
    if (!hero.alive && hero.respawnAt !== null) {
      this.deathOverlay.style.display = '';
      const secs = Math.max(0, hero.respawnAt - snap.simElapsed);
      (this.deathOverlay.querySelector('.sub') as HTMLElement).textContent =
        `Respawning in ${Math.ceil(secs)}s — spectating your posse`;
    } else {
      this.deathOverlay.style.display = 'none';
    }

    // wave banner fade
    if (this.waveBannerUntil > 0 && frame.now > this.waveBannerUntil) {
      this.waveBanner.style.display = 'none';
      this.waveBannerUntil = 0;
    }
  }

  /** Ability display name for the player's own hero, e.g. 'Fan the Hammer'. */
  private abilityLabel(frame: UIFrame, slot: 'Q' | 'E'): string {
    const hero = frame.snapshot.heroes.find((h) => h.id === frame.ownPlayerId);
    if (!hero) return slot;
    const raw = HEROES[hero.heroClass].abilities[slot].name;
    return raw.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }

  /** Level-up shout: the centre banner every wave start uses, so an earned
   * skill point is as loud as a wave. Names the key — the picker is otherwise
   * undiscoverable. */
  private showSkillPointBanner(now: number, level: number): void {
    this.waveBanner.style.display = '';
    this.waveBanner.innerHTML =
      `<div class="big">Level ${level}</div>` +
      `<div class="sub">skill point earned — press <b class="keyhint">N</b> to spend it</div>`;
    this.waveBannerUntil = now + 3.0;
  }

  private renderLevelupCards(abilities: { Q: number; E: number }): void {
    // Cards are pure in the allocation — rebuild only when it changes, so the
    // card the player is pressing survives the press (see levelupCardsKey).
    const key = `${abilities.Q}:${abilities.E}`;
    if (key === this.levelupCardsKey && this.levelupOverlay.childElementCount > 0) return;
    this.levelupCardsKey = key;
    const MAX_RANK = DEFAULT_CONFIG.maxAbilityRank;
    const cards: { choice: string; name: string; desc: string; enabled: boolean }[] = [
      { choice: 'unlock_Q', name: 'Unlock Q', desc: 'open the first ability', enabled: abilities.Q === 0 },
      { choice: 'unlock_E', name: 'Unlock E', desc: 'open the second ability', enabled: abilities.E === 0 },
      { choice: 'rank_up_Q', name: 'Rank up Q', desc: `rank ${abilities.Q} → ${abilities.Q + 1} (+25%)`, enabled: abilities.Q >= 1 && abilities.Q < MAX_RANK },
      { choice: 'rank_up_E', name: 'Rank up E', desc: `rank ${abilities.E} → ${abilities.E + 1} (+25%)`, enabled: abilities.E >= 1 && abilities.E < MAX_RANK },
    ];
    this.levelupOverlay.innerHTML = '';
    for (const c of cards) {
      const card = el('div', `pick-card ${c.enabled ? '' : 'disabled'}`);
      card.innerHTML = `<div class="pc-name">${c.name}</div><div class="pc-desc">${c.desc}</div>`;
      if (c.enabled) {
        card.addEventListener('click', () => {
          this.cb.spendSkillPoint(c.choice);
          this.toggleLevelup(false);
        });
      }
      this.levelupOverlay.appendChild(card);
    }
  }

  // ---------------- S5 interstitial ----------------

  private buildInterstitial(): void {
    const s = el('div', 'screen interstitial-screen');
    this.interstitialBanner = el('div', 'center-banner');
    s.appendChild(this.interstitialBanner);
    this.screens.set('interstitial', s);
    this.root.appendChild(s);
  }

  updateInterstitial(data: { wave: number; bounty_earned: number; civilians_remaining: number }): void {
    this.interstitialBanner.innerHTML = `
      <img src="/art/ui/world/wave-cleared-stamp_v1_256.png" alt="" style="width:110px;height:110px;filter:drop-shadow(0 0 18px rgba(255,179,71,.5))" onerror="this.remove()">
      <div class="big">Wave ${data.wave} cleared</div>
      <div class="sub">bounty earned: <b style="color:var(--lantern)">+${data.bounty_earned} gold</b> · civilians remaining: ${data.civilians_remaining}/20</div>`;
  }

  // ---------------- S6 defeat ----------------

  private buildDefeat(): void {
    const s = el('div', 'screen defeat-screen');
    this.defeatPanel = el('div', 'rh-panel defeat-panel');
    s.appendChild(this.defeatPanel);
    this.screens.set('defeat', s);
    this.root.appendChild(s);
  }

  private renderDefeat(frame: UIFrame, isHost: boolean): void {
    const snap = frame.snapshot;
    if (!this.defeatPanel.dataset.built) {
      this.defeatPanel.dataset.built = '1';
      this.defeatPanel.innerHTML = '';
      this.defeatPanel.appendChild(el('div', 'defeat-title', 'The colony has fallen'));
      this.defeatPanel.appendChild(el('div', 'defeat-sub', `the hollow held to wave ${snap.wave.number}`));
      this.defeatStats = el('div');
      this.defeatPanel.appendChild(this.defeatStats);

      const row = el('div', 'party-name-row');
      this.partyNameInput = el('input', 'rh-input') as HTMLInputElement;
      this.partyNameInput.maxLength = 24;
      const defaultName =
        snap.players.filter((p) => p.connected).map((p) => p.callsign).join(' & ') ||
        frame.ownCallsign;
      this.partyNameInput.value = defaultName.slice(0, 24);
      this.partyNameInput.disabled = !isHost;
      if (!isHost) this.partyNameInput.title = 'the host names this run';
      // The 20s auto-submit (R-45) is an AFK fallback, not a typing timer:
      // any edit pushes it back so it can never fire mid-rename.
      const bumpDeadline = (): void => {
        if (!this.runRecorded) this.recordDeadline = this.defeatNow + 20;
      };
      this.partyNameInput.addEventListener('focus', bumpDeadline);
      this.partyNameInput.addEventListener('input', bumpDeadline);
      this.partyNameInput.addEventListener('keydown', (ev) => {
        if ((ev as KeyboardEvent).key === 'Enter') this.submitRecord();
        else bumpDeadline();
      });
      row.appendChild(this.partyNameInput);
      this.recordBtn = el('button', 'rh-btn primary', 'Record Run') as HTMLButtonElement;
      this.recordBtn.disabled = !isHost;
      this.recordBtn.addEventListener('click', () => this.submitRecord());
      row.appendChild(this.recordBtn);
      this.recordCountdown = el('span', 'record-countdown', '');
      row.appendChild(this.recordCountdown);
      this.defeatPanel.appendChild(row);

      this.defeatBoard = el('div', 'board-panel');
      this.defeatPanel.appendChild(this.defeatBoard);

      const btns = el('div');
      const fullBtn = el('button', 'rh-btn', 'Full Leaderboard') as HTMLButtonElement;
      fullBtn.addEventListener('click', () => this.openLeaderboard('defeat'));
      btns.appendChild(fullBtn);
      if (isHost) {
        const retryBtn = el('button', 'rh-btn primary', 'Play Again — Retry') as HTMLButtonElement;
        retryBtn.style.marginLeft = '10px';
        retryBtn.addEventListener('click', () => this.cb.retry());
        btns.appendChild(retryBtn);
      }
      const menuBtn = el('button', 'rh-btn', 'Main Menu') as HTMLButtonElement;
      menuBtn.style.marginLeft = '10px';
      menuBtn.addEventListener('click', () => this.cb.mainMenu());
      btns.appendChild(menuBtn);
      this.defeatPanel.appendChild(btns);

      this.defeatIsHost = isHost;
      this.defeatNow = frame.now;
      this.recordDeadline = frame.now + 20;
      // Guests can't name the run (server drops non-host record_run), so
      // subscribe them to the host's result now instead of running a
      // countdown that ends in a misleading "recorded".
      if (!isHost) this.submitRecord();
    }
    this.defeatNow = frame.now;

    const kills = snap.players
      .map((p) => `<tr><td>${p.callsign}</td><td>${snap.killsByPlayer[p.id] ?? 0}</td></tr>`)
      .join('');
    this.defeatStats.innerHTML = `<table class="kills-table">
      <tr><th>callsign</th><th>kills</th></tr>${kills}
      <tr><td class="hint-text">gold spent</td><td>${snap.team.scripSpent}</td></tr></table>`;

    if (!this.runRecorded && this.defeatIsHost && this.recordDeadline !== null) {
      const left = Math.max(0, this.recordDeadline - frame.now);
      this.recordCountdown.textContent = `auto-records in ${Math.ceil(left)}s`;
      if (left <= 0) this.submitRecord();
    }
  }

  private submitRecord(): void {
    if (this.runRecorded) return;
    this.runRecorded = true;
    this.recordCountdown.textContent = this.defeatIsHost ? 'recorded' : 'waiting for the host…';
    this.recordBtn.disabled = true;
    this.partyNameInput.disabled = true;
    this.cb.recordRun(this.partyNameInput.value.trim() || this.partyNameInput.value);
  }

  /** Called by the shell once the record round-trips with ranked entries. */
  showDefeatBoard(rows: LeaderboardRow[], ownName: string, ownCallsign: string): void {
    this.recordedRows = rows;
    this.recordCountdown.textContent = 'recorded';
    const myIndex = rows.findIndex((r) => r.name === ownName);
    const lo = Math.max(0, myIndex - 3);
    const hi = Math.min(rows.length, myIndex + 4);
    this.defeatBoard.innerHTML = '';
    for (const r of rows.slice(lo, hi)) {
      this.defeatBoard.appendChild(this.boardRowEl(r, ownCallsign, null));
    }
  }

  private boardRowEl(r: LeaderboardRow, ownCallsign: string, bestRank: number | null): HTMLElement {
    const mine = r.members.includes(ownCallsign);
    const row = el('div', `board-row ${mine ? 'mine' : ''}`);
    const best = bestRank !== null && r.rank === bestRank ? '<span class="best-badge">★ best</span>' : '';
    row.innerHTML = `<span class="rk">#${r.rank}</span><span class="nm">${escapeHtml(r.name)}${best}</span>
      <span class="mb">${r.members.map(escapeHtml).join(', ')}</span><span class="wv">wave ${r.wave_reached}</span>`;
    return row;
  }

  // ---------------- S7 leaderboard ----------------

  private buildLeaderboard(): void {
    const s = el('div', 'screen leaderboard-screen');
    const panel = el('div', 'rh-panel leaderboard-panel');
    panel.appendChild(el('div', 'rh-title', 'The Hollow Remembers — every run, one board'));
    this.boardList = el('div', 'board-panel');
    panel.appendChild(this.boardList);
    const back = el('button', 'rh-btn', 'Back') as HTMLButtonElement;
    back.addEventListener('click', () => this.show(this.boardReturn));
    panel.appendChild(back);
    s.appendChild(panel);
    this.screens.set('leaderboard', s);
    this.root.appendChild(s);
  }

  async openLeaderboard(returnTo: ScreenId): Promise<void> {
    this.boardReturn = returnTo;
    this.show('leaderboard');
    this.boardList.innerHTML = '<div class="hint-text" style="padding:12px">consulting the ledger…</div>';
    const ownCallsign = (localStorage.getItem('red-hollow/callsign') ?? '').trim();
    try {
      const rows = await this.cb.fetchLeaderboard();
      this.boardList.innerHTML = rows.length ? '' : '<div class="hint-text" style="padding:12px">no runs recorded yet — the hollow awaits</div>';
      const bestRank = rows.find((r) => r.members.includes(ownCallsign))?.rank ?? null;
      for (const r of rows) this.boardList.appendChild(this.boardRowEl(r, ownCallsign, bestRank));
    } catch {
      this.boardList.innerHTML = '<div class="error-text" style="padding:12px">could not reach the leaderboard</div>';
    }
  }

  // ---------------- frame update ----------------

  update(frame: UIFrame, interstitialActive: boolean, isHost: boolean): void {
    for (const ev of frame.events) {
      switch (ev.type) {
        case 'civilians_killed':
          this.flashRed();
          this.toast(`Civilians lost at the ${HOTSPOT_LABEL[ev['hotspot_id'] as string] ?? 'shelter'}!`);
          break;
        case 'hotspot_emptied':
          this.toast(`${HOTSPOT_LABEL[ev['hotspot_id'] as string] ?? 'A shelter'} has gone dark`, 'danger');
          break;
        case 'level_up':
          if (ev['hero_id'] === frame.ownPlayerId) {
            this.toast(`Level ${ev['new_level']} — skill point earned · press N`, 'info');
            this.showSkillPointBanner(frame.now, ev['new_level'] as number);
          }
          break;
        case 'ability_unlocked':
          if (ev['hero_id'] === frame.ownPlayerId) {
            const slot = ev['ability'] as 'Q' | 'E';
            this.toast(`${this.abilityLabel(frame, slot)} unlocked — press ${slot}`, 'info');
          }
          break;
        case 'ability_ranked_up':
          if (ev['hero_id'] === frame.ownPlayerId) {
            const slot = ev['ability'] as 'Q' | 'E';
            this.toast(`${this.abilityLabel(frame, slot)} — rank ${ev['rank']} (+25%)`, 'info');
          }
          break;
        case 'player_disconnected': {
          const p = frame.snapshot.players.find((pp) => pp.id === ev['player_id']);
          this.toast(`${p?.callsign ?? 'a player'} disconnected — the line holds`, 'info');
          break;
        }
        case 'combat_started': {
          this.waveBanner.style.display = '';
          this.waveBanner.innerHTML = `<div class="big">Wave ${ev['wave']}</div><div class="sub">they're coming up from the dark</div>`;
          this.waveBannerUntil = frame.now + 2.2;
          break;
        }
      }
    }

    const phase = frame.snapshot.phase;
    if (phase === 'lobby' && this.current !== 'leaderboard') {
      if (this.current !== 'lobby') this.show('lobby');
      this.updateLobby(frame);
    } else if (phase === 'planning' && this.current !== 'leaderboard') {
      const target: ScreenId = interstitialActive ? 'interstitial' : 'planning';
      if (this.current !== target) {
        this.show(target);
        delete this.defeatPanel.dataset.built;
      }
      if (target === 'planning') this.updatePlanning(frame);
    } else if (phase === 'combat' && this.current !== 'leaderboard') {
      if (this.current !== 'combat') this.show('combat');
      this.updateCombat(frame);
    } else if (phase === 'defeat' && this.current !== 'leaderboard') {
      if (this.current !== 'defeat') this.show('defeat');
      this.renderDefeat(frame, isHost);
    }

    this.syncLevelup(frame);
  }

  /** Keep the picker honest in every phase: track the player's own points so
   * N can answer instantly, re-render the cards while it is open, and close it
   * when the points run out or the match ends. */
  private syncLevelup(frame: UIFrame): void {
    const snap = frame.snapshot;
    const player = snap.players.find((p) => p.id === frame.ownPlayerId);
    const profile = snap.profiles.find((pr) => pr.accountId === player?.accountId);
    const phase = snap.phase;
    const inMatch = phase === 'planning' || phase === 'combat';
    this.ownSkillPoints = inMatch ? (profile?.skillPoints ?? 0) : 0;
    if (profile) this.ownAbilities = profile.abilities;

    const showPrompt = this.ownSkillPoints > 0 && !this.levelupOpen;
    this.spPrompt.style.display = showPrompt ? '' : 'none';
    if (showPrompt) {
      const n = this.ownSkillPoints;
      this.spPrompt.innerHTML =
        `${n} skill point${n > 1 ? 's' : ''} — press <b class="keyhint">N</b>`;
    }
    if (!this.levelupOpen) return;
    if (this.ownSkillPoints === 0) {
      this.toggleLevelup(false);
      return;
    }
    this.renderLevelupCards(this.ownAbilities);
  }

  resetToTitle(): void {
    delete this.defeatPanel.dataset.built;
    this.show('title');
    this.refreshTitleProfile();
    void this.refreshTitleBoard();
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
