import {
  findPlotlyGraphDivs,
  plotlyGraphDivToPng,
  resolvePlotCaption,
  waitForPlotlyGraphDivs,
} from "./plotlyExportImage";

export type AnalysisChartExportPlot = {
  caption: string;
  png: Uint8Array;
};

export type AnalysisChartExportSection = {
  sectionTitle: string;
  sectionOrder: number;
  plots: AnalysisChartExportPlot[];
};

const SECTION_ATTR = "data-export-section";
const SECTION_ORDER_ATTR = "data-export-section-order";

/**
 * Walk the analysis charts grid and capture every rendered Plotly graph
 * grouped by {@link SECTION_ATTR} wrappers.
 */
export async function collectAnalysisChartExports(
  root: HTMLElement,
): Promise<AnalysisChartExportSection[]> {
  const sectionHosts = root.querySelectorAll<HTMLElement>(`[${SECTION_ATTR}]`);
  if (sectionHosts.length === 0) {
    throw new Error("No chart sections found to export.");
  }

  await waitForPlotlyGraphDivs(root, { timeoutMs: 4000 });

  const sections: AnalysisChartExportSection[] = [];

  for (const host of sectionHosts) {
    const sectionTitle = host.getAttribute(SECTION_ATTR)?.trim();
    if (!sectionTitle) continue;

    const orderRaw = host.getAttribute(SECTION_ORDER_ATTR);
    const sectionOrder = orderRaw ? Number(orderRaw) : sections.length + 1;

    const graphDivs = findPlotlyGraphDivs(host);
    if (graphDivs.length === 0) continue;

    const plots: AnalysisChartExportPlot[] = [];
    let plotIndex = 0;
    for (const gd of graphDivs) {
      try {
        const png = await plotlyGraphDivToPng(gd);
        plots.push({
          caption: resolvePlotCaption(gd, sectionTitle, plotIndex),
          png,
        });
        plotIndex += 1;
      } catch (err) {
        const caption = resolvePlotCaption(gd, sectionTitle, plotIndex);
        const detail = err instanceof Error ? err.message : "Unknown error";
        throw new Error(`Failed to export "${caption}" in ${sectionTitle}: ${detail}`);
      }
    }

    sections.push({
      sectionTitle,
      sectionOrder: Number.isFinite(sectionOrder) ? sectionOrder : sections.length + 1,
      plots,
    });
  }

  sections.sort((a, b) => a.sectionOrder - b.sectionOrder);

  if (sections.every((s) => s.plots.length === 0)) {
    throw new Error("Charts are still loading — try again in a moment.");
  }

  return sections;
}
