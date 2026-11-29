import { createContext } from 'react';
import type { ClassicResource } from '../../shared/types';

/** v21's A/B candy options; v22 draws one design per resource, so nothing provides choices now. */
export type CandyStyle = 'a' | 'b';
export const CandyChoices = createContext<Partial<Record<ClassicResource, CandyStyle>>>({});
export const CandyTheme = createContext(false);
