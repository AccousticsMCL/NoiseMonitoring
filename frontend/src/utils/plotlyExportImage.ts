import { Plotly } from "../plotly";

const DEFAULT_EXPORT_WIDTH = 1400;
const DEFAULT_EXPORT_HEIGHT = 800;
const DEFAULT_EXPORT_SCALE = 2;

type PlotlyBundle = {
  toImage?: (
    div: HTMLElement,
    opts: {
      format: string;
      width: number;
      height: number;
      scale?: number;
    },
  ) => Promise<string>;
  react?: (
    div: HTMLElement,
    figure: {
      data: unknown;
      layout?: unknown;
      config?: unknown;
      frames?: unknown;
    },
  ) => Promise<unknown>;
  purge?: (div: HTMLElement) => void;
};

/** Plotly graph div after the chart has rendered (class varies by Plotly version). */
export type PlotlyGraphDiv = HTMLElement & {
  data?: unknown[];
  layout?: Record<string, unknown>;
  config?: Record<string, unknown>;
  _fullData?: unknown[];
  _fullLayout?: {
    title?: { text?: string };
    width?: number;
    height?: number;
  };
  _transitionData?: { _frames?: unknown[] };
  on?: (event: string, handler: (...args: unknown[]) => void) => void;
};

const PLOTLY_GRAPH_SELECTOR = ".js-plotly-plot, .plotly-graph-div";

function isPlotlyGraphRoot(el: HTMLElement): el is PlotlyGraphDiv {
  if (el.classList.contains("js-plotly-plot") || el.classList.contains("plotly-graph-div")) {
    return true;
  }
  const gd = el as PlotlyGraphDiv;
  return (
    typeof gd.on === "function" &&
    (gd._fullLayout != null ||
      gd.layout != null ||
      (Array.isArray(gd.data) && gd.data.length > 0) ||
      (Array.isArray(gd._fullData) && gd._fullData.length > 0))
  );
}

/** Walk up from a rendered SVG node to the Plotly graph root react-plotly owns. */
function resolvePlotlyGraphDiv(
  start: Element,
  boundary: ParentNode,
): PlotlyGraphDiv | null {
  let el: HTMLElement | null = start.parentElement;
  while (el && boundary.contains(el)) {
    if (isPlotlyGraphRoot(el)) return el;
    el = el.parentElement;
  }
  return null;
}

function dedupeNestedPlotlyRoots(divs: PlotlyGraphDiv[]): PlotlyGraphDiv[] {
  return divs.filter(
    (gd) => !divs.some((other) => other !== gd && other.contains(gd)),
  );
}

/** Find rendered Plotly graph roots under a container. */
export function findPlotlyGraphDivs(root: ParentNode): PlotlyGraphDiv[] {
  const found = new Map<HTMLElement, PlotlyGraphDiv>();

  const add = (el: PlotlyGraphDiv | null | undefined) => {
    if (!el || !root.contains(el)) return;
    found.set(el, el);
  };

  for (const el of root.querySelectorAll<HTMLElement>(PLOTLY_GRAPH_SELECTOR)) {
    if (isPlotlyGraphRoot(el)) add(el);
  }

  for (const container of root.querySelectorAll(".svg-container")) {
    add(resolvePlotlyGraphDiv(container, root));
  }

  for (const svg of root.querySelectorAll(".main-svg")) {
    add(resolvePlotlyGraphDiv(svg, root));
  }

  return dedupeNestedPlotlyRoots([...found.values()]);
}

/** Poll until Plotly graphs appear under `root`, or timeout. */
export async function waitForPlotlyGraphDivs(
  root: ParentNode,
  options?: { timeoutMs?: number; intervalMs?: number },
): Promise<PlotlyGraphDiv[]> {
  const timeoutMs = options?.timeoutMs ?? 8000;
  const intervalMs = options?.intervalMs ?? 100;
  const deadline = Date.now() + timeoutMs;

  let divs = findPlotlyGraphDivs(root);
  while (divs.length === 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
    divs = findPlotlyGraphDivs(root);
  }

  return divs;
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;
  if (!base64) throw new Error("Plotly returned an empty image.");
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function clonePlotlyJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function plotPayloadFromGraphDiv(gd: PlotlyGraphDiv): {
  data: unknown[] | undefined;
  layout: Record<string, unknown> | undefined;
  config: Record<string, unknown> | undefined;
  frames: unknown[] | null | undefined;
} {
  return {
    data: gd.data ?? gd._fullData,
    layout: gd.layout ?? gd._fullLayout,
    config: gd.config,
    frames: gd._transitionData?._frames ?? null,
  };
}

function plotTitleFromGraphDiv(gd: PlotlyGraphDiv): string | undefined {
  const text = gd._fullLayout?.title?.text;
  return typeof text === "string" && text.trim() ? text.trim() : undefined;
}

function captionFromDom(gd: HTMLElement): string | undefined {
  const host = gd.closest("[data-export-caption]");
  const attr = host?.getAttribute("data-export-caption");
  return attr?.trim() ? attr : undefined;
}

export function resolvePlotCaption(
  gd: PlotlyGraphDiv,
  sectionTitle: string,
  indexInSection: number,
): string {
  return (
    captionFromDom(gd) ??
    plotTitleFromGraphDiv(gd) ??
    (indexInSection === 0 ? sectionTitle : `${sectionTitle} (${indexInSection + 1})`)
  );
}

const exportImageOptions = {
  format: "png",
  width: DEFAULT_EXPORT_WIDTH,
  height: DEFAULT_EXPORT_HEIGHT,
  scale: DEFAULT_EXPORT_SCALE,
};

function plotlyLib(): PlotlyBundle {
  if (typeof window !== "undefined") {
    const globalPlotly = (window as Window & { Plotly?: PlotlyBundle }).Plotly;
    if (globalPlotly && typeof globalPlotly.toImage === "function") {
      return globalPlotly;
    }
  }
  return Plotly as unknown as PlotlyBundle;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Failed to rasterise chart SVG."));
    img.src = url;
  });
}

