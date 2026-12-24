/** Shared contract. Plain JSON-able data only (state is copied, sent over the network and rolled back). */
export type Vec3 = [number, number, number];
export type Team = 0 | 1;                       // 0 = home (attacks +X), 1 = away (attacks -X)

/** Original characters. Index = CharId. See chars.ts for stats and powers. */
export type CharId = 0 | 1 | 2 | 3 | 4 | 5;

/** Button bit flags held in PlayerInput.btn. "Held" semantics; the sim detects edges with PlayerState.prevBtn. */
export const BTN = {
  SHOOT: 1,      // hold to charge, release to strike where you look. In the air: volley / header / bicycle by situation
  PASS: 2,       // tap/hold: ground pass to the best team-mate near the crosshair; without the ball: call for it
  LOB: 4,        // chip / lofted cross
  JUMP: 8,       // jump; again in the air = wind step (costs chi); towards the barrier = wall-run
  SPRINT: 16,
  TACKLE: 32,    // standing: poke; sprinting: slide tackle. Keeper: dive towards look/move direction
  SKILL: 64,     // dodge / spin past an opponent (brief tackle immunity)
  POWER: 128,    // hold the chi power: with ball = signature shot, without = signature defensive move
} as const;

export interface PlayerInput {
  seq: number;       // client input sequence, one per tick
  mx: number;        // strafe -1..1 (right +), relative to yaw
  mz: number;        // forward -1..1, relative to yaw
  yaw: number;       // look yaw, radians. Forward vector = (sin yaw, 0, cos yaw)
  pitch: number;     // look pitch, radians, up positive
  btn: number;       // BTN flags
  curl: number;      // -1..1 mouse swipe while releasing a shot = side spin
}

/** What the body is doing. The animation system maps (act, actT, velocity, grounded) to clips. */
export type Act =
  | 'move' | 'kick' | 'pass' | 'lob' | 'volley' | 'bicycle' | 'header' | 'trap'
  | 'charge'                                   // winding up a shot (use p.charge)
  | 'tackle' | 'slide' | 'skill' | 'jump' | 'windstep' | 'wallrun' | 'fall' | 'land'
  | 'stagger' | 'knockdown' | 'getup'
  | 'dive' | 'catch' | 'hold' | 'throw'        // keeper
  | 'powerup' | 'power'                        // chi wind-up, chi release (see p.char for which power)
  | 'celebrate' | 'dejected' | 'ready';

export interface PlayerState {
  id: number;                 // 0..9
  team: Team; slot: number; char: CharId;
  bot: boolean;               // driven by AI this tick
  p: Vec3; v: Vec3;           // feet position / velocity
  yaw: number; pitch: number; // look
  body: number;               // body facing yaw (turns smoothly towards movement or look)
  grounded: boolean;
  act: Act; actT: number;     // action and seconds since it began
  actDir: number;             // yaw the action was committed to (kick / slide / dive direction)
  actVar: number;             // variant (0 right foot, 1 left foot; dive: -1 left .. +1 right, etc.)
  charge: number;             // 0..1 shot power being charged
  stamina: number;            // 0..1
  chi: number;                // 0..CHI_MAX
  stun: number;               // seconds left unable to act
  immune: number;             // seconds left untackleable
  prevBtn: number;
  cd: number;                 // generic kick/touch cooldown, seconds
  wall: number;               // wall-run seconds left (0 = none)
  goals: number; assists: number; saves: number;
  // --- sim internals (plain numbers, part of the rollback state; useful for animation where noted) ---
  gait: number;               // 0..2 running phase: crossing 1 = right foot plants, wrapping to 0 = left foot plants (drives 'step'; sync leg cycles to it)
  aimP: number;               // look pitch committed together with actDir (dive: 0 low .. 1 high)
  curl: number;               // side spin asked for during the swing
  buf: number; bufK: number; bufC: number;   // buffered strike: seconds left, kind (1 shot, 2 pass, 3 lob), charge
  arm: number;                // 1 while a SHOOT press is live (charging)
  jumpB: number; coyote: number; air: number; // jump buffer, coyote time, air moves used (bit 0 wind step, bit 1 wall-run)
  hit: number;                // current action: bit i = player i already hit, bit 10 = contact / release done
  call: number;               // seconds left calling for the ball
  skillCd: number;            // seconds until the next skill dodge / tackle
}

