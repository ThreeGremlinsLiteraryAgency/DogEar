/* Stable, validated book identities for DogEar links and filters. */
(() => {
  const bookId = value => /^[1-9]\d{0,15}$/.test(String(value ?? "")) && Number.isSafeInteger(Number(value)) ? String(value) : "";
  const workKey = value => /^OL\d+W$/.test(String(value ?? "").replace(/^\/works\//, "")) ? String(value).replace(/^\/works\//, "") : "";
  const catalogId = value => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value ?? "")) ? String(value) : "";
  function parse(search) {
    const p = new URLSearchParams(search);
    return { bookId: bookId(p.get("book_id")), workKey: workKey(p.get("work_key")), all: p.get("all") === "1",
      requested: p.has("book_id") || p.has("work_key"), title: String(p.get("title") || "").slice(0, 500) };
  }
  function dogearsHref(identity) {
    const p = new URLSearchParams();
    if (bookId(identity.bookId)) p.set("book_id", bookId(identity.bookId));
    if (workKey(identity.workKey)) p.set("work_key", workKey(identity.workKey));
    if (p.size && identity.title) p.set("title", String(identity.title).slice(0, 500));
    return "dogears.html" + (p.size ? "?" + p : "");
  }
  function bookHref(identity, add = false) {
    const p = new URLSearchParams();
    if (bookId(identity.bookId)) p.set("id", bookId(identity.bookId));
    else if (workKey(identity.workKey)) p.set("work_key", workKey(identity.workKey));
    else return "";
    return "book-detail.html?" + p + (add ? "#add-dogear" : "");
  }
  function applyScope(query, identity) {
    const book = bookId(identity.bookId), work = catalogId(identity.catalogId);
    if (book && work) return query.or("book_id.eq." + book + ",work_id.eq." + work);
    if (book) return query.eq("book_id", Number(book));
    if (work) return query.eq("work_id", work);
    // A scoped but unresolved book must never show somebody's unrelated notes.
    return query.eq("id", -1);
  }
  window.PGDogEarContext = {bookId,workKey,catalogId,parse,dogearsHref,bookHref,applyScope};
})();
