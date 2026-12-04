# C semantic retrieval course inputs (not evaluated)

100 licensed course-excerpt DOCX documents contain exactly1000 meaningful unique source passages. Six disjoint development documents contain300 further content passages. Each DOCX carries its source attribution/license; no student data, images or source code execution. See LICENSE.md and the byte-bound manifest.json.

The owner fixed source selection before questions or embedding calls: all53 chapters from three books were retained in the source pool, with Python9/Stats8/Bayes6 held out for development. Python19 is a short summary retained as one document, Python13 has three parts, all others two. Each formal document takes10 passages of at least180 codepoints at evenly spaced quantiles, with global exact-content deduplication; no result-driven selection or padding.

The existing real DOCX extraction core has read all106 files offline and verified every expected body, Unicode paragraph location and source quote; formal files each yield exactly10 locations and no fabricated Word page number. This is source preparation, not actual HTTPS retrieval, semantic scores or model verification. The 100/20 questions, relevance reasons, real keyword baseline, model/budget/outbound contracts and index/runtime acceptance remain pending.

The author’s text license is CC-BY-NC-SA4.0; preserve attribution and noncommercial/share-alike terms. Original HTML download receipts are in source-pool.zip; raw HTML is retained locally in ignored output/semantic-source.
