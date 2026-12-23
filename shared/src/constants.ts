/** Units: metres, seconds, kilograms. Y is up. The pitch lies on X/Z; goals are at x = -HALF_L (home defends) and +HALF_L. */
export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;
export const SNAP_RATE = 30;

export const HALF_L = 34;          // pitch 68 x 44 (5-a-side, big enough for sprints and long shots)
export const HALF_W = 22;
export const GOAL_HALF_W = 3.3;    // goal mouth 6.6 x 2.5
export const GOAL_H = 2.5;
export const GOAL_DEPTH = 2.2;
export const POST_R = 0.06;
export const WALL_H = 9;           // invisible chi barrier around the pitch: ball and players rebound; balls above fall back in
export const BOX_L = 11;           // keeper area depth
export const BOX_HALF_W = 10;

export const BALL_R = 0.11;
export const BALL_MASS = 0.43;
export const GRAVITY = 9.81;

export const PLAYER_R = 0.34;
export const PLAYER_H = 1.8;
export const EYE_H = 1.66;

export const TEAM_SIZE = 5;        // slot 0 = keeper, 1..4 outfield
export const NUM_PLAYERS = TEAM_SIZE * 2;   // index = team * TEAM_SIZE + slot
export const CHI_MAX = 100;
