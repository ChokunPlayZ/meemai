import { canonicalIsbn as canonical } from "../domain/isbn.ts";
import type { Book, Release } from "../types.ts";
import { bookEditionKey } from "../domain/book-type.ts";

export type MatchBook = Pick<
  Book,
  "series" | "publisher" | "type" | "volume" | "isbn"
> & { edition?: string };
type MatchRelease = Pick<
  Release,
  "series" | "publisherId" | "type" | "volume" | "title"
> &
  Partial<Release>;
type CatalogAlias = { publisherId: string; series: string; title: string };

export function releaseSeriesKey(title: string) {
  return String(title || "")
    .replace(/\s*\((?:light\s*novel|novel|manga|comic)\)\s*$/i, "")
    .replace(/^\[PRE-ORDER\]\s*/i, "")
    .replace(/^(?:\(LN\)|\(มังงะ\)|\(นิยาย\)|นิยาย|การ์ตูน)\s*/i, "")
    .replace(
      /^(?:(?:special|complete|ultimate|limited)(?:\s+combo)?\s+(?:set|edition)|box\s+set)\s+(?:[AB]\s+)?(?:\(Exclusive Pre-order Period\)\s*)?/i,
      "",
    )
    .replace(/\s*\((?:ฉบับพิเศษ|ปกพิเศษ)\)\s*$/i, "")
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/@comic/gi, "")
    .replace(/[^\p{L}\p{N}\p{M}]/gu, "");
}

export function matchingBookType(type: string) {
  return String(type || "")
    .replace(/\s*\(colou?r\)/gi, "")
    .trim();
}

export function releaseSingleVolume(item: MatchRelease) {
  if (
    item.volume === "" ||
    item.volume == null ||
    !Number.isFinite(Number(item.volume))
  )
    return false;
  if (
    item.bundle ||
    /box\s*set|ครบชุด|ยกชุด|(?:เล่ม(?:ที่)?|vol(?:ume)?\.?)\s*\d+(?:\.\d+)?\s*(?:[-–—~]|ถึง)\s*\d/i.test(
      item.title,
    )
  )
    return false;
  // A special listing needs a stated volume; a set's guessed first volume is not coverage.
  return (
    !item.special ||
    /(?:เล่ม(?:ที่)?|vol(?:ume)?\.?)\s*\d+(?:\.\d+)?/i.test(item.title)
  );
}

export function publisherKey(name: string) {
  const key = String(name || "")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]/gu, "");
  if (/phoenix|ฟีนิกซ์/.test(key)) return "phoenix";
  if (/firstpage|เฟิร์สเพจ/.test(key)) return "firstpage";
  if (/^(?:lilyhouse|lillyhouse|ลิลลี่เฮ้าส์|ลิลลีเฮาส์)$/.test(key))
    return "lilyhouse";
  if (
    /dexpress|^(?:dex|เดกซ์เพรส|เดกซ์เพรสส์|เด็กซ์เพรส|เด็กซ์เพรสส์)$/.test(key)
  )
    return "dexpress";
  if (/luckpim|รักพิมพ์/.test(key)) return "luckpim";
  if (/yaakz|siaminter|สยามอินเตอร์|^sic$/.test(key)) return "yaakz";
  if (/^(?:yenpress|yenon|izepress|jy)$/.test(key)) return "yenpress";
  if (/^(?:kodansha|kodanshajp|kodanshajapan|講談社)$/.test(key))
    return "kodansha";
  if (
    /animag|อนิแม็ก|อนิแมก|^(?:aplus|gplus|agbook|agbooks|agcomic|agcomics|beloved|เอพลัส|จีพลัส|บีเลิฟด์พลัส)$/.test(
      key,
    )
  )
    return "animag";
  return key;
}

// Imports and incomplete lookups can leave some volumes without a publisher.
// Use the edition's only recorded publisher, but never choose between several.
// Names without letters are store vendor IDs saved by earlier lookups.
export function publisherResolver(books: MatchBook[]) {
  const recorded = (book: MatchBook) => /\p{L}/u.test(book.publisher || "");
  const editionKey = (book: MatchBook) =>
    JSON.stringify([book.series.trim(), bookEditionKey(book)]);
  const editions = new Map<string, Map<string, string>>();
  for (const book of books) {
    if (!recorded(book)) continue;
    const publisher = publisherKey(book.publisher);
    const key = editionKey(book);
    if (!editions.has(key)) editions.set(key, new Map());
    const names = editions.get(key);
    if (!names.has(publisher)) names.set(publisher, book.publisher);
  }
  return (book: MatchBook) => {
    if (recorded(book)) return book.publisher;
    const names = editions.get(editionKey(book));
    return names?.size === 1 ? [...names.values()][0] : book.publisher;
  };
}

export function seriesGaps<T extends MatchBook>(books: T[]) {
  const publisherOf = publisherResolver(books);
  const editions = new Map<
    string,
    { type: string; publisher: string; books: T[] }
  >();
  books.forEach((b) => {
    const type = matchingBookType(b.type),
      publisher = publisherOf(b),
      key = JSON.stringify([bookEditionKey(b), publisherKey(publisher)]);
    if (!editions.has(key)) editions.set(key, { type, publisher, books: [] });
    editions.get(key).books.push(b);
  });
  return [...editions.values()].map((edition) => {
    const volumes = [
      ...new Set<number>(
        edition.books
          .filter((b) => b.volume !== "" && b.volume !== null)
          .map((b) => Number(b.volume))
          .filter(
            (v) => Number.isFinite(v) && v >= 1 && v <= Number.MAX_SAFE_INTEGER,
          ),
      ),
    ].sort((a, b) => a - b);
    const highest = volumes.length
        ? Math.floor(volumes[volumes.length - 1])
        : 0,
      ranges: [number, number][] = [];
    let next = 1;
    volumes.filter(Number.isInteger).forEach((v) => {
      if (v > next) ranges.push([next, v - 1]);
      next = v + 1;
    });
    if (next <= highest) ranges.push([next, highest]);
    return {
      ...edition,
      highest,
      ranges,
      missing: ranges.reduce((sum, [from, to]) => sum + to - from + 1, 0),
    };
  });
}

