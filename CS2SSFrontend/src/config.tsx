import { createContext, useContext } from 'react';

export interface AppConfig {
  steamId: string;
}

export const defaultConfig: AppConfig = { steamId: '' };

export const ConfigContext = createContext<AppConfig>(defaultConfig);

export function useConfig() {
  return useContext(ConfigContext);
}
