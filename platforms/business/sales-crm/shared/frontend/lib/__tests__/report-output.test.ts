import { buildReportPdf, type ReportArtifact } from "../report-output";
import { pdfText } from "./pdf-text";

const artifact: ReportArtifact = {
  title: "Sales Dashboard",
  subtitle: "Sales CRM dashboard snapshot",
  generatedAt: "2026-11-20T09:26:08.138Z",
  generatedBy: "Subrat SuperAdmin",
  summary: {
    totalLeads: 3,
    activeLeadsPercentage: "50%",
    opportunityValue: "₹1,25,000",
  },
  context: { dashboardType: "Sales", dashboardMode: "team" },
  sections: [
    {
      title: "Lead Funnel",
      rows: [
        {
          groupName: "Created / Cold",
          stages: ["Created", "Cold"],
          count: 3,
          meaning: "New or unengaged",
          isBottleneck: false,
        },
      ],
    },
  ],
};

describe("formal Sales CRM PDF export", () => {
  it("creates a bordered report with human-readable labels and structured table columns", () => {
    const pdf = buildReportPdf(artifact);

    expect(pdf).toMatch(/^%PDF-1\.4/);
    expect(pdf).toContain("Sales Dashboard");
    expect(pdf).toContain("Executive Summary");
    expect(pdf).toContain("Lead Funnel");
    expect(pdf).toContain("Group Name");
    expect(pdf).toContain("Is Bottleneck");
    expect(pdf).toContain("Created, Cold");
    expect(pdf).toContain("INR 1,25,000");
    expect(pdf).toContain("Sales CRM - Confidential");
    expect(pdf).not.toContain("groupName:");
    expect(pdf).not.toContain("â");
  });

  it("paginates long tables and repeats the table heading", () => {
    const pdf = buildReportPdf({
      ...artifact,
      sections: [{
        title: "Owner Performance",
        rows: Array.from({ length: 80 }, (_, index) => ({ owner: `Owner ${index + 1}`, leads: index, followUps: index + 2 })),
      }],
    });

    const pageCount = Number(pdf.match(/\/Count (\d+)/)?.[1]);
    expect(pageCount).toBeGreaterThan(1);
    expect(pdf.match(/Owner Performance/g)?.length).toBeGreaterThan(1);
    expect(pdf).toContain(`Page 1 of ${pageCount}`);
  });
});

describe("generic report extensions (empty sections, headline figures, metadata first)", () => {
  it("draws a bordered empty-state section only when asked, and leaves other empty sections out as before", () => {
    const text = pdfText(buildReportPdf({ ...artifact, sections: [{ title: "Quiet Section", rows: [], emptyMessage: "No data available for the selected filters" }, { title: "Silent Section", rows: [] }] }));
    expect(text).toContain("Quiet Section");
    expect(text).toContain("No data available for the selected filters");
    expect(text).not.toContain("Silent Section");
  });

  it("draws a keyValue section as a label/value table and hides internal keys inside it", () => {
    const text = pdfText(buildReportPdf({ ...artifact, sections: [{ title: "Headline", rows: [], keyValue: { "New leads": 4, ownerId: "cabc000000000000000000009", Pipeline: "₹1,000" } }] }));
    expect(text).toContain("Headline");
    expect(text).toMatch(/New Leads\n4/);
    expect(text).toContain("INR 1,000");
    expect(text).not.toContain("cabc0000");
    expect(text).not.toContain("Owner Id");
  });

  it("puts the report details before the executive summary only when metadataFirst is set", () => {
    const first = pdfText(buildReportPdf({ ...artifact, metadataFirst: true }));
    expect(first.indexOf("Report Context")).toBeLessThan(first.indexOf("Executive Summary"));
    const classic = pdfText(buildReportPdf(artifact));
    expect(classic.indexOf("Executive Summary")).toBeLessThan(classic.indexOf("Report Context"));
  });
});
