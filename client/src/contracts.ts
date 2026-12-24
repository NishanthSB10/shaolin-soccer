/** Client-side contract between modules. Lead-owned: ask before changing. */
import type * as THREE from 'three';
import type { CamMode, CharId, Frame, MatchSetup, MatchState, PlayerInput, SimEvent, StadiumId, Team, Vec3 } from '@ds/shared';

export type Quality = 'low' | 'medium' | 'high' | 'ultra';

/** render/Engine.ts (RENDER) — renderer, scene, main camera, post pipeline, quality, frame timing. */
export interface IEngine {
  renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; canvas: HTMLCanvasElement;
  quality: Quality; setQuality(q: Quality | 'auto'): void; onQuality(cb: (q: Quality) => void): () => void;
  /** stadium look: exposure, bloom, grade, fog. Smoothly blended */
  setLook(look: Partial<Look>): void;
  /** short screen-space pulses; strengths 0..1. at = world position when relevant */
  fx: { shake(amount: number, at?: Vec3): void; flash(color: string, a: number, sec: number): void; radialBlur(a: number, sec: number): void;
        chroma(a: number, sec: number): void; shockwave(at: Vec3, a: number): void; speed(a: number): void /* continuous 0..1 */; slowmo(a: number): void /* continuous 0..1 */;
        /** Optional (VFX calls it every frame while active, max 4 per frame; the engine clears the list after render). Local screen-space refraction around a world
         *  point in the final composite: r = world radius (m), heat = shimmer 0..1, bend = lens -1..1 (+ pulls inwards), swirl = radians of twist at the centre. Must be alloc-free. */
        distort?(x: number, y: number, z: number, r: number, heat: number, bend: number, swirl: number): void };
  shakeOffset: THREE.Vector3; shakeRot: THREE.Euler;      // applied by the camera code after placing the camera
  render(dt: number): void; resize(): void;
  stats(): { fps: number; ms: number; calls: number; tris: number; quality: Quality };
}
export interface Look { exposure: number; bloom: number; bloomThreshold: number; saturation: number; contrast: number; tint: string; vignette: number; fogColor: string; fogDensity: number; grain: number }

/** world/ (STADIUM) */
export interface IStadium {
  id: StadiumId; group: THREE.Group; sun: THREE.DirectionalLight; ready: Promise<void>;
  update(f: Frame, camera: THREE.Camera): void;
  onEvent(e: SimEvent, f: Frame): void;                 // crowd roars, net bulge, wall ripple, scoreboard, pyro
  setScore(score: [number, number], clock: number, names: [string, string]): void;
  menuCamera(t: number, cam: THREE.PerspectiveCamera): void;   // beautiful orbit / dolly for the menu
  dispose(): void;
}

/** players/ (CHARS) — skinned humans + animation. One instance per player. */
export interface IPlayerView {
  id: number; root: THREE.Object3D;
  update(f: Frame): void;                               // reads f.state.players[id] (act, actT, v, body, ...)
  onEvent(e: SimEvent): void;
  setFirstPerson(on: boolean): void;                    // hides head/neck; body, arms and legs stay visible when looking down
  eye(out: THREE.Vector3): THREE.Vector3;               // animated, smoothed eye position in world space
  bone(name: 'head' | 'chest' | 'hips' | 'handL' | 'handR' | 'footL' | 'footR', out: THREE.Vector3): THREE.Vector3;
  /** extra skinned copy of the body following the player (aura, statue skin); already added to root, toggle .visible. See docs/PLAYERS.md */ shell?(material: THREE.Material): THREE.Object3D;
  /** world-space snapshot of the current pose (after-images); add it to the scene yourself; reuse = refresh an earlier one without allocating; .userData.dispose() */ freeze?(material: THREE.Material, reuse?: THREE.Object3D): THREE.Object3D;
  dispose(): void;
}
export interface IPlayers {
  load(onProgress?: (k: number) => void): Promise<void>;
  create(setup: MatchSetup, scene: THREE.Scene, quality: Quality): IPlayerView[];
  setQuality?(q: Quality): void;                        // GAME calls it when the engine changes quality during a match
  /** hero turntable for the character-select screen, rendered into the engine's scene or its own */
  showcase(char: CharId, team: Team): { object: THREE.Object3D; update(dt: number): void; play(clip: 'idle' | 'power' | 'celebrate' | 'stance'): void; dispose(): void };
}