export function collectionGaps<T extends MatchBook>(books: T[]) {
  const series = new Map<string, T[]>();
  for (const book of books) {
    const title = book.series.trim() || "Untitled series";
    if (!series.has(title)) series.set(title, []);
    series.get(title).push(book);
  }
  return [...series]
    .map(([series, owned]) => {
      const editions = seriesGaps(owned).filter((edition) => edition.missing);
      return {
        series,
        editions,
        missing: editions.reduce((sum, edition) => sum + edition.missing, 0),
      };
    })
    .filter((group) => group.missing)
    .sort((a, b) => a.series.localeCompare(b.series));
}

export function missingSummary(groups: { missing: number }[]) {
  const count = groups.reduce((sum, group) => sum + group.missing, 0);
  const format = new Intl.NumberFormat("en");
  return (
    format.format(count) +
    (count === 1 ? " missing volume across " : " missing volumes across ") +
    format.format(groups.length) +
    " series"
  );
}

function catalogKey(publisherId: string, series: string) {
  return publisherId + ":" + releaseSeriesKey(series);
}

function indexBooks<T extends MatchBook>(books: T[]) {
  const publisherOf = publisherResolver(books);
  const byIsbn = new Map<string, T[]>();
  const bySeries = new Map<string, T[]>();
  function add(index: Map<string, T[]>, key: string, book: T) {
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(book);
  }
  for (const book of books) {
    const isbn = canonical(book.isbn);
    if (isbn) add(byIsbn, isbn, book);
    add(
      bySeries,
      catalogKey(publisherKey(publisherOf(book)), book.series),
      book,
    );
  }
  return { byIsbn, bySeries };
}

// Reuse the index for a batch of listings from the same shelf snapshot.
export function createReleaseMatcher<T extends MatchBook>(books: T[]) {
  const { byIsbn, bySeries } = indexBooks(books);
  return (item: MatchRelease) => {
    const owned = byIsbn.get(canonical(item.isbn))?.slice() ?? [];
    const key = catalogKey(item.publisherId, item.catalogSeries || item.series);
    const edition = item.type && bookEditionKey(item);
    const series = (bySeries.get(key) ?? []).filter(
      (book) => !edition || bookEditionKey(book) === edition,
    );
    const possible =
      releaseSingleVolume(item) &&
      (!item.catalogVariant ||
        releaseSeriesKey(item.series) === releaseSeriesKey(item.catalogSeries))
        ? series.filter(
            (b) =>
              b.volume !== "" &&
              b.volume !== null &&
              Number(b.volume) === Number(item.volume),
          )
        : [];
    return { owned, series, possible };
  };
}

export function matchRelease<T extends MatchBook>(
  item: MatchRelease,
  books: T[],
) {
  return createReleaseMatcher(books)(item);
}

export function discoverTitles<T extends Release>(
  items: T[],
  owned: MatchBook[],
  aliases: CatalogAlias[] = [],
) {
  if (!items.length) return [];
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key =
      catalogKey(item.publisherId, item.series) +
      (["yenpress", "firstpage", "dexpress", "lilyhouse", "kodansha"].includes(
        item.publisherId,
      )
        ? ":" + bookEditionKey(item)
        : "");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  const rank = (item) =>
    item.bundle
      ? 5
      : Number(item.volume) === 1
        ? item.special
          ? 1
          : 0
        : item.special
          ? 4
          : 2;
  const { byIsbn, bySeries } = indexBooks(owned);
  const alternateTitles = new Map<string, string[]>();
  for (const alias of aliases) {
    const key = catalogKey(alias.publisherId, alias.title);
    if (!alternateTitles.has(key)) alternateTitles.set(key, []);
    alternateTitles.get(key).push(catalogKey(alias.publisherId, alias.series));
  }
  function alreadyOwned(item: T) {
    if (byIsbn.has(canonical(item.isbn))) return true;
    const key = catalogKey(item.publisherId, item.series);
    const edition =
      item.type &&
      ["firstpage", "dexpress", "lilyhouse", "kodansha"].includes(
        item.publisherId,
      )
        ? bookEditionKey(item)
        : "";
    const matches = (title: string) =>
      bySeries
        .get(title)
        ?.some((book) => !edition || bookEditionKey(book) === edition);
    return matches(key) || alternateTitles.get(key)?.some(matches);
  }
  return [...groups.values()]
    .filter((list) => !list.some(alreadyOwned))
    .map((list) => {
      list.sort(
        (a, b) =>
          rank(a) - rank(b) ||
          (a.volume === "" ? Infinity : Number(a.volume)) -
            (b.volume === "" ? Infinity : Number(b.volume)) ||
          Number(/\[แถม|\[ฟรี/.test(a.title)) -
            Number(/\[แถม|\[ฟรี/.test(b.title)) ||
          a.title.localeCompare(b.title),
      );
      const first = list[0];
      return {
        ...first,
        coverId:
          first.coverId ||
          list.find((item) => item.volume === first.volume && item.coverId)
            ?.coverId ||
          "",
      };
    })
    .sort((a, b) => a.series.localeCompare(b.series));
}
