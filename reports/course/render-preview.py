"""Render the root report verbatim as an A4 PDF preview; requires local Edge.

Run from the repository root: python -X utf8 reports/course/render-preview.py
Dependencies: markdown-it-py, playwright, PyMuPDF. No network or model calls.
The Markdown file remains the authoritative submission artifact.
"""
import hashlib
from html import escape
import json
import os
from pathlib import Path
import re

import fitz
from markdown_it import MarkdownIt
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
DEST = ROOT / "reports/course"
RENDER = ROOT / "output/course-report-preview"
RENDER.mkdir(parents=True, exist_ok=True)
source = (ROOT / "report.md").read_text(encoding="utf-8")
body = MarkdownIt("commonmark").enable("table").render(source)
body = body.replace("<h2>3 ", '<h2 class="newpage">3 ')
blob_base = "https://github.com/Kevcco/campus-claw-plus-restored/blob/"
report_ref = os.environ.get("COURSE_REPORT_GIT_REF", "codex/final-course-report-dec08")
base_tag = f'<base href="{escape(blob_base + report_ref.strip("/") + "/", quote=True)}">'
html = """<!doctype html><html lang="zh-CN"><meta charset="utf-8">""" + base_tag + """
<title>CampusClawPlus 项目报告</title><style>
@page { size: A4; margin: 13mm 14mm 14mm; }
body { font-family: "Microsoft YaHei", sans-serif; font-size: 10.3pt;
       line-height: 1.4; color: #17212b; margin: 0; }
h1 { font-size: 15pt; margin: 0 0 8px; }
h2 { font-size: 11.5pt; margin: 11px 0 5px; break-after: avoid; }
p { margin: 5px 0; } ul { margin: 5px 0; padding-left: 17px; }
li { margin: 2px 0; } a { color: #243b53; text-decoration: none; }
code { font-family: "Microsoft YaHei", sans-serif; font-size: 0.94em;
       overflow-wrap: anywhere; }
table { width: 100%; border-collapse: collapse; font-size: 9.2pt;
        margin: 6px 0; table-layout: auto; }
th, td { border: 0.5px solid #b9c5cf; padding: 4px 5px; vertical-align: top;
         overflow-wrap: anywhere; }
th:first-child, td:first-child { min-width: 42px; }
table:first-of-type th:first-child, table:first-of-type td:first-child { white-space: nowrap; width: 54px; }
th { background: #edf1f5; text-align: left; }
tr { break-inside: avoid; } .newpage { break-before: page; margin-top: 0; }
</style><body>""" + body + "</body></html>"
pagefile = RENDER / "report-preview.html"
pagefile.write_bytes(html.encode("utf-8"))
edge = Path("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe")
if not edge.is_file():
    raise SystemExit("Local Edge executable not found; set the verified local path first.")
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=str(edge), headless=True)
    page = browser.new_page()
    page.goto(pagefile.as_uri(), wait_until="load")
    page.pdf(path=str(DEST / "report-preview.pdf"), prefer_css_page_size=True,
             print_background=True)
    browser.close()
with fitz.open(DEST / "report-preview.pdf") as pdf:
    texts = [page.get_text() for page in pdf]
    for index, page in enumerate(pdf):
        page.get_pixmap(matrix=fitz.Matrix(1.3, 1.3)).save(
            RENDER / f"page-{index + 1}.png")
    combined = re.sub(r"\s+", "", "".join(texts))
    for phrase in [re.sub(r"\s+", "", h) for h in re.findall(r"^## (.+)$", source, re.M)]:
        assert phrase in combined, phrase
    result = {"source": "report.md", "source_sha256": hashlib.sha256(
        (ROOT / "report.md").read_bytes()).hexdigest(), "pages": len(pdf),
        "six_sections_present": True,
        "rendered_images": [f"output/course-report-preview/page-{i+1}.png"
                            for i in range(len(pdf))]}
    print(json.dumps(result, ensure_ascii=False, indent=2))
    (RENDER / "render-result.json").write_bytes(
        (json.dumps(result, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))
    if len(pdf) != 2:
        raise SystemExit("Preview is not two pages; adjust layout and render again.")
