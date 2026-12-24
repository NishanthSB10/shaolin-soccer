import test from 'node:test';
import assert from 'node:assert/strict';
import { AutoSwitcher, BotBrain, Match, bestSwitch, canTake, lookSwitch, receiver, switchPhase, teamHasBall, type AutoSwitch, type PlayerInput } from '../src/index';
import { ballTo, lab, setup } from './util';

const human = (m: Match, id: number) => m.state.players.forEach(p => { p.bot = p.id !== id; });

test('a tap picks the sensible team-mate', () => {
  const m = lab({ 1: [0, 0], 2: [-10, 2], 3: [12, -8], 4: [12, 8], 6: [-6, 0] }), s = m.state; human(m, 1); s.phase = 'play';
  ballTo(m, [-6.5, .11, 0]); s.ball.owner = 6;                                     // away player 6 runs at our goal
  assert.equal(bestSwitch(s, 1, 0), 2, 'defence: the one between ball and goal');
  assert.notEqual(bestSwitch(s, 1, 0, 1 << 2), 2, 'a second tap moves on'); assert.notEqual(bestSwitch(s, 1, 0, 0b11110), -1, 'never runs out');
  s.ball.owner = 1; assert.equal(bestSwitch(s, 1, Math.atan2(12, 8)), 4, 'attack: the one you look at'); assert.equal(bestSwitch(s, 1, Math.atan2(12, -8)), 3);
  s.ball.owner = 3; assert.equal(bestSwitch(s, 1, 0), 3, 'the team-mate on the ball');
  s.players[3].bot = false; assert.notEqual(bestSwitch(s, 1, 0), 3, 'never a friend'); assert.equal(canTake(s, 1, 3), false); assert.equal(canTake(s, 1, 6), false, 'never an opponent');
  s.players[0].p = [-33, 0, 0]; assert.equal(lookSwitch(s, 1, -Math.PI / 2), 0, 'keeper by looking at him');
});

for (const mode of ['assist', 'full'] as AutoSwitch[]) test(`automatic switching, ${mode}: useful, never flickers`, () => {
  let switches = 0, min = 1e9, quick = 0, near = 0, nearStill = 0, n = 0, mins = 0, followed = 0, passes = 0;
  for (let seed = 1; seed <= 4; seed++) {
    const m = new Match(setup({ seed, duration: 120 })), ai = new BotBrain(seed, 1), auto = new AutoSwitcher(), ins: (PlayerInput | undefined)[] = [], ids = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], s = m.state; let me = 3, last = -1e9, prev = -1, before = -1; human(m, me);
    for (let i = 0; i < 60 * 150 && s.phase !== 'end'; i++) {
      ai.think(s, ids, ins); const p = s.players[me], busy = ['charge', 'volley', 'bicycle', 'header', 'tackle', 'slide', 'powerup', 'power', 'jump', 'windstep'].includes(p.act) || !p.grounded;
      const t = auto.update(s, me, mode, 1 / 60, busy);
      if (t >= 0) {
        assert.ok(canTake(s, me, t)); assert.ok(!busy); assert.ok(switchPhase(s)); assert.notEqual(s.ball.owner, me, 'never away from your own ball');
        const gap = (i - last) / 60; min = Math.min(min, gap); if (t === before && gap < 1) quick++; before = me; last = i; s.players[me].bot = true; s.players[t].bot = false; me = t; auto.switched(true); switches++;
        if (prev >= 0 && t === prev) followed++;
      }
      for (const e of m.step(ins)) if (e.t === 'kick' && e.who === me && (e.kind === 'pass' || e.kind === 'lob')) { auto.passed(s, me, e.kind === 'lob'); prev = receiver(s, me, e.kind === 'lob'); if (prev >= 0) passes++; }
      if (switchPhase(s)) { n++; const D = (k: number) => Math.hypot(s.players[k].p[0] - s.ball.p[0], s.players[k].p[2] - s.ball.p[2]); near += D(me); nearStill += D(3); }
    }
    mins += 2;
  }
  console.log(`# ${mode}: ${(switches / mins).toFixed(1)} switches a minute, shortest gap ${min.toFixed(2)} s, there-and-back within 1 s: ${quick}, passes followed ${followed}/${passes}, distance to the ball ${(near / n).toFixed(1)} m (without switching ${(nearStill / n).toFixed(1)} m)`);
  assert.ok(min >= 0.15, 'no flicker'); assert.ok(quick <= switches * 0.06, 'no there and back'); assert.ok(followed >= passes * 0.7, 'follows passes'); assert.ok(switches / mins < 40); if (mode === 'full') assert.ok(near < nearStill * 0.65);
});
