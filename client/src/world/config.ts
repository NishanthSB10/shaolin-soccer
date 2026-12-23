/** All art-direction tunables per stadium in one place. */
import type { StadiumId } from '@ds/shared';
import type { Look } from '../contracts';
import type { TurfConfig } from './turf';
export interface StadiumConfig { look: Look; sunDir: [number, number, number]; sunColor: string; sunI: number; sunSoft: number; fill?: { dir: [number, number, number]; color: string; i: number }; envI: number; led: number; netLight: string; turf: TurfConfig;
  file: string; floods: { color: string; glow: number; shaft: number; size: number; len: number }; pal: { a: string; b: string; accent: string }; flags: [string, string, string, string]; screen: number; arenaGain: number; winCol: string }
const L = (l: Partial<Look>): Look => ({ exposure: 1, bloom: .5, bloomThreshold: 1.6, saturation: 1.12, contrast: 1, tint: '#ffffff', vignette: .3, fogColor: '#0b1220', fogDensity: .0012, grain: .01, ...l });
const RIG: [number, number][] = [[-30, -34], [30, -34], [30, 34]];
export const CONFIG: Record<StadiumId, StadiumConfig> = {
  dragon: { look: L({ exposure: 1.02, fogColor: '#1a2436', fogDensity: .0014, saturation: 1.3, contrast: 1.25 }), sunDir: [-.42, 1, .62], sunColor: '#fff6ea', sunI: 5.2, sunSoft: 1.6, fill: { dir: [.6, 1, -.6], color: '#dfe9ff', i: 1.7 }, envI: 1, led: 2.2, netLight: '#e8ecf2', turf: { pattern: 0, tint: '#ffffff', wet: 0, wear: .8, floods: RIG, floodShadow: .2 },
    file: 'dragon.dsw', floods: { color: '#ffeedd', glow: 1.1, shaft: .035, size: 6, len: 34 }, pal: { a: '#a3281a', b: '#254a94', accent: '#ffb53a' }, flags: ['#a81410', '#ffc04a', '#123a9a', '#e8eefc'], screen: 2.6, arenaGain: 1, winCol: '#ffd08a' },
  temple: { look: L({ exposure: 1.3, fogColor: '#d8b08a', fogDensity: .0011, tint: '#fff9f0', saturation: 1.22, contrast: 1.12, bloomThreshold: 2.2 }), sunDir: [-.62, .48, -.72], sunColor: '#ffd2a0', sunI: 7, sunSoft: 1.3, envI: 1.6, led: 1.6, netLight: '#ffe9cf', turf: { pattern: 1, tint: '#e4fff0', wet: 0, wear: 1, floods: [], floodShadow: 0 },
    file: 'temple.dsw', floods: { color: '#ffcf90', glow: .5, shaft: 0, size: 2, len: 20 }, pal: { a: '#b32614', b: '#1d6a5a', accent: '#ffc766' }, flags: ['#a81a10', '#ffd27a', '#0e5a4c', '#f4ecd8'], screen: 1.6, arenaGain: 1, winCol: '#ffd08a' },
  harbor: { look: L({ exposure: 1.6, fogColor: '#141a2c', fogDensity: .003, contrast: 1.1 }), sunDir: [.3, 1, .7], sunColor: '#e4efff', sunI: 4, sunSoft: 1.8, fill: { dir: [-.8, .8, -.4], color: '#ff9ad8', i: .8 }, envI: 1, led: 2.4, netLight: '#d7e2f2', turf: { pattern: 2, tint: '#eef4f0', wet: 1, wear: .9, floods: RIG, floodShadow: .16 },
    file: 'harbor.dsw', floods: { color: '#dfeaff', glow: 1.3, shaft: .06, size: 7, len: 34 }, pal: { a: '#e0245e', b: '#14b8d4', accent: '#7df9ff' }, flags: ['#e0245e', '#ffffff', '#0f8fb0', '#eaffff'], screen: 2.8, arenaGain: 1, winCol: '#ffe0b0' },
};
