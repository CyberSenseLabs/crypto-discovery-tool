import { strFromU8, unzipSync } from "fflate";
import { beforeAll, describe, expect, test } from "vitest";
import { buildCbom, type Cbom } from "@/lib/cbom/build";
import { buildWorkbook, workbookSheets } from "@/lib/export/xlsx";
import { STYLE, columnLetter, escapeXml, writeXlsx } from "@/lib/export/xlsx-writer";
import { fixtureScanState } from "../helpers/fixture-scan";

let bom: Cbom;
let files: Record<string, string>;
beforeAll(async () => {
  bom = buildCbom(await fixtureScanState(), {
    uuid: "3e671687-395b-41f5-a30f-a58921a69b79",
    timestamp: new Date("2026-12-14T02:03:04Z"),
  });
  files = Object.fromEntries(
    Object.entries(unzipSync(buildWorkbook(bom))).map(([path, bytes]) => [path, strFromU8(bytes)]),
  );
});

const sheet = (name: string) => workbookSheets(bom).find((s) => s.name === name)!;
const column = (name: string, header: string) => {
  const spec = sheet(name);
  const index = spec.columns.findIndex((c) => c.header === header);
  expect(index).toBeGreaterThanOrEqual(0);
  return spec.rows.map((row) => row[index]);
};
const count = (type: string) =>
  bom.components.filter((c) => c.cryptoProperties.assetType === type).length;

describe("workbook contents", () => {
  test("has the six sheets in the order the spec lists", () => {
    expect(workbookSheets(bom).map((s) => s.name)).toEqual([
      "Cover",
      "Algorithms",
      "Keys",
      "Certificates",
      "Protocols",
      "Coverage",
    ]);
    expect([...files["xl/workbook.xml"].matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1])).toEqual(
      ["Cover", "Algorithms", "Keys", "Certificates", "Protocols", "Coverage"],
    );
  });

  test("has one row per key, certificate and endpoint in the CBOM", () => {
    expect(sheet("Keys").rows).toHaveLength(count("related-crypto-material"));
    expect(sheet("Certificates").rows).toHaveLength(count("certificate"));
    expect(sheet("Protocols").rows).toHaveLength(count("protocol"));
    for (const name of ["Keys", "Certificates", "Protocols", "Algorithms"]) {
      for (const row of sheet(name).rows) expect(row).toHaveLength(sheet(name).columns.length);
    }
  });

  test("lists every algorithm, with one row per resource that uses it directly", () => {
    const names = new Set(column("Algorithms", "Algorithm"));
    for (const component of bom.components) {
      if (component.cryptoProperties.assetType === "algorithm") expect(names.has(component.name)).toBe(true);
    }
    expect(column("Algorithms", "Resource")).toContain("example-app-uploads");
  });

  test("rows are sorted with priority 1 first", () => {
    for (const name of ["Keys", "Certificates", "Protocols"]) {
      const priorities = column(name, "Priority") as number[];
      expect(priorities).toEqual([...priorities].sort((a, b) => a - b));
    }
    expect(column("Protocols", "Priority")[0]).toBe(1);
  });

  test("uses plain-language statuses and keeps the assessment", () => {
    expect(column("Keys", "Quantum status")).toContain("Post-quantum");
    expect(column("Protocols", "Quantum status")).toContain("Hybrid post-quantum");
    expect(column("Protocols", "Classical status")).toContain("Broken or deprecated today");
    expect(column("Protocols", "Security policy")).toContain("ELBSecurityPolicy-2016-08");
    expect(column("Protocols", "Region")).toContain("All regions");
    expect(column("Protocols", "What to do").every((v) => String(v).length > 5)).toBe(true);
    expect(column("Keys", "Algorithm")).toContain("ML-DSA-65");
  });

  test("the cover states the account, readiness and that the rules are unverified", () => {
    const cover = sheet("Cover").rows;
    const find = (label: string) => cover.find((row) => row[0] === label)?.[1];
    expect(find("AWS account")).toBe("123456789012");
    expect(find("Readiness")).toBe("22%");
    expect(find("Data source")).toBe("demonstration data");
    expect(find("ISM check")).toMatch(/Not yet verified/);
    expect(find("CBOM serial number")).toBe(bom.serialNumber);
    expect(find("Keys")).toBe(count("related-crypto-material"));
    expect(cover.flat()).toContain("2 of 9 in-transit endpoints are post-quantum ready");
    expect(find("Counted separately")).toBe(
      "Endpoints with no ready setting from AWS: 3. Of these, offering post-quantum key exchange: 1",
    );
    expect(String(find("Signatures and certificates"))).toMatch(/^\d+%$/);
    expect(cover.flat().join(" ")).toMatch(/1 of \d+ customer-managed signing keys and certificates use ML-DSA-65 or ML-DSA-87/);
  });

  test("the coverage sheet lists what was not read", () => {
    expect(sheet("Coverage").rows).toContainEqual([
      "Service not read",
      "us-east-1",
      "transfer",
      "Access denied",
    ]);
    expect(sheet("Coverage").rows).toContainEqual(["Individual resources not read", "", "", 1]);
  });

  test("is built from the CBOM and nothing else", () => {
    const changed = structuredClone(bom);
    const key = changed.components.find((c) => c.cryptoProperties.assetType === "related-crypto-material")!;
    key.name = "renamed-in-the-cbom";
    const keys = workbookSheets(changed).find((s) => s.name === "Keys")!;
    expect(keys.rows.map((row) => row[1])).toContain("renamed-in-the-cbom");
  });
});

