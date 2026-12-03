import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { listCampaigns } from '../data/api';
import type { Campaign } from '../data/types';
import { todayISO } from './dates';

interface MonthState {
  month: string; // YYYY-MM
  setMonth: (m: string) => void;
  campaigns: Campaign[];
  campaign: Campaign | null;
  loading: boolean;
}

const MonthContext = createContext<MonthState | null>(null);
const KEY = 'bloom.month';

function readStored(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function MonthProvider({ children }: { children: ReactNode }) {
  const [month, setMonthState] = useState<string>(() => readStored() ?? todayISO().slice(0, 7));
  const { data: campaigns = [], isLoading } = useQuery({ queryKey: ['campaigns'], queryFn: listCampaigns });

  useEffect(() => {
    if (!isLoading && campaigns.length && !readStored() && !campaigns.some((c) => c.month.startsWith(month))) {
      setMonthState(campaigns[0].month.slice(0, 7));
    }
  }, [isLoading, campaigns, month]);

  const setMonth = (m: string) => {
    setMonthState(m);
    try {
      localStorage.setItem(KEY, m);
    } catch {
      /* private mode */
    }
  };
  const campaign = campaigns.find((c) => c.month.startsWith(month)) ?? null;
  return <MonthContext.Provider value={{ month, setMonth, campaigns, campaign, loading: isLoading }}>{children}</MonthContext.Provider>;
}

export function useMonth(): MonthState {
  const ctx = useContext(MonthContext);
  if (!ctx) throw new Error('useMonth outside MonthProvider');
  return ctx;
}
