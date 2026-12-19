#!/usr/bin/env python3
"""PDF helpers for build.mjs.

  pdftool.py outline <pdf>                                   print {"pages": n, "outline": [{title, page, depth}]}
  pdftool.py finalize <content.pdf> <overlay.pdf> <spec.json> <out.pdf>
      stamps running heads/folios from the overlay, replaces the outline with the book's bookmarks,
      sets page labels (cover / roman front matter / arabic main matter) and document metadata.
"""
import json
import sys

from pypdf import PdfReader, PdfWriter
from pypdf.generic import NameObject


def outline(pdf):
    reader = PdfReader(pdf)
    out = []

    def walk(items, depth):
        for item in items:
            if isinstance(item, list):
                walk(item, depth + 1)
            else:
                out.append({"title": item.title, "page": reader.get_destination_page_number(item), "depth": depth})

    walk(reader.outline, 0)
    print(json.dumps({"pages": len(reader.pages), "outline": out}))


def finalize(content, overlay, spec_path, out_path):
    with open(spec_path, encoding="utf-8") as fh:
        spec = json.load(fh)
    writer = PdfWriter(clone_from=content)
    stamps = PdfReader(overlay)
    for index in spec["stamp"]:
        writer.pages[index].merge_page(stamps.pages[index])
        writer.pages[index].compress_content_streams()

    root = writer._root_object
    if "/Outlines" in root:
        del root[NameObject("/Outlines")]
    items = {}
    for mark in spec["bookmarks"]:
        if mark.get("page") is None:
            continue
        parent = items.get(mark.get("parent"))
        items[mark["key"]] = writer.add_outline_item(mark["title"], mark["page"], parent=parent)

    for label in spec["labels"]:
        writer.set_page_label(label["from"], label["to"], style=label.get("style"),
                              prefix=label.get("prefix"), start=label.get("start", 1))
    writer.add_metadata(spec["metadata"])
    writer.page_mode = "/UseOutlines"
    writer.compress_identical_objects(remove_duplicates=True, remove_unreferenced=True)
    with open(out_path, "wb") as fh:
        writer.write(fh)


if __name__ == "__main__":
    command = sys.argv[1]
    if command == "outline":
        outline(sys.argv[2])
    elif command == "finalize":
        finalize(*sys.argv[2:6])
    else:
        sys.exit(f"unknown command {command}")