describe("workbook file", () => {
  test("contains the parts a spreadsheet application needs", () => {
    expect(Object.keys(files).sort()).toEqual(
      [
        "[Content_Types].xml",
        "_rels/.rels",
        "docProps/core.xml",
        "xl/_rels/workbook.xml.rels",
        "xl/styles.xml",
        "xl/workbook.xml",
        ...[1, 2, 3, 4, 5, 6].map((n) => `xl/worksheets/sheet${n}.xml`),
      ].sort(),
    );
  });

  test("every part is well-formed XML", () => {
    for (const [path, xml] of Object.entries(files)) {
      const parsed = new DOMParser().parseFromString(xml, "application/xml");
      expect(parsed.querySelector("parsererror"), path).toBeNull();
    }
  });

  test("table sheets have a frozen header, filters and column widths", () => {
    for (const n of [2, 3, 4, 5, 6]) {
      const xml = files[`xl/worksheets/sheet${n}.xml`];
      expect(xml).toContain('<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>');
      expect(xml).toMatch(/<autoFilter ref="A1:[A-Z]+\d+"\/>/);
      expect(xml).toMatch(/<col min="1" max="1" width="\d+" customWidth="1"\/>/);
      expect(xml).toContain(`<c r="A1" s="${STYLE.header}" t="inlineStr">`);
    }
    const cover = files["xl/worksheets/sheet1.xml"];
    expect(cover).not.toContain("<pane");
    expect(cover).not.toContain("<autoFilter");
    // Counts on the cover sit beside their labels instead of at the far right.
    expect(cover).toMatch(new RegExp(`<c r="B\\d+" s="${STYLE.left}"><v>\\d+</v></c>`));
  });

  test("priority cells are colour-coded", () => {
    const protocols = files["xl/worksheets/sheet5.xml"];
    expect(protocols).toContain(`<c r="A2" s="${STYLE.p1}"><v>1</v></c>`);
    expect(protocols).toMatch(new RegExp(`<c r="A\\d+" s="${STYLE.p2}"><v>2</v></c>`));
    expect(files["xl/worksheets/sheet3.xml"]).toMatch(new RegExp(`s="${STYLE.p3}"><v>3</v>`));
    // Three fills for priorities 1 to 3, after the two reserved fills and the header.
    expect(files["xl/styles.xml"]).toContain('<fills count="6">');
    expect(files["xl/styles.xml"]).toContain('<cellXfs count="10">');
  });

  test("is the same bytes for the same CBOM", () => {
    expect(Buffer.from(buildWorkbook(bom)).equals(Buffer.from(buildWorkbook(bom)))).toBe(true);
  });
});

describe("workbook writer", () => {
  const write = (rows: (string | number | null)[][]) =>
    strFromU8(
      unzipSync(
        writeXlsx({
          title: "t",
          creator: "c",
          created: new Date("2026-12-14T00:00:00Z"),
          sheets: [{ name: "Data: one/two", table: true, columns: [{ header: "A", width: 10 }], rows }],
        }),
      )["xl/worksheets/sheet1.xml"],
    );

  test("text that looks like a formula stays text", () => {
    const xml = write([["=HYPERLINK(\"http://example.com\")"], ["+1"], ["@SUM(A1)"]]);
    expect(xml).not.toContain("<f>");
    expect(xml).toContain('t="inlineStr"><is><t xml:space="preserve">=HYPERLINK(&quot;http://example.com&quot;)</t>');
  });

  test("escapes markup and drops characters XML cannot carry", () => {
    expect(escapeXml(`<a href="x">&</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;");
    expect(escapeXml("a\u0000b\u0008c\td")).toBe("abc\td");
    expect(write([["</t></is></c>"]])).toContain("&lt;/t&gt;&lt;/is&gt;&lt;/c&gt;");
  });

  test("numbers are numeric cells and empty values are empty cells", () => {
    const xml = write([[42], [null], [""]]);
    expect(xml).toContain('<c r="A2"><v>42</v></c>');
    expect(xml).toContain('<c r="A3"/>');
    expect(xml).toContain('<c r="A4"/>');
  });

  test("column letters", () => {
    expect([0, 25, 26, 27, 701, 702].map(columnLetter)).toEqual(["A", "Z", "AA", "AB", "ZZ", "AAA"]);
  });

  test("sheet names are made safe", () => {
    const workbook = strFromU8(
      unzipSync(
        writeXlsx({
          title: "t",
          creator: "c",
          created: new Date("2026-12-14T00:00:00Z"),
          sheets: [
            { name: "A/B:C[D]*?" + "x".repeat(40), table: false, columns: [{ header: "", width: 10 }], rows: [] },
          ],
        }),
      )["xl/workbook.xml"],
    );
    const name = /<sheet name="([^"]+)"/.exec(workbook)![1];
    expect(name).toHaveLength(31);
    expect(name).not.toMatch(/[\\/?*[\]:]/);
  });
});
