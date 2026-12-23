/** All art-direction tunables per stadium in one place. */
import type { StadiumId } from '@ds/shared';
import type { Look } from '../contracts';
import type { TurfConfig } from './turf';
export interface StadiumConfig { look: Look; sunDir: [number, number, number]; sunColor: string; sunI: number; sunSoft: number; fill?: { dir: [number, number, number]; color: string; i: number }; envI: number; led: number; netLight: string; turf: TurfConfig }
const L = (l: Partial<Look>): Look => ({ exposure: 1, bloom: .5, bloomThreshold: 1.6, saturation: 1.12, contrast: 1, tint: '#ffffff', vignette: .3, fogColor: '#0b1220', fogDensity: .0012, grain: .01, ...l });
const RIG: [number, number][] = [[-30, -34], [30, -34], [30, 34]];
export const CONFIG: Record<StadiumId, StadiumConfig> = {
  dragon: { look: L({ exposure: 1.5, fogColor: '#1a2436', fogDensity: .0016 }), sunDir: [-.42, 1, .62], sunColor: '#fff6ea', sunI: 5.2, sunSoft: 1.6, fill: { dir: [.6, 1, -.6], color: '#dfe9ff', i: 1.7 }, envI: 1, led: 2.2, netLight: '#e8ecf2', turf: { pattern: 0, tint: '#ffffff', wet: 0, wear: .8, floods: RIG, floodShadow: .2 } },
  temple: { look: L({ exposure: 1.1, fogColor: '#d9a878', fogDensity: .0014, tint: '#fff4e6' }), sunDir: [-.75, .52, -.45], sunColor: '#ffc78a', sunI: 7, sunSoft: 1.3, envI: 1, led: 1.6, netLight: '#ffe9cf', turf: { pattern: 1, tint: '#fffbe8', wet: 0, wear: 1, floods: [], floodShadow: 0 } },
  harbor: { look: L({ exposure: 1.6, fogColor: '#141a2c', fogDensity: .003, contrast: 1.1 }), sunDir: [.3, 1, .7], sunColor: '#e4efff', sunI: 4, sunSoft: 1.8, fill: { dir: [-.8, .8, -.4], color: '#ff9ad8', i: .8 }, envI: 1, led: 2.4, netLight: '#d7e2f2', turf: { pattern: 2, tint: '#eef4f0', wet: 1, wear: .9, floods: RIG, floodShadow: .16 } },
};