/** vfx/ (VFX) — ball mesh + trails, chi powers, impacts, weather, decals. */
export interface IVfx { update(f: Frame, camera: THREE.Camera, players: IPlayerView[]): void; onEvent(e: SimEvent, f: Frame, players: IPlayerView[]): void; setWeather(kind: 'clear' | 'rain' | 'petals' | 'embers'): void; dispose(): void;
  /** textures/meshes decoded; await it on the loading screen, then call warmup() once with the final scene in place (compiles + draws every effect off-screen) */
  ready?: Promise<void>; warmup?(camera: THREE.Camera): Promise<void>;
  /** debug / HUD: live draw calls, particles and JS ms of the last frame */ stats?(): { calls: number; live: number; ms: number } }

/** audio/ (AUDIO) */
export interface IAudio {
  init(): void;                                         // first user gesture
  setVolumes(v: { master: number; sfx: number; crowd: number; music: number }): void;
  onEvent(e: SimEvent, f: Frame): void; update(f: Frame, camera: THREE.Camera): void;
  music(scene: 'menu' | 'match' | 'goal' | 'end' | 'none'): void; ui(kind: 'hover' | 'click' | 'back' | 'confirm' | 'error' | 'tick'): void;
  setStadium(id: StadiumId): void;
}

/** ui/ (UI) — DOM overlays. */
export interface IHud { show(on: boolean): void; update(f: Frame, h: HudInfo): void; onEvent(e: SimEvent, f: Frame): void; dispose(): void;
  chat?(who: number, id: number): void; drawsPrompts?: boolean;  }
export interface HudInfo { camMode: CamMode; chargeCurl: number; passTarget: number; names: string[]; ping: number; online: boolean; camera: THREE.PerspectiveCamera; spectating: boolean;
  /** Where the crosshair belongs, NDC (-1..1, y up). First person: usually 0,0 but moves up while the dribble view looks down. Wide: the mouse cursor. */
  aim?: [number, number];
  switchTo?: number; moves?: { pass: string; shoot: string; tackle: string; power: string } | null /* Simple controls: what the four keys do now */; switchHold?: boolean;              // team-mate marked for the switch key (-1 none); the key is held (you are choosing)
  scoreboard?: boolean;                                 // scoreboard key is held
  cinematic?: boolean;                                  // a cinematic camera is running: hide crosshair / meters
  prompt?: HudPrompt | null }                           // training mode instruction (GAME also draws a fallback panel unless hud.drawsPrompts)
export interface HudPrompt { title: string; text: string; step: number; steps: number; done: boolean }

/** The menu asks the app to do things through this. game/App.ts (GAME) implements it. */
export interface IApp {
  settings: Settings; saveSettings(): void;             // applies immediately
  playOffline(o: { char: CharId; team: Team; slot: number; stadium: StadiumId; duration: number; difficulty: 0 | 1 | 2; name: string }): Promise<void>;
  training(char: CharId): Promise<void>;                // free practice: unlimited chi, no clock, prompts
  net: INet; leaveMatch(): void; resume(): void;
  previewStadium(id: StadiumId): Promise<void>; previewChar(c: CharId | null, team: Team, /** 0..1: where across the window the fighter stands */ at?: number): void;
  audio: IAudio;
  /** Real fullscreen with Esc kept inside the game where the browser allows it. Needs a user gesture; F11 does the same. */
  toggleFullscreen?(): void;
}
export interface INet {
  status: 'off' | 'waking' | 'connecting' | 'lobby' | 'match' | 'lost'; lobby: import('@ds/shared').LobbyState | null; pid: string; ping: number;
  on(cb: () => void): () => void;                       // any change
  onError(cb: (msg: string) => void): () => void;
  create(name: string): Promise<void>; join(code: string, name: string): Promise<void>; leave(): void;
  send(m: import('@ds/shared').ClientMsg): void;
  // ---- additions (NET), see docs/NET.md ----
  statusText?: string;                                  // human text while waking / connecting / reconnecting ("Waking up the match server…")
  match?: IMatchSession | null;                         // running online match (NetMatch), null in the lobby
  onMatch?(cb: (m: IMatchSession) => void): () => void; // a match started, or we joined one in progress: load and enter it
  onMatchEnd?(cb: () => void): () => void;              // back to the lobby (results are over, the match was abandoned or we left)
  onChat?(cb: (id: number, who: number) => void): () => void;   // quick chat id from player id `who`
}

