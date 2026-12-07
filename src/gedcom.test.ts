import { describe, expect, it } from "vitest";
import { displayFactTag, matchesPersonSearch, parseGedcom } from "./gedcom";

describe("parseGedcom", () => {
  it("parses names, continuation lines, events, and family references", () => {
    const data = parseGedcom(`0 HEAD
1 GEDC
2 VERS 5.5
0 @I1@ INDI
1 NAME Ada /Example/
1 SEX F
1 BIRT
2 DATE 12 MAR 1900
2 PLAC Sample Town
1 NOTE First line
2 CONT Second line
1 FAMC @F1@
0 @I2@ INDI
1 NAME Alan /Example/
1 FAMS @F1@
0 @F1@ FAM
1 HUSB @I2@
1 WIFE @I1@
0 @S1@ SOUR
1 TITL A family record
0 TRLR`);

    expect(data.people).toHaveLength(2);
    expect(data.people[0]).toMatchObject({
      id: "I1",
      name: "Ada Example",
      sex: "F",
      notes: ["First line\nSecond line"],
      familyAsChild: ["F1"],
    });
    expect(data.people[0].facts).toContainEqual({
      tag: "BIRT",
      value: "",
      date: "12 MAR 1900",
      place: "Sample Town",
    });
    expect(data.families).toEqual([
      { id: "F1", partners: ["I2", "I1"], children: [], facts: [] },
    ]);
    expect(data.sourceCount).toBe(1);
    expect(data.warnings).toBe(0);
  });

  it("uses explicit given and surname fields when present", () => {
    const data = parseGedcom(`0 @I1@ INDI
1 NAME Ada /Example/
2 GIVN Ada Lovelace
2 SURN Example`);

    expect(data.people[0].name).toBe("Ada Lovelace Example");
  });

  it("uses a readable fallback for empty legacy name fields", () => {
    const data = parseGedcom(`0 @I1@ INDI
1 NAME //`);

    expect(data.people[0].name).toBe("Unnamed person");
  });

  it("hides surrounding slashes in fact and note values", () => {
    const data = parseGedcom(`0 @I1@ INDI
1 ALIA /Bessie/
1 OCCU /Teacher/
1 RESI /Somewhere/
2 DATE /1900/
2 PLAC /Sample Town/
1 NOTE /A note/`);

    expect(data.people[0].facts).toEqual([
      { tag: "ALIA", value: "Bessie" },
      { tag: "OCCU", value: "Teacher" },
      { tag: "RESI", value: "Somewhere", date: "1900", place: "Sample Town" },
    ]);
    expect(data.people[0].notes).toEqual(["A note"]);
  });

  it("resolves shared note references and preserves unresolved references", () => {
    const data = parseGedcom(`0 @I1@ INDI
1 NOTE @NI00004@
1 NOTE @N_MISSING@
0 @NI00004@ NOTE A shared note
1 CONT with a second line`);

    expect(data.people[0].notes).toEqual([
      "A shared note\nwith a second line",
      "@N_MISSING@",
    ]);
  });

  it("labels the underscore-prefixed military service extension", () => {
    expect(displayFactTag("_MILT")).toBe("Military Service");
  });
});

describe("matchesPersonSearch", () => {
  const person = {
    id: "I1",
    name: "James A Healy",
    facts: [{ tag: "ALIA", value: "Jimmy Healy" }],
  };

  it("matches ordered name terms separated by other name parts", () => {
    expect(matchesPersonSearch(person, "James Healy")).toBe(true);
  });

  it("preserves partial-name and ID searches", () => {
    expect(matchesPersonSearch(person, "Jam Hea")).toBe(true);
    expect(matchesPersonSearch(person, "I1")).toBe(true);
  });

  it("matches alias fields", () => {
    expect(matchesPersonSearch(person, "Jimmy Healy")).toBe(true);
  });

  it("does not match name terms in reverse order", () => {
    expect(matchesPersonSearch(person, "Healy James")).toBe(false);
  });
});
