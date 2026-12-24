import {createContext,useContext} from 'react';
export const PlanFeatures=createContext<string[]|undefined>(undefined);
export function usePlanFeature(key:string){
  const features=useContext(PlanFeatures);
  return !features || features.includes(key);
}

export type Licence = {
  planCode?: string;
  billingCycle?: string;
  expiresAt?: string;
  status: string;
  isTest?: boolean;
};
export const PlanSummary = createContext<Licence | undefined>(undefined);
