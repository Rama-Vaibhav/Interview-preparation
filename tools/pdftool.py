#!/usr/bin/env python3
"""PDF helpers for build.mjs.

  pdftool.py outline <pdf>                                   print {"pages": n, "outline": [{title, page, depth}]}
  pdftool.py finalize <content.pdf> <overlay.pdf> <spec.json> <out.pdf>
      stamps running heads/folios from the overlay, replaces the outline with the book's bookmarks,
      sets page labels (cover / roman front matter / arabic main matter) and document metadata.
      Unless spec["keepTags"] is true, it also drops Chrome's structure tree (the accessibility
      tags): about 170,000 small objects that pypdf cannot pack into object streams.
"""
import json
import sys

from pypdf import PdfReader, PdfWriter
from pypdf.generic import ArrayObject, DictionaryObject, IndirectObject, NameObject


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


# Keys through which the structure tree points at objects that live on without it
OUTSIDE_THE_TREE = {"/Pg", "/Obj", "/Stm", "/StmOwn"}


def drop_structure_tree(writer):
    """Removes the tagged-PDF structure tree and every reference to it. Text, links,
    bookmarks and search are unaffected; screen readers lose the reading-order tags.
    The tree's objects point at each other, so pypdf would keep them as "referenced":
    they are freed here explicitly."""
    root = writer._root_object
    doomed = set()
    stack = [root.raw_get("/StructTreeRoot")] if "/StructTreeRoot" in root else []
    while stack:
        node = stack.pop()
        if isinstance(node, IndirectObject):
            if node.idnum in doomed:
                continue
            doomed.add(node.idnum)
            node = node.get_object()
        if isinstance(node, DictionaryObject):
            stack.extend(v for k, v in node.items() if k not in OUTSIDE_THE_TREE)
        elif isinstance(node, ArrayObject):
            stack.extend(node)
    for key in ("/StructTreeRoot", "/MarkInfo"):
        if key in root:
            del root[NameObject(key)]
    for page in writer.pages:
        if "/StructParents" in page:
            del page[NameObject("/StructParents")]
        for annot in page.get("/Annots", []) or []:
            annot = annot.get_object()
            if "/StructParent" in annot:
                del annot[NameObject("/StructParent")]
    for idnum in doomed:
        writer._objects[idnum - 1] = None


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
    if not spec.get("keepTags"):
        drop_structure_tree(writer)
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
