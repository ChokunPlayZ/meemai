import test from "node:test";
import assert from "node:assert/strict";
import { bookMetadata } from "../../lib/domain/validation.ts";
import { safeBookSourceUrl } from "../../lib/domain/urls.ts";

test("a Kinokuniya product link stays valid once the book's publisher is known", () => {
  const url = "https://kinokuniya.co.th/products/9786165995412";
  for (const publisher of ["", "Phoenix", "Paradise Park"]) {
    assert.equal(safeBookSourceUrl(url, publisher), url);
    assert.equal(bookMetadata({ publisher, publisherUrl: url }).publisherUrl, url);
  }
  assert.equal(safeBookSourceUrl("https://evil.example/products/1", "Phoenix"), "");
  assert.equal(safeBookSourceUrl("http://kinokuniya.co.th/products/1", "Phoenix"), "");
});