async function plotlyToPngFromDiv(
  plotly: PlotlyBundle,
  div: HTMLElement,
): Promise<Uint8Array> {
  if (typeof plotly.toImage !== "function") {
    throw new Error("Plotly image export is not available in this build.");
  }
  const dataUrl = await plotly.toImage(div, exportImageOptions);
  return dataUrlToUint8Array(dataUrl);
}

async function plotlyGraphDivToPngViaSvg(gd: PlotlyGraphDiv): Promise<Uint8Array> {
  const svgContainer = gd.querySelector(".svg-container");
  const svg =
    (gd.querySelector(".main-svg") as SVGSVGElement | null) ??
    (svgContainer?.querySelector("svg") as SVGSVGElement | null);
  if (!svg) throw new Error("Chart SVG not found.");

  const layout = gd._fullLayout ?? gd.layout;
  const width =
    typeof layout?.width === "number" && layout.width > 0
      ? layout.width
      : gd.clientWidth || DEFAULT_EXPORT_WIDTH;
  const height =
    typeof layout?.height === "number" && layout.height > 0
      ? layout.height
      : gd.clientHeight || DEFAULT_EXPORT_HEIGHT;

  const cloned = svg.cloneNode(true) as SVGSVGElement;
  cloned.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  cloned.setAttribute("width", String(width));
  cloned.setAttribute("height", String(height));
  if (!cloned.getAttribute("viewBox")) {
    cloned.setAttribute("viewBox", `0 0 ${width} ${height}`);
  }

  const xml = new XMLSerializer().serializeToString(cloned);
  const url = URL.createObjectURL(
    new Blob([xml], { type: "image/svg+xml;charset=utf-8" }),
  );

  try {
    const img = await loadImage(url);
    const canvas = document.createElement("canvas");
    canvas.width = width * DEFAULT_EXPORT_SCALE;
    canvas.height = height * DEFAULT_EXPORT_SCALE;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas is not available.");
    ctx.scale(DEFAULT_EXPORT_SCALE, DEFAULT_EXPORT_SCALE);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (value) => (value ? resolve(value) : reject(new Error("PNG encoding failed."))),
        "image/png",
      );
    });
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function plotlyGraphDivToPngViaOffscreen(
  plotly: PlotlyBundle,
  source: PlotlyGraphDiv,
): Promise<Uint8Array> {
  const { data, layout, config, frames } = plotPayloadFromGraphDiv(source);
  if (!data?.length || !layout) {
    throw new Error("Chart data not available for export.");
  }
  if (typeof plotly.react !== "function") {
    throw new Error("Plotly cannot re-render chart for export.");
  }

  const temp = document.createElement("div");
  temp.style.cssText = `position:fixed;left:-${DEFAULT_EXPORT_WIDTH + 100}px;top:0;width:${DEFAULT_EXPORT_WIDTH}px;height:${DEFAULT_EXPORT_HEIGHT}px;visibility:hidden;pointer-events:none;`;
  document.body.appendChild(temp);

  try {
    await plotly.react(temp, {
      data: clonePlotlyJson(data),
      layout: {
        ...clonePlotlyJson(layout),
        width: DEFAULT_EXPORT_WIDTH,
        height: DEFAULT_EXPORT_HEIGHT,
        autosize: false,
      },
      config: {
        ...clonePlotlyJson(config ?? {}),
        displayModeBar: false,
        staticPlot: true,
        responsive: false,
      },
      frames: frames ? clonePlotlyJson(frames) : undefined,
    });
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return await plotlyToPngFromDiv(plotly, temp);
  } finally {
    plotly.purge?.(temp);
    temp.remove();
  }
}

/** Rasterise a rendered Plotly graph div to PNG bytes. */
export async function plotlyGraphDivToPng(gd: PlotlyGraphDiv): Promise<Uint8Array> {
  const plotly = plotlyLib();
  const errors: string[] = [];

  if (typeof plotly.toImage === "function") {
    try {
      return await plotlyToPngFromDiv(plotly, gd);
    } catch (err) {
      errors.push(err instanceof Error ? err.message : "direct export failed");
    }
  }

  try {
    return await plotlyGraphDivToPngViaOffscreen(plotly, gd);
  } catch (err) {
    errors.push(err instanceof Error ? err.message : "offscreen export failed");
  }

  try {
    return await plotlyGraphDivToPngViaSvg(gd);
  } catch (err) {
    errors.push(err instanceof Error ? err.message : "svg export failed");
  }

  throw new Error(
    errors.length > 0
      ? `Could not export chart: ${errors.join("; ")}`
      : "Could not export chart.",
  );
}
