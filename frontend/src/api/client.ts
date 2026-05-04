import type {
  LocationData,
  NoiseReadingOut,
  ProjectOut,
  ProjectSummary,
} from "../types/api";

const BASE = "/api";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${url}`, init);
  if (!res.ok) {
    const text = await res.text();
    let detail = text.trim() || res.statusText;
    try {
      const body = JSON.parse(text) as { detail?: unknown };
      if (body.detail !== undefined) {
        detail =
          typeof body.detail === "string"
            ? body.detail
            : JSON.stringify(body.detail);
      }
    } catch {
      /* keep plain-text / HTML error body */
    }
    throw new Error(`${res.status} ${res.statusText}: ${detail}`);
  }
  if (res.status === 204) return undefined as unknown as T;
  return (await res.json()) as T;
}

export const api = {
  listProjects: () => request<ProjectSummary[]>("/projects"),
  getProject: (id: string) => request<ProjectOut>(`/projects/${id}`),
  deleteProject: (id: string) =>
    request<void>(`/projects/${id}`, { method: "DELETE" }),

  createProject: async (args: {
    name: string;
    dateRecorded: string; // YYYY-MM-DD
    locations: { index: number; label: string }[];
    noiseFiles: File[]; // ordered to match locations
    weatherFile: File;
  }): Promise<ProjectOut> => {
    const form = new FormData();
    form.append("name", args.name);
    form.append("date_recorded", args.dateRecorded);
    form.append("locations_json", JSON.stringify(args.locations));
    for (const f of args.noiseFiles) form.append("noise_files", f, f.name);
    form.append("weather_file", args.weatherFile, args.weatherFile.name);
    return request<ProjectOut>("/projects", { method: "POST", body: form });
  },

  getLocationData: (id: string) =>
    request<LocationData>(`/locations/${id}/data`),

  setExcluded: (readingId: string, excluded: boolean) =>
    request<NoiseReadingOut>(`/noise-readings/${readingId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ excluded }),
    }),
};
