import { useMemo } from 'react';
import { useCrmIndicators } from '../dashboardQueries';
import { lastMonthsRange, type Period } from './period';

/** Indicadores do período escolhido + série dos últimos 6 meses (para as evoluções). */
export const useCrmData = (period: Period) => {
  const history = useMemo(() => lastMonthsRange(6), []);
  const current = useCrmIndicators(period.startDate, period.endDate);
  const monthly = useCrmIndicators(history.startDate, history.endDate);
  return { current, monthly };
};
