export interface Fact {
  tag: string;
  value: string;
  type?: string;
  date?: string;
  place?: string;
  sources?: SourceCitation[];
}

export interface SourceCitation {
  title: string;
  url?: string;
}

export interface Person {
  id: string;
  name: string;
  firstName: string;
  surname: string;
  sex: string;
  facts: Fact[];
  sources?: SourceCitation[];
  notes: string[];
  familyAsChild: string[];
  familyAsSpouse: string[];
}

export interface Family {
  id: string;
  partners: string[];
  children: string[];
  facts: Fact[];
  sources?: SourceCitation[];
}

export interface GedcomData {
  people: Person[];
  families: Family[];
  sourceCount: number;
  warnings: number;
}

interface Node {
  tag: string;
  value: string;
  children: Node[];
}

interface RecordNode extends Node {
  id: string;
}

const PERSON_METADATA = new Set([
  "NAME",
  "SEX",
  "FAMC",
  "FAMS",
  "NOTE",
  "SOUR",
  "OBJE",
  "CHAN",
  "REFN",
  "RIN",
  "_NSDATA",
]);

const FAMILY_METADATA = new Set([
  "HUSB",
  "WIFE",
  "CHIL",
  "NOTE",
  "SOUR",
  "OBJE",
  "CHAN",
  "REFN",
  "RIN",
]);

function child(node: Node, tag: string): Node | undefined {
  return node.children.find((item) => item.tag === tag);
}

function children(node: Node, tag: string): Node[] {
  return node.children.filter((item) => item.tag === tag);
}

function reference(value: string): string | undefined {
  const match = value.match(/^@([^@]+)@$/);
  return match?.[1];
}

function displayValue(value: string): string {
  const trimmed = value.trim();
  return trimmed.startsWith("/") && trimmed.endsWith("/")
    ? trimmed.slice(1, -1).trim()
    : trimmed;
}

function webUrl(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed && /^https?:\/\/\S+$/i.test(trimmed) ? trimmed : undefined;
}

function sourceCitations(
  nodes: Node[],
  sourcesById: Map<string, RecordNode>,
): SourceCitation[] {
  return nodes.flatMap((citation) => {
    const value = displayValue(citation.value);
    const id = reference(value);
    const source = id ? sourcesById.get(id) : undefined;
    const sourceTitle = source
      ? displayValue(child(source, "TITL")?.value ?? source.value)
      : "";
    const urlNode = source?.children.find((item) =>
      ["URL", "WWW", "_URL", "_WWW"].includes(item.tag),
    );
    const url = webUrl(urlNode?.value) ?? (!id ? webUrl(value) : undefined);
    const title =
      sourceTitle || (id ? (url ? "View source" : `Source ${id}`) : value);
    return title ? [{ title, ...(url ? { url } : {}) }] : [];
  });
}

function recordName(
  node: Node,
): Pick<Person, "name" | "firstName" | "surname"> {
  const nameNode = child(node, "NAME");
  const given = nameNode ? child(nameNode, "GIVN")?.value.trim() : undefined;
  const surname = nameNode ? child(nameNode, "SURN")?.value.trim() : undefined;
  if (given || surname) {
    return {
      name: [given, surname].filter(Boolean).join(" "),
      firstName: given?.split(/\s+/)[0] ?? "",
      surname: surname ?? "",
    };
  }

  const raw = nameNode?.value.trim() ?? "";
  const match = raw.match(/^(.*?)\/([^/]*)\/(.*)$/);
  if (match) {
    const givenName = match[1].trim();
    const familyName = match[2].trim();
    return {
      name:
        [givenName, familyName, match[3].trim()].filter(Boolean).join(" ") ||
        "Unnamed person",
      firstName: givenName.split(/\s+/)[0] ?? "",
      surname: familyName,
    };
  }

  const name = raw || "Unnamed person";
  const parts = raw.split(/\s+/);
  return {
    name,
    firstName: parts[0] ?? "",
    surname: parts.length > 1 ? parts[parts.length - 1] : (parts[0] ?? ""),
  };
}

function facts(
  node: Node,
  excludedTags: Set<string>,
  sourcesById: Map<string, RecordNode>,
): Fact[] {
  return node.children
    .filter((item) => !excludedTags.has(item.tag))
    .map((item) => {
      const place = child(item, "PLAC")?.value;
      const date = child(item, "DATE")?.value;
      const type = item.tag === "EVEN" ? child(item, "TYPE")?.value : undefined;
      const displayType = type ? displayValue(type) : "";
      const citations = sourceCitations(children(item, "SOUR"), sourcesById);
      return {
        tag: item.tag,
        value: displayValue(item.value),
        ...(displayType ? { type: displayType } : {}),
        ...(date ? { date: displayValue(date) } : {}),
        ...(place ? { place: displayValue(place) } : {}),
        ...(citations.length ? { sources: citations } : {}),
      };
    });
}

function parseRecords(text: string): {
  records: RecordNode[];
  warnings: number;
} {
  const records: RecordNode[] = [];
  const stack: Node[] = [];
  let warnings = 0;
  const lines = text.replace(/^\uFEFF/, "").split(/\r\n?|\n/);

  for (const line of lines) {
    if (!line.trim()) continue;
    const match = line.match(
      /^(\d+)\s+(?:@([^@\s]+)@\s+)?([^\s]+)(?:\s(.*))?$/,
    );
    if (!match) {
      warnings += 1;
      continue;
    }

    const level = Number(match[1]);
    const id = match[2];
    const tag = match[3];
    const value = match[4] ?? "";
    if (level === 0) {
      const node: RecordNode = { tag, value, children: [], id: id ?? "" };
      records.push(node);
      stack.length = 1;
      stack[0] = node;
      continue;
    }

    const parent = stack[level - 1];
    if (!parent || level > stack.length) {
      warnings += 1;
      continue;
    }

    if (tag === "CONT" || tag === "CONC") {
      parent.value += `${tag === "CONT" ? "\n" : ""}${value}`;
      stack.length = level;
      continue;
    }

    const node: Node = { tag, value, children: [] };
    parent.children.push(node);
    stack.length = level;
    stack[level] = node;
  }

  return { records, warnings };
}

