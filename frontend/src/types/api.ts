export interface LocationOut {
  id: string;
  index: number;
  label: string;
  noise_storage_path: string | null;
}

export interface ProjectSummary {
  id: string;
  name: string;
  date_recorded: string; // ISO date
  num_locations: number;
  created_at: string;
}

export interface ProjectOut extends ProjectSummary {
  locations: LocationOut[];
  weather_storage_path: string | null;
}

export interface NoiseReadingOut {
  id: string;
  ts: string; // ISO timestamp
  db_level: number; // LAeq for the 15-min interval
  lmax?: number | null; // LAFmax
  lmin?: number | null; // LAFmin
  la10?: number | null;
  la90?: number | null;
  excluded: boolean;
}

export interface WeatherReadingOut {
  ts: string;
  wind_speed: number | null;
  rainfall: number | null;
}

export interface AcousticStats {
  count_included: number;
  count_excluded: number;
  laeq: number | null;
  la10: number | null;
  la90: number | null;
  lmax: number | null;
  lmin: number | null;
}

export interface PeriodStatsOut {
  period: "day" | "night";
  date: string; // ISO date
  start: string; // ISO datetime
  end: string;
  count: number;
  laeq: number | null;
  lmax: number | null;
  lmin: number | null;
  la10: number | null;
  la90: number | null;
}

export interface LocationData {
  location: LocationOut;
  noise: NoiseReadingOut[];
  weather_aligned: WeatherReadingOut[];
  stats: AcousticStats;
  daily_summary: PeriodStatsOut[];
}
