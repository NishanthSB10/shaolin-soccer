/** OWNER: NET. JSON control messages; snapshots may move to a compact binary encoding (keep encode/decode here). */
import type { MatchSetup, MatchState, PlayerInput, SimEvent, CharId, StadiumId, Difficulty, Team } from './types';
export const PROTOCOL = 1;
export interface LobbyPlayer { pid: string; name: string; team: Team; slot: number; char: CharId; ready: boolean; host: boolean; ping: number }
export interface LobbyState { code: string; players: LobbyPlayer[]; stadium: StadiumId; duration: number; difficulty: Difficulty; inMatch: boolean }
export type ClientMsg =
  | { t: 'create'; name: string; v: number } | { t: 'join'; code: string; name: string; v: number; token?: string } | { t: 'leave' }
  | { t: 'pick'; team?: Team; slot?: number; char?: CharId; name?: string; ready?: boolean }
  | { t: 'opts'; stadium?: StadiumId; duration?: number; difficulty?: Difficulty } | { t: 'start' } | { t: 'again' }
  | { t: 'in'; ins: PlayerInput[] }            // last few inputs, redundantly
  | { t: 'chat'; id: number } | { t: 'ping'; c: number };
export type ServerMsg =
  | { t: 'joined'; pid: string; token: string; lobby: LobbyState } | { t: 'lobby'; lobby: LobbyState } | { t: 'error'; code: string; msg: string }
  | { t: 'match'; setup: MatchSetup; you: number; state: MatchState }
  | { t: 'snap'; ack: number; s: MatchState; held: PlayerInput[]; ev: SimEvent[] }
  | { t: 'slot'; id: number; bot: boolean; name: string } | { t: 'chat'; id: number; who: number } | { t: 'pong'; c: number; s: number } | { t: 'over' };
