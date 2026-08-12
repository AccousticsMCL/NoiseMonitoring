import JSZip from "jszip";

import { collectAnalysisChartExports } from "./collectAnalysisChartExports";
import { slugifyFileBase } from "./exportNightLamaxTable";
import { triggerDownload } from "./exportDownload";
import {
  plotlyGraphDivToPng,
  resolvePlotCaption,
  waitForPlotlyGraphDivs,
} from "./plotlyExportImage";

async function buildPngZipBlob(
  files: { path: string; png: Uint8Array }[],
): Promise<Blob> {
  const zip = new JSZip();
  for (const { path, png } of files) {
    zip.file(path, png);
  }
  return zip.generateAsync({ type: "blob" });
}

/**
 * Rasterise every rendered Plotly graph under `root` and download one ZIP
 * containing a PNG per chart (avoids the browser blocking multiple saves).
 */
export async function downloadChartPngsFromContainer(
  root: HTMLElement,
  fileBase: string,
  sectionTitle = "Chart",
): Promise<number> {
  const graphDivs = await waitForPlotlyGraphDivs(root);
  if (graphDivs.length === 0) {
    throw new Error("Charts are still loading — try again in a moment.");
  }

  const base = slugifyFileBase(fileBase);
  const files: { path: string; png: Uint8Array }[] = [];
  const graphDivList = [...graphDivs];

  for (let plotIndex = 0; plotIndex < graphDivList.length; plotIndex++) {
    const gd = graphDivList[plotIndex]!;
    const caption = resolvePlotCaption(gd, sectionTitle, plotIndex);
    const slug = slugifyFileBase(caption);
    const png = await plotlyGraphDivToPng(gd);
    files.push({ path: `${slug}.png`, png });
  }

  const blob = await buildPngZipBlob(files);
  triggerDownload(blob, `${base}-graphs.zip`);
  return graphDivs.length;
}

/** Download all analysis chart sections as one ZIP of PNG files. */
export async function downloadAnalysisChartsPngZip(
  root: HTMLElement,
  fileBase: string,
): Promise<number> {
  const sections = await collectAnalysisChartExports(root);
  const base = slugifyFileBase(fileBase);
  const files: { path: string; png: Uint8Array }[] = [];

  for (const section of sections) {
    const sectionSlug = slugifyFileBase(section.sectionTitle);
    for (let plotIndex = 0; plotIndex < section.plots.length; plotIndex++) {
      const plot = section.plots[plotIndex]!;
      const plotSlug = slugifyFileBase(plot.caption);
      files.push({
        path: `${sectionSlug}/${plotSlug}-${plotIndex + 1}.png`,
        png: plot.png,
      });
    }
  }

  if (files.length === 0) {
    throw new Error("No charts to export.");
  }

  const blob = await buildPngZipBlob(files);
  triggerDownload(blob, `${base}-charts.zip`);
  return files.length;
}
