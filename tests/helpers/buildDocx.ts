import { crc32 } from "node:zlib";

// Petit générateur de .docx pour les tests d'import : un fichier Word minimal
// (archive ZIP non compressée) avec des paragraphes stylés, des liens internes
// et des signets. Les styles sont déclarés avec leur nom affiché (« toc 1 »,
// « Subtitle »…), celui que lit mammoth.

export type DocxRun = string | { link: string; text: string };
export type DocxParagraph = { style?: string; runs: DocxRun[]; bookmark?: string };

const escapeXml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const styleId = (name: string) => name.replace(/[^A-Za-z0-9]/g, "") || "Style";

function paragraphXml({ style, runs, bookmark }: DocxParagraph, index: number): string {
  const props = style ? `<w:pPr><w:pStyle w:val="${styleId(style)}"/></w:pPr>` : "";
  const mark = bookmark
    ? `<w:bookmarkStart w:id="${index}" w:name="${escapeXml(bookmark)}"/><w:bookmarkEnd w:id="${index}"/>`
    : "";
  const body = runs
    .map((run) =>
      typeof run === "string"
        ? `<w:r><w:t xml:space="preserve">${escapeXml(run)}</w:t></w:r>`
        : `<w:hyperlink w:anchor="${escapeXml(run.link)}"><w:r><w:t xml:space="preserve">${escapeXml(run.text)}</w:t></w:r></w:hyperlink>`,
    )
    .join("");
  return `<w:p>${props}${mark}${body}</w:p>`;
}

function zip(files: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const nameBytes = Buffer.from(name, "utf8");
    const data = Buffer.from(content, "utf8");
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // noms en UTF-8
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, data);
    centrals.push(central, nameBytes);
    offset += local.length + nameBytes.length + data.length;
  }
  const centralSize = centrals.reduce((sum, b) => sum + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

export function buildDocx(paragraphs: DocxParagraph[]): Buffer {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const styles = [...new Set(paragraphs.map((p) => p.style).filter((s): s is string => !!s))]
    .map(
      (name) =>
        `<w:style w:type="paragraph" w:styleId="${styleId(name)}"><w:name w:val="${escapeXml(name)}"/></w:style>`,
    )
    .join("");
  return zip({
    "[Content_Types].xml":
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
    "_rels/.rels":
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    "word/_rels/document.xml.rels":
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    "word/styles.xml": `<?xml version="1.0" encoding="UTF-8"?><w:styles ${W}>${styles}</w:styles>`,
    "word/document.xml": `<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>${paragraphs.map(paragraphXml).join("")}</w:body></w:document>`,
  });
}
