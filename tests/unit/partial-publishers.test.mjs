import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  createReleaseMatcher,
  publisherKey,
  seriesGaps,
} from "../../lib/client/matching.ts";
import { collectionMissing } from "../../lib/client/missing-catalogs.ts";
import { missingShelfVolumes } from "../../lib/client/series-shelf.ts";
import { publisherKey as domainPublisherKey } from "../../lib/domain.ts";
import { kinokuniyaBook } from "../../lib/domain/kinokuniya.ts";
import { releaseItem } from "../../lib/domain/releases.ts";
import { createCatalogService } from "../../lib/server/catalogs.ts";

const book = (volume, publisher = "PHOENIX Next", extra = {}) => ({
  series: "A story",
  type: "Manga",
  edition: "Manga (TH)",
  publisher,
  volume,
  isbn: "",
  ...extra,
});
const listing = (volume) => ({
  id: "volume-" + volume,
  publisherId: "phoenix",
  publisher: "PHOENIX Next",
  series: "A story",
  title: `A story เล่ม ${volume}`,
  type: "Manga",
  edition: "Manga (TH)",
  volume,
  url: `https://www.phoenixnext.com/story-${volume}.html`,
  isbn: "",
  price: 175,
  special: false,
  bundle: false,
  availability: "",
});

test("volumes without a publisher join their edition's only recorded publisher", () => {
  const books = [book(1, ""), book(2), book(3, ""), book(4)];
  const original = structuredClone(books);
  const gaps = seriesGaps(books);
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0].publisher, "PHOENIX Next");
  assert.equal(gaps[0].missing, 0);
  assert.deepEqual(createReleaseMatcher(books)(listing(3)).possible, [
    books[2],
  ]);
  const missing = collectionMissing(books, [
    {
      series: "A story",
      publisherId: "phoenix",
      type: "Manga",
      feed: { items: [1, 2, 3, 4, 5].map(listing), complete: true },
    },
  ]);
  assert.deepEqual(
    missing[0].editions.map((edition) => [
      edition.ranges,
      edition.catalogVolumes.map(({ item }) => item.volume),
    ]),
    [[[], [5]]],
  );
  assert.deepEqual(books, original);
  assert.equal(seriesGaps([book(1, "112028"), book(2)])[0].missing, 0);
});

test("a blank publisher is never guessed from several publishers or another edition", () => {
  assert.equal(
    seriesGaps([book(1, ""), book(2), book(2, "Luckpim")]).length,
    3,
  );
  const japanese = { edition: "Manga (JP)" };
  const gaps = seriesGaps([book(1, "", japanese), book(1)]);
  assert.deepEqual(
    gaps.map(({ publisher }) => publisher),
    ["", "PHOENIX Next"],
  );
});

test("series shelf gaps carry the recorded publisher when the first volume lacks one", () => {
  const missing = missingShelfVolumes([book(1, ""), book(3)], [], [listing(2)]);
  assert.deepEqual(
    missing.map(({ book }) => [book.volume, book.publisher]),
    [[2, "PHOENIX Next"]],
  );
  const inferred = missingShelfVolumes([book(1, ""), book(3)], [], []);
  assert.deepEqual(
    inferred.map(({ book }) => [book.volume, book.publisher]),
    [[2, "PHOENIX Next"]],
  );
});

test("bookstore DEXpress names resolve to the DEXpress catalog", () => {
  for (const key of [publisherKey, domainPublisherKey])
    assert.equal(key("เดกเพรส/DEXPRESS Publishing"), "dexpress");
});

test("Kinokuniya vendor IDs are not saved as publisher names", () => {
  const html = readFileSync(
    new URL("../fixtures/publishers/kinokuniya-comic.html", import.meta.url),
    "utf8",
  );
  const isbn = "9781975319434";
  assert.equal(kinokuniyaBook(html, isbn).publisher, "Yen Press");
  assert.equal(
    kinokuniyaBook(html.replaceAll("Yen Press", "112028"), isbn).publisher,
    "",
  );
});

test("an exact ISBN resolves gift listings that have no ISBN", async () => {
  const series = "หวานใจคุณไอศกรีม",
    isbn = "9786165998284";
  const items = [
    ["", "https://www.phoenixnext.com/mg0883-01.html", isbn],
    [" [แถมฟรี! Postcard]", "https://www.phoenixnext.com/mg0883-01p.html", ""],
  ].map(([suffix, url, code]) =>
    releaseItem("phoenix", `(มังงะ) ${series} เล่ม 3${suffix}`, url, 95, code),
  );
  const values = new Map();
  const catalogs = createCatalogService(
    {
      cache: {
        get: async (key) => values.get(key) ?? null,
        put: async (key, value) => void values.set(key, value),
      },
      savedSeriesCatalog: async () => null,
    },
    () => assert.fail("No remote requests"),
    [
      {
        id: "phoenix",
        hosts: ["www.phoenixnext.com"],
        titleLanguages: ["th"],
        create: () => ({ searchTitles: async () => ({ items }) }),
      },
    ],
  );
  const request = { series, volume: 3, type: "Manga", edition: "Manga (TH)" };
  const exact = await catalogs.lookupBook({ ...request, isbn });
  assert.equal(exact.needsSelection, false);
  assert.equal(exact.details.url, items[0].url);
  // Without an ISBN, or with one no listing states, it still needs a choice.
  for (const other of ["", "9786166247275"])
    assert.equal(
      (await catalogs.lookupBook({ ...request, isbn: other })).details?.url ===
        items[0].url,
      false,
    );
});