function extractFacts(
  record: Node,
  excludedTags: Set<string>,
  sourcesById: Map<string, RecordNode>,
): Fact[] {
  return facts(record, excludedTags, sourcesById);
}

export function parseGedcom(text: string): GedcomData {
  const { records, warnings: parseWarnings } = parseRecords(text);
  const peopleById = new Map<string, Person>();
  const familiesById = new Map<string, Family>();
  const notesById = new Map<string, string>();
  const sourcesById = new Map(
    records
      .filter((record) => record.tag === "SOUR" && record.id)
      .map((record) => [record.id, record]),
  );
  let warnings = parseWarnings;
  let sourceCount = 0;

  for (const record of records) {
    if (record.tag === "NOTE" && record.id) {
      notesById.set(record.id, displayValue(record.value));
    }
  }

  for (const record of records) {
    if (record.tag === "SOUR") sourceCount += 1;
    if (record.tag === "INDI") {
      if (!record.id || peopleById.has(record.id)) warnings += 1;
      if (!record.id) continue;
      const citations = sourceCitations(children(record, "SOUR"), sourcesById);
      peopleById.set(record.id, {
        id: record.id,
        ...recordName(record),
        sex: child(record, "SEX")?.value.trim() ?? "",
        facts: extractFacts(record, PERSON_METADATA, sourcesById),
        ...(citations.length ? { sources: citations } : {}),
        notes: children(record, "NOTE")
          .map((note) => {
            const value = displayValue(note.value);
            const id = reference(value);
            return (id && notesById.get(id)) || value;
          })
          .filter(Boolean),
        familyAsChild: children(record, "FAMC")
          .map((node) => reference(node.value.trim()))
          .filter((id): id is string => Boolean(id)),
        familyAsSpouse: children(record, "FAMS")
          .map((node) => reference(node.value.trim()))
          .filter((id): id is string => Boolean(id)),
      });
    } else if (record.tag === "FAM") {
      if (!record.id || familiesById.has(record.id)) warnings += 1;
      if (!record.id) continue;
      const citations = sourceCitations(children(record, "SOUR"), sourcesById);
      familiesById.set(record.id, {
        id: record.id,
        partners: [...children(record, "HUSB"), ...children(record, "WIFE")]
          .map((node) => reference(node.value.trim()))
          .filter((id): id is string => Boolean(id)),
        children: children(record, "CHIL")
          .map((node) => reference(node.value.trim()))
          .filter((id): id is string => Boolean(id)),
        facts: extractFacts(record, FAMILY_METADATA, sourcesById),
        ...(citations.length ? { sources: citations } : {}),
      });
    }
  }

  return {
    people: [...peopleById.values()],
    families: [...familiesById.values()],
    sourceCount,
    warnings,
  };
}

export function displayFactTag(tag: string, type?: string): string {
  if (tag === "EVEN" && type?.trim()) return displayValue(type);

  const labels: Record<string, string> = {
    ADDR: "Address",
    ADOP: "Adoption",
    ALIA: "Alias",
    BIRT: "Birth",
    DEAT: "Death",
    BAPM: "Baptism",
    CHR: "Christening",
    BURI: "Burial",
    CREM: "Cremation",
    MARR: "Marriage",
    _MDCL: "Medical History",
    _MILT: "Military Service",
    DIV: "Divorce",
    OCCU: "Occupation",
    RESI: "Residence",
    EVEN: "Event",
    EDUC: "Education",
    EMIG: "Emigration",
    ENGA: "Engagement",
    IMMI: "Immigration",
    NATU: "Naturalisation",
    ORDN: "Ordination",
    PROB: "Probate",
    RELI: "Religion",
    RETI: "Retired",
    TITL: "Title",
    WILL: "Will",
  };
  return labels[tag] ?? tag.replaceAll("_", " ");
}

export function matchesPersonSearch(
  person: Pick<Person, "name" | "id" | "facts">,
  query: string,
): boolean {
  const search = query.trim().toLocaleLowerCase();
  if (!search) return !/^[?\d]/.test(person.name.trimStart());

  const terms = search.split(/\s+/);
  const matchesTerms = (value: string): boolean => {
    const normalized = value.toLocaleLowerCase();
    let position = 0;
    for (const term of terms) {
      position = normalized.indexOf(term, position);
      if (position < 0) return false;
      position += term.length;
    }
    return true;
  };

  return (
    matchesTerms(person.name) ||
    person.facts.some(
      (fact) => fact.tag === "ALIA" && matchesTerms(fact.value),
    ) ||
    person.id.toLocaleLowerCase().includes(search)
  );
}

export function comparePeopleBySurnameThenFirstName(
  first: Pick<Person, "name" | "firstName" | "surname">,
  second: Pick<Person, "name" | "firstName" | "surname">,
): number {
  const compare = (left: string, right: string) =>
    left.localeCompare(right, undefined, { sensitivity: "base" });
  return (
    compare(first.surname || first.name, second.surname || second.name) ||
    compare(first.firstName, second.firstName) ||
    compare(first.name, second.name)
  );
}
