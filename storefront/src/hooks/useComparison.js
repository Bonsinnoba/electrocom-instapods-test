import { createContext, useContext } from 'react';

export const ComparisonContext = createContext();

export const useComparison = () => {
  const ctx = useContext(ComparisonContext);
  if (!ctx) throw new Error('useComparison must be used within a ComparisonProvider');
  return ctx;
};
