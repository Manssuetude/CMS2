import assert from "node:assert/strict";
import test from "node:test";
import { splitIntoParts } from "../src/utils/articleParts.ts";
import { convertDocxToHtml, removeLinkedTableOfContents } from "../src/utils/docxImport.ts";
import { buildDocx, type DocxParagraph } from "./helpers/buildDocx.ts";

// Import Word : le sommaire (Word ou Google Docs) et la page de garde
// (titre, sous-titre) ne doivent rien laisser dans l'article, ni ouvrir de
// partie « Introduction ».

async function convert(paragraphs: DocxParagraph[]) {
  return convertDocxToHtml(buildDocx(paragraphs), async () => "https://cdn.test/image.png");
}

const body: DocxParagraph[] = [
  { style: "heading 1", runs: ["Contexte"], bookmark: "_Toc101" },
  { runs: ["Premier paragraphe de la partie."] },
  { style: "heading 1", runs: ["Analyse"], bookmark: "_Toc102" },
  { runs: ["Second paragraphe de la partie."] },
];

test("import Word — sommaire automatique ignoré, pas de partie « Introduction »", async () => {
  const { html, warnings } = await convert([
    { style: "TOC Heading", runs: ["Table des matières"] },
    { style: "toc 1", runs: [{ link: "_Toc101", text: "Contexte" }, "\t2"] },
    { style: "toc 2", runs: [{ link: "_Toc102", text: "Analyse" }, "\t3"] },
    ...body,
  ]);
  assert.doesNotMatch(html, /Table des matières/);
  assert.doesNotMatch(html, /href="#_Toc/);
  assert.doesNotMatch(html, /_Toc10/, "signets du sommaire retirés des titres");
  assert.deepEqual(
    splitIntoParts(html).map((p) => p.title),
    ["Contexte", "Analyse"],
  );
  assert.ok(!warnings.some((w) => /toc|TOC/.test(w)), "styles du sommaire reconnus");
});

test("import Word — variantes de noms du sommaire (TOC n, Table des matières n, En-tête)", async () => {
  const { html } = await convert([
    { style: "En-tête de table des matières", runs: ["Sommaire"] },
    { style: "TOC 1", runs: [{ link: "_Toc101", text: "Contexte" }] },
    { style: "Table des matières 2", runs: [{ link: "_Toc102", text: "Analyse" }] },
    { style: "toc 9", runs: [{ link: "_Toc102", text: "Niveau 9" }] },
    ...body,
  ]);
  assert.doesNotMatch(html, /Sommaire|Niveau 9/);
  assert.deepEqual(
    splitIntoParts(html).map((p) => p.title),
    ["Contexte", "Analyse"],
  );
});

test("import Google Docs — sommaire en liens internes ignoré, pas de partie « Introduction »", async () => {
  const { html } = await convert([
    { runs: ["Sommaire"] },
    { runs: [{ link: "heading=h.gjdgxs", text: "Contexte" }] },
    { runs: [{ link: "heading=h.30j0zll", text: "Analyse" }, "\t4"] },
    { style: "heading 1", runs: ["Contexte"], bookmark: "heading=h.gjdgxs" },
    { runs: ["Premier paragraphe de la partie."] },
    { style: "heading 1", runs: ["Analyse"], bookmark: "heading=h.30j0zll" },
    { runs: ["Second paragraphe de la partie."] },
  ]);
  assert.doesNotMatch(html, /Sommaire/);
  assert.doesNotMatch(html, /heading=h\./);
  assert.deepEqual(
    splitIntoParts(html).map((p) => p.title),
    ["Contexte", "Analyse"],
  );
});

test("import — page de garde : ni le titre ni le sous-titre dans l'article", async () => {
  for (const [title, subtitle] of [
    ["Title", "Subtitle"],
    ["Titre", "Sous-titre"],
  ]) {
    const { html } = await convert([
      { style: title, runs: ["Perspective N°3"] },
      { style: subtitle, runs: ["La ZLECAf en question"] },
      ...body,
    ]);
    assert.doesNotMatch(html, /Perspective N°3|ZLECAf en question/, `${title} / ${subtitle}`);
    assert.deepEqual(
      splitIntoParts(html).map((p) => p.title),
      ["Contexte", "Analyse"],
    );
  }
});

test("import — un lien interne dans le corps du texte reste en place", async () => {
  // Renvoi Word classique : signet `_Ref…` posé sur un paragraphe, lien vers ce signet.
  const { html } = await convert([
    { style: "toc 1", runs: [{ link: "_Toc101", text: "Contexte" }] },
    { style: "heading 1", runs: ["Contexte"], bookmark: "_Toc101" },
    { runs: ["Premier paragraphe de la partie."], bookmark: "_Ref4521" },
    { style: "heading 1", runs: ["Analyse"], bookmark: "_Toc102" },
    { runs: ["Comme vu ", { link: "_Ref4521", text: "plus haut" }, ", la question reste ouverte."] },
    // Paragraphe réduit à un lien interne, après le premier titre : conservé.
    { runs: [{ link: "_Ref4521", text: "Revenir au contexte" }] },
  ]);
  assert.match(html, /Comme vu <a href="#_Ref4521">plus haut<\/a>, la question reste ouverte\./);
  assert.match(html, /<p><a href="#_Ref4521">Revenir au contexte<\/a><\/p>/);
  // Le signet visé reste dans la page : le lien mène toujours quelque part.
  assert.match(html, /<a id="_Ref4521"><\/a>Premier paragraphe/);
  assert.doesNotMatch(html, /_Toc10/, "sommaire retiré");
});

test("removeLinkedTableOfContents — liens internes au milieu d'une phrase avant le premier titre : conservés", () => {
  const html = '<p>Voir <a href="#h.1">la partie 2</a> pour le détail.</p><h2>Contexte</h2><p>Texte.</p>';
  assert.equal(removeLinkedTableOfContents(html), html);
});

test("removeLinkedTableOfContents — appel de note seul : jamais pris pour un sommaire", () => {
  const html = '<p><sup><a href="#footnote-1" id="footnote-ref-1">[1]</a></sup></p><h2>Contexte</h2>';
  assert.equal(removeLinkedTableOfContents(html), html);
});

test("removeLinkedTableOfContents — titre « Sommaire » en Titre 1 retiré avec ses lignes", () => {
  const html =
    '<h2>Sommaire</h2><p><a href="#heading=h.1">Contexte</a></p><h2 id="heading=h.1">Contexte</h2><p>Texte.</p>';
  assert.equal(removeLinkedTableOfContents(html), '<h2 id="heading=h.1">Contexte</h2><p>Texte.</p>');
});
