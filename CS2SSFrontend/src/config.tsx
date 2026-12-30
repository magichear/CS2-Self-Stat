// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
import { createContext, useContext } from 'react';

export interface AppConfig {
  steamId: string;
}

export const defaultConfig: AppConfig = { steamId: '' };

export const ConfigContext = createContext<AppConfig>(defaultConfig);

export function useConfig() {
  return useContext(ConfigContext);
}
