import type { NoiseReadingOut } from "../types/api";
import { NOISE_COLORS } from "./chartTheme";

/** Dropdown values for hiding a full noise trace on charts 1 & 2. */
export type NoiseMetricFilterId =
  | "LAeq"
  | "LA90"
  | "LA10"
  | "LAmax"
  | "LAmin";

export interface NoiseSeriesSpec {
  filterId: NoiseMetricFilterId;
  key: keyof NoiseReadingOut;
  /** Trace name in Plotly legend. */
  plotLabel: string;
  color: string;
}

/** Legend order: LAeq, LA90, LA10, LAmax, LAmin. */
export const NOISE_SERIES_SPECS: NoiseSeriesSpec[] = [
  {
    filterId: "LAeq",
    key: "db_level",
    plotLabel: "LAeq",
    color: NOISE_COLORS.laeq,
  },
  {
    filterId: "LA90",
    key: "la90",
    plotLabel: "LA90",
    color: NOISE_COLORS.la90,
  },
  {
    filterId: "LA10",
    key: "la10",
    plotLabel: "LA10",
    color: NOISE_COLORS.la10,
  },
  {
    filterId: "LAmax",
    key: "lmax",
    plotLabel: "LAmax",
    color: NOISE_COLORS.lmax,
  },
  {
    filterId: "LAmin",
    key: "lmin",
    plotLabel: "LAmin",
    color: NOISE_COLORS.lmin,
  },
];

export const NOISE_METRIC_FILTER_OPTIONS = NOISE_SERIES_SPECS.map((s) => ({
  value: s.filterId,
  label: s.filterId,
}));
