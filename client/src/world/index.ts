/** OWNER: STADIUM. */
import type { StadiumId } from '@ds/shared';
import type { IEngine, IStadium } from '../contracts';
import { Stadium } from './Stadium';
export function createStadium(id: StadiumId, engine: IEngine): IStadium { return new Stadium(id, engine); }
