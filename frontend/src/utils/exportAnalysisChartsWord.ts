import {
  Document,
  ImageRun,
  Packer,
  Paragraph,
  TextRun,
} from "docx";

import type { AnalysisChartExportSection } from "./collectAnalysisChartExports";
import { triggerDownload } from "./exportDownload";

/** Word content width for chart images (~6.5 in at 96 dpi). */
const WORD_IMAGE_WIDTH_PX = 624;
const WORD_IMAGE_HEIGHT_PX = Math.round((WORD_IMAGE_WIDTH_PX * 800) / 1400);

export type AnalysisChartsWordExportInput = {
  projectName?: string;
  locationLabel: string;
  sections: AnalysisChartExportSection[];
};

function chartImageParagraph(png: Uint8Array): Paragraph {
  return new Paragraph({
    children: [
      new ImageRun({
        data: png,
        type: "png",
        transformation: {
          width: WORD_IMAGE_WIDTH_PX,
          height: WORD_IMAGE_HEIGHT_PX,
        },
      }),
    ],
    spacing: { after: 200 },
  });
}

export async function downloadAnalysisChartsWord(
  input: AnalysisChartsWordExportInput,
  fileBase: string,
): Promise<void> {
  const children: Paragraph[] = [
    new Paragraph({
      children: [
        new TextRun({
          text: "Analysis charts",
          bold: true,
          size: 32,
        }),
      ],
      spacing: { after: 120 },
    }),
  ];

  if (input.projectName?.trim()) {
    children.push(
      new Paragraph({
        children: [new TextRun({ text: input.projectName.trim(), size: 24 })],
        spacing: { after: 80 },
      }),
    );
  }

  children.push(
    new Paragraph({
      children: [
        new TextRun({
          text: `Location: ${input.locationLabel.trim()}`,
          size: 24,
        }),
      ],
      spacing: { after: 200 },
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: "Charts reflect the current view (metric visibility, LA90 mode, and LAmax display options). Daytime is 07:00–23:00 local; night-time is 23:00–07:00 (07:00:00 is daytime).",
          size: 20,
        }),
      ],
      spacing: { after: 240 },
    }),
  );

  for (const section of input.sections) {
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: section.sectionTitle,
            bold: true,
            size: 26,
          }),
        ],
        spacing: { before: 200, after: 120 },
      }),
    );

    for (const plot of section.plots) {
      children.push(
        new Paragraph({
          children: [
            new TextRun({
              text: plot.caption,
              italics: true,
              size: 22,
            }),
          ],
          spacing: { after: 80 },
        }),
        chartImageParagraph(plot.png),
      );
    }
  }

  const doc = new Document({
    sections: [
      {
        properties: {},
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  triggerDownload(blob, `${fileBase}-analysis-charts.docx`);
}
