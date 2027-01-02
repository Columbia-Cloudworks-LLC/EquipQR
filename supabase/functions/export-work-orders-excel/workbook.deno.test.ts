import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { strFromU8, unzipSync } from "npm:fflate@0.8.4";
import { type AllExportRows, WORKSHEET_NAMES } from "../_shared/work-orders-export-data.ts";
import { generateWorkbook } from "./workbook.ts";

const rows: AllExportRows = {
  summaryRows: [], laborRows: [], pmRows: [], timelineRows: [], equipmentRows: [],
  costRows: [{
    workOrderId: "00007", workOrderTitle: "@label", equipmentName: "A & B",
    itemDescription: "=label", quantity: 2, unitPrice: 1.25, totalPrice: 2.5,
    fromInventory: false, dateAdded: "2026-07-04", addedBy: "Technician",
  }],
};

function openFile(buffer: ArrayBuffer) {
  const files = unzipSync(new Uint8Array(buffer));
  const xml = (part: string) => strFromU8(files[`xl/${part}.xml`]);
  const names = Array.from(xml("workbook").matchAll(/<sheet\b[^>]*\bname="([^"]+)"/g), m => m[1].replaceAll("&amp;", "&"));
  return { names, xml };
}

Deno.test("Excel includes the six sheets in order for an empty or absent selection", async () => {
  for (const selected of [undefined, []]) {
    const { names, xml } = openFile(await generateWorkbook(rows, selected));
    assertEquals(names, Object.values(WORKSHEET_NAMES));
    for (let i = 1; i <= names.length; i++) {
      const data = xml(`worksheets/sheet${i}`);
      assert(data.includes('<row r="1">'));
      assert(!/<f\b/.test(data));
    }
  }
});

Deno.test("costs-only workbooks preserve plain labels, numeric totals and bounded widths", async () => {
  const extra = { ...rows.costRows[0], itemDescription: "C".repeat(80), quantity: 1, totalPrice: 1.25 };
  const { names, xml } = openFile(await generateWorkbook({ ...rows, costRows: [...rows.costRows, extra] }, ["COSTS"]));
  assertEquals(names, ["Materials & Costs"]);
  const data = xml("worksheets/sheet1");
  assert(data.includes('width="50"'));
  assert(data.includes('<c r="D2" t="s">'));
  assert(!/<f\b/.test(data));
  for (const label of ["=label", "@label", "A &amp; B", "00007", "TOTAL"]) {
    assert(xml("sharedStrings").includes(`<t>${label}</t>`));
  }
  assert(data.includes('<c r="E4"><v>3</v></c>'));
  assert(data.includes('<c r="G4"><v>3.75</v></c>'));
});

Deno.test("an empty cost sheet has no total and invalid prices stop the export", async () => {
  const { xml } = openFile(await generateWorkbook({ ...rows, costRows: [] }, ["COSTS"]));
  assert(!xml("sharedStrings").includes("<t>TOTAL</t>"));
  const invalid = { ...rows.costRows[0], totalPrice: Number.NaN };
  await assertRejects(() => generateWorkbook({ ...rows, costRows: [invalid] }, ["COSTS"]), TypeError);
});
