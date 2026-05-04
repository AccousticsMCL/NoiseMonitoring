import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useLocation } from "react-router-dom";

import type { NoiseMetricFilterId } from "../components/noiseSeries";
import type { NightInternalRefGraphValue } from "../components/chartTheme";

type AnalysisChartFiltersContextValue = {
  /** True on `/projects/:projectId` (analysis view). */
  sidebarFiltersVisible: boolean;
  chart1Hidden: NoiseMetricFilterId[];
  chart2Hidden: NoiseMetricFilterId[];
  setChart1Hidden: (v: NoiseMetricFilterId[]) => void;
  setChart2Hidden: (v: NoiseMetricFilterId[]) => void;
  /** Optional internal LAmax reference (graphs 1, 2, and night LAmax). */
  nightInternalRef: NightInternalRefGraphValue;
  setNightInternalRef: (v: NightInternalRefGraphValue) => void;
  /** Graph 4 (night LAmax): show LAmax −15 dB overlay when true. */
  showNightLamaxMinus15: boolean;
  setShowNightLamaxMinus15: (v: boolean) => void;
  /** Graph 4 (night LAmax): show LAmax −30 dB overlay when true. */
  showNightLamaxMinus30: boolean;
  setShowNightLamaxMinus30: (v: boolean) => void;
};

const AnalysisChartFiltersContext =
  createContext<AnalysisChartFiltersContextValue | null>(null);

export function AnalysisChartFiltersProvider({ children }: { children: ReactNode }) {
  const location = useLocation();
  const projectDetailMatch = location.pathname.match(/^\/projects\/([^/]+)$/);
  const sidebarFiltersVisible = projectDetailMatch !== null;
  const projectId = projectDetailMatch?.[1] ?? null;

  const [chart1Hidden, setChart1Hidden] = useState<NoiseMetricFilterId[]>([]);
  const [chart2Hidden, setChart2Hidden] = useState<NoiseMetricFilterId[]>([]);
  const [nightInternalRef, setNightInternalRef] =
    useState<NightInternalRefGraphValue>("none");
  const [showNightLamaxMinus15, setShowNightLamaxMinus15] = useState(true);
  const [showNightLamaxMinus30, setShowNightLamaxMinus30] = useState(true);

  useEffect(() => {
    if (!sidebarFiltersVisible) {
      setChart1Hidden([]);
      setChart2Hidden([]);
      setNightInternalRef("none");
      setShowNightLamaxMinus15(true);
      setShowNightLamaxMinus30(true);
    }
  }, [sidebarFiltersVisible]);

  useEffect(() => {
    setChart1Hidden([]);
    setChart2Hidden([]);
    setNightInternalRef("none");
    setShowNightLamaxMinus15(true);
    setShowNightLamaxMinus30(true);
  }, [projectId]);

  const value = useMemo(
    (): AnalysisChartFiltersContextValue => ({
      sidebarFiltersVisible,
      chart1Hidden,
      chart2Hidden,
      setChart1Hidden,
      setChart2Hidden,
      nightInternalRef,
      setNightInternalRef,
      showNightLamaxMinus15,
      setShowNightLamaxMinus15,
      showNightLamaxMinus30,
      setShowNightLamaxMinus30,
    }),
    [
      sidebarFiltersVisible,
      chart1Hidden,
      chart2Hidden,
      nightInternalRef,
      showNightLamaxMinus15,
      showNightLamaxMinus30,
    ],
  );

  return (
    <AnalysisChartFiltersContext.Provider value={value}>
      {children}
    </AnalysisChartFiltersContext.Provider>
  );
}

export function useAnalysisChartFilters(): AnalysisChartFiltersContextValue {
  const ctx = useContext(AnalysisChartFiltersContext);
  if (!ctx) {
    throw new Error(
      "useAnalysisChartFilters must be used within AnalysisChartFiltersProvider",
    );
  }
  return ctx;
}
