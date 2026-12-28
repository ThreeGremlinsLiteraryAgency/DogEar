# Legacy book IDs and the Cloudflare catalog

Cloudflare D1 `works.pg_number` is the permanent work identifier. Supabase's `public.book_pg_links` (one row per legacy `books.id`) maps existing application relationships to that identifier and the exact D1 work key. Keep the legacy rows until all application reads/writes are moved to canonical book links and a release is verified; deleting them today cascades through user activity.

Verified in production on 2026-12-25:

| Legacy book | PG number | D1 work key | Match |
|---|---:|---|---|
| The Hobbit | 218 | OL27482W | work_title_author |
| A Game of Thrones | 499 | OL257943W | work_title_author |
| A Court of Thorns and Roses | 3593 | OL17352669W | existing_source_work_key |
| The Handmaid's Tale [Graphic Novel] | 14271 | OL21354339W | existing_source_work_key |
| You Died! Congratulations! | 92558 | PG-f898c7c1-2118-4bbb-ba39-ca51b89c1ede | native_submission |
| With Our Love | 92559 | PG-dfd178bf-1150-457a-8f0e-259d15da24a2 | native_submission |

All six mapped; 16 existing book-related references across 12 checked tables resolve to a mapped book. Both test reviews are preserved. The two native submissions have their own D1 work and author records; their PG identifiers are not Open Library identifiers or ISBNs. Existing ISBN/edition information stays in Supabase until exact editions can be verified. Native submissions are not inserted in the public FTS index until the native detail route and moderation-aware search behavior are tested. The description importer must restrict its source selection to Open Library work keys before restarting it.

## Backfill SQL for these six existing records

This data backfill is specific to the production catalog. Verify all identifiers against D1 before rerunning. This intentionally does not copy any user or review data to D1.

```sql
insert into public.book_pg_links(legacy_book_id,pg_number,d1_work_key,match_basis) select b.id,m.pg_number,m.work_key,m.basis from public.books b join (values ('9780007105090','The Hobbit',218,'OL27482W','work_title_author'),
('9780007445714','A Game of Thrones Enhanced Edition (A Song of Ice and Fire, Book 1)',499,'OL257943W','work_title_author'),
('9781526641168','A Court of Thorns and Roses',3593,'OL17352669W','existing_source_work_key'),
('9780771006845','The Handmaid''s Tale [Graphic Novel]',14271,'OL21354339W','existing_source_work_key'),
('PG-f898c7c1-2118-4bbb-ba39-ca51b89c1ede','You Died! Congratulations!',92558,'PG-f898c7c1-2118-4bbb-ba39-ca51b89c1ede','native_submission'),
('PG-dfd178bf-1150-457a-8f0e-259d15da24a2','With Our Love',92559,'PG-dfd178bf-1150-457a-8f0e-259d15da24a2','native_submission')) as m(isbn13,title,pg_number,work_key,basis) on b.isbn_13=m.isbn13 and b.title=m.title on conflict (legacy_book_id) do nothing returning legacy_book_id,pg_number,d1_work_key;
```

## Next release

- Resolve legacy book IDs through `book_pg_links` and use `pg_number` for authoritative metadata reads.
- Preserve edition-level metadata and verification status, especially for native submissions.
- Add a trusted pending-to-linked submission flow so newly submitted books receive a PG number, with no duplicate title/author matches.
- Switch every activity read/write path to the canonical identity, test in development, and only then remove obsolete metadata/compatibility paths.
