/**
 * Single Plotly bundle shared by react-plotly charts and PNG export.
 * Importing plotly.js-dist-min from multiple paths can duplicate the module
 * and break Plotly.toImage on rendered charts.
 */
import PlotlyImport from "plotly.js-dist-min";
import createPlotlyComponentFactory from "react-plotly.js/factory";

function loadPlotly(): typeof PlotlyImport {
  const mod = PlotlyImport as { default?: typeof PlotlyImport };
  return mod.default ?? PlotlyImport;
}

const Plotly = loadPlotly();

if (typeof window !== "undefined") {
  (window as unknown as { Plotly?: typeof PlotlyImport }).Plotly = Plotly;
}

const createPlotlyComponent =
  typeof createPlotlyComponentFactory === "function"
    ? createPlotlyComponentFactory
    : (createPlotlyComponentFactory as { default: typeof createPlotlyComponentFactory })
        .default;

export { Plotly };
export const Plot = createPlotlyComponent(Plotly);
