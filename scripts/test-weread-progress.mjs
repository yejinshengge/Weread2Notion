import assert from "node:assert/strict";
import { build } from "esbuild";

const bundled = await build({
  entryPoints: ["src/services/weread.ts"],
  bundle: true,
  write: false,
  format: "esm",
  platform: "node"
});
const { fetchWeReadBooks } = await import(
  `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString("base64")}`
);

const response = (body) => new Response(JSON.stringify(body));

globalThis.fetch = async (_url, init) => {
  const request = JSON.parse(init.body);
  if (request.api_name === "/shelf/sync") {
    return response({
      books: [
        { bookId: "finished", title: "已读完", progress: 67, finishReading: 1 },
        { bookId: "reading", title: "阅读中", progress: 0.67, finishReading: 0 },
        { bookId: "one", title: "刚开始", progress: 1, finishReading: 0 }
      ]
    });
  }
  if (request.api_name === "/book/getprogress") {
    const progress = { finished: 67, reading: 0.67, one: 1 }[request.bookId];
    return response({ book: { progress, isStartReading: 1 } });
  }
  throw new Error(`Unexpected API: ${request.api_name}`);
};

const books = await fetchWeReadBooks("wrk-test");
assert.deepEqual(
  books.map(({ bookId, progress, status }) => ({ bookId, progress, status })),
  [
    { bookId: "finished", progress: 100, status: "已读完" },
    { bookId: "reading", progress: 67, status: "阅读中" },
    { bookId: "one", progress: 1, status: "阅读中" }
  ]
);

console.log("Integer 1 means 1%, fractional progress is supported, and finished books show 100%");

const progressById = {
  reading: { progress: 21 },
  finished: { progress: 100 },
  legacy: { progress: 15, startReadingTime: 1704067200 },
  unread: { progress: 0, isStartReading: 0 },
  missing: { progress: 0, isStartReading: 1 },
  failed: { progress: 42, updateTime: 1704153600 }
};
const detailRequests = [];
globalThis.fetch = async (_url, init) => {
  const { api_name, bookId } = JSON.parse(init.body);
  if (api_name === "/shelf/sync") {
    return response({ books: Object.keys(progressById).map((id) => ({ bookId: id, title: id })) });
  }
  if (api_name === "/book/getprogress") return response({ book: progressById[bookId] });
  if (api_name === "/book/readinfo") {
    detailRequests.push(bookId);
    if (bookId === "failed") return response({ errcode: -1, errmsg: "明细暂不可用" });
    if (bookId === "missing") return response({ showDetail: 0, readingBookDate: 0 });
    return response({
      readingBookDate: bookId === "reading" ? 1704067200 : undefined,
      readDetail: { beginReadingDate: 1704153600 }
    });
  }
  throw new Error(`Unexpected API: ${api_name}`);
};

const withDates = await fetchWeReadBooks("wrk-test", { includeStartReadAt: true });
const byId = Object.fromEntries(withDates.map((book) => [book.bookId, book]));
assert.deepEqual(detailRequests.sort(), ["failed", "finished", "missing", "reading"]);
assert.equal(byId.reading.startReadAt, "2024-01-01T00:00:00.000Z");
assert.equal(byId.finished.startReadAt, "2024-01-02T00:00:00.000Z");
assert.equal(byId.legacy.startReadAt, "2024-01-01T00:00:00.000Z");
assert.equal(byId.unread.startReadAt, undefined);
assert.equal(byId.missing.startReadAt, undefined);
assert.equal(byId.failed.startReadAt, undefined);
assert.equal(byId.failed.progress, 42);
assert.equal(byId.failed.lastReadAt, "2024-01-02T00:00:00.000Z");
console.log("Missing start dates use readinfo only for started books, preserving legacy dates and progress on failure");