export type PowerKind = 'none' | 'dragon' | 'cyclone' | 'comet' | 'quake' | 'vortex' | 'palm';

export interface BallState {
  p: Vec3; v: Vec3;
  w: Vec3;                    // angular velocity, rad/s (Magnus + rolling)
  owner: number;              // player dribbling / holding, -1 = free
  lastTouch: number; prevTouch: number;   // player ids, -1 none
  power: PowerKind;           // chi effect the ball is carrying
  powerT: number;             // seconds left of it
  powerBy: number;
  heat: number;               // 0..1 visual/physical "energy" of the shot (speed based; drives trails and distortion)
  passTo: number;             // intended receiver of the pass in flight, -1 none
  shotBy: number; shotT: number;   // last shooter while his shot is live (on target), seconds left
  aim: Vec3; powV: number;    // power shots: guidance target and speed
  hits: number;               // bit mask of players bowled over by the power ball
}

export type Phase = 'lobby' | 'intro' | 'kickoff' | 'play' | 'goal' | 'half' | 'golden' | 'end';

export interface MatchState {
  tick: number; seed: number;
  phase: Phase; phaseT: number;     // seconds since the phase began
  clock: number;                    // seconds of play left
  duration: number;
  score: [number, number];
  kickoffTeam: Team;
  scorer: number;                   // last scorer id, -1 none
  slow: number;                     // sim time scale 0.2..1 (cinematic slow-mo on power shots and goals; the sim itself scales dt)
  slowTo: number; slowT: number;    // slow-mo target and real seconds left of it
  rng: number;                      // random generator state
  players: PlayerState[];
  ball: BallState;
}

/** One-shot happenings for VFX, audio, HUD, crowd and camera. key is stable between prediction and server: dedupe on it. */
export type SimEvent = { key: string; tick: number } & (
  | { t: 'kick'; who: number; p: Vec3; v: Vec3; power: number; kind: 'pass' | 'lob' | 'shot' | 'volley' | 'bicycle' | 'header' | 'throw' }
  | { t: 'touch'; who: number; p: Vec3 }
  | { t: 'bounce'; p: Vec3; n: Vec3; speed: number; on: 'ground' | 'wall' | 'post' | 'net' | 'player' }
  | { t: 'steal'; who: number; from: number; p: Vec3 }
  | { t: 'tackle'; who: number; hit: number; p: Vec3; heavy: boolean }     // hit = -1 missed
  | { t: 'jump'; who: number; p: Vec3; wind: boolean }
  | { t: 'land'; who: number; p: Vec3; speed: number }
  | { t: 'step'; who: number; p: Vec3; foot: 0 | 1 }
  | { t: 'dodge'; who: number; p: Vec3 }
  | { t: 'save'; who: number; p: Vec3; caught: boolean }
  | { t: 'powerup'; who: number; kind: PowerKind; p: Vec3 }                 // wind-up starts
  | { t: 'power'; who: number; kind: PowerKind; p: Vec3; dir: Vec3 }         // release
  | { t: 'clash'; p: Vec3; force: number }                                  // power vs power / power vs palm
  | { t: 'shock'; p: Vec3; r: number; force: number; who: number }           // radial knockback
  | { t: 'goal'; team: Team; who: number; own: boolean; speed: number; p: Vec3; power: PowerKind }
  | { t: 'phase'; phase: Phase }
  | { t: 'whistle'; kind: 'start' | 'goal' | 'end' }
);

/** Per-frame interpolated view of the match handed to every client visual system. Same shapes as the state. */
export interface Frame {
  dt: number;                 // real render dt, seconds
  simDt: number;              // dt scaled by slow-mo (use for body animation and particles)
  time: number;               // seconds since the match scene started
  state: MatchState;          // interpolated to this instant (positions, yaws); discrete fields from the newest tick
  me: number;                 // local player's id, -1 when spectating / menu
}

export type StadiumId = 'dragon' | 'temple' | 'harbor';
export type CamMode = 'first' | 'third' | 'wide';
export type Difficulty = 0 | 1 | 2;

export interface SlotSetup { char: CharId; name: string; bot: boolean }
export interface MatchSetup {
  seed: number; duration: number; difficulty: Difficulty; stadium: StadiumId;
  slots: SlotSetup[];         // NUM_PLAYERS entries, index = player id
  switching?: boolean;        // people may take over bots of their own team (default yes)
  training?: boolean;         // free practice: no clock, no kickoff resets, chi always full
}