/** net/ (NET) — a running match. LocalMatch (offline: Match + bots here) and NetMatch (online: prediction + rollback) are the same to GAME.
 *  Per rendered frame: `const events = m.advance(dt, sample)`, then draw `m.view`. */
export interface IMatchSession {
  readonly online: boolean;
  readonly setup: MatchSetup;                           // names and bot flags stay up to date when people join or leave
  me: number;                                           // local player's id, -1 = spectating
  /** Interpolated to this instant, with network corrections smoothed out. One reused object: read it this frame, never keep or change it. */
  readonly view: MatchState;
  /** The two newest 60 Hz ticks (raw, unsmoothed) and where `view` lies between them. */
  readonly prev: MatchState; readonly cur: MatchState; readonly alpha: number;
  /** Runs 0..n sim ticks. `sample` fills the local input once per tick (mx, mz, yaw, pitch, btn, curl; seq is ours).
   *  Returns the events to play this frame, each exactly once (reused array). dt = real seconds. */
  advance(dt: number, sample: (out: PlayerInput, tick: number) => void): SimEvent[];
  /** Take over a bot of your own team; a bot takes the body you leave. Acts at once (online: predicted, the server may undo it, then `me` changes back). false = not possible */
  switchTo(id: number): boolean;
  paused: boolean;                                      // offline only; ignored online
  readonly stats: SessionStats;
  dispose(): void;                                      // offline: frees; online: leaves the match view (net.leave() leaves the room)
}
export interface SessionStats {
  ping: number;                                         // ms, smoothed
  lead: number;                                         // ticks the local sim runs ahead of the newest snapshot
  resim: number; resimMs: number;                       // ticks re-simulated by the last rollback, and its cost
  errMe: number; errBall: number;                       // last prediction corrections, metres
  stalled: boolean;                                     // connection trouble right now (show an icon)
}
export interface Settings {
  name: string; quality: Quality | 'auto'; cam: CamMode; fov: number; sens: number; invertY: boolean; toggleSprint: boolean;
  headBob: number; shake: number; showFps: boolean; vol: { master: number; sfx: number; crowd: number; music: number };
  keys: Record<string, string>;                         // action -> KeyboardEvent.code or 'Mouse0'..; see game/bindings.ts (ACTIONS, DEFAULT_KEYS, keyLabel)
  switchFirst?: 'off' | 'assist' | 'full'; switchWide?: 'off' | 'assist' | 'full';   // automatic change of player per camera (default assist / full)
  controls?: 'simple' | 'classic'; easyKeys?: Record<string, string>; showKeys?: boolean;  // Simple (default): arrows and four keys, the rest by itself (game/SimpleKeys.ts); easyKeys = its key overrides; showKeys = the strip that says what they do now
  autoCam?: boolean; camSet?: boolean;                  // third person: the camera keeps the ball or goal in view (default true); camSet = the player chose a view since there are three
  cinematics?: boolean;                                 // short third-person moments on power, goals, knockdowns (default true)
  dribbleView?: number;                                 // 0..1 how much the view dips towards the ball at your feet (default 0.6)
  padSens?: number; padInvertY?: boolean;               // gamepad look (default 1, false)
}
