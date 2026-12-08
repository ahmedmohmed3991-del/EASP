"""Bidi-safe masking helpers.

A mask that replaces an Arabic value sits inside right-to-left text, so a renderer
may move it around any bidi control left in the surrounding line. Two rules keep it
in place:

* the mask itself is isolated with FSI ... PDI, and any bidi control inside it is
  removed, so the mask is laid out as one unit where the value was;
* the region that gets masked is the union of every box the value occupies, so a
  value split across boxes by reordering cannot leave a readable gap.

The mask token itself is never altered: only the way it is placed in rendered text.
"""

FSI = "\u2068"
PDI = "\u2069"
BIDI_CONTROLS = frozenset("\u061c\u200e\u200f\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069")
JOINERS = frozenset("\u200c\u200d")


def strip_bidi(text: str) -> str:
    """Remove bidi controls and joiners that a renderer would reorder around."""
    return "".join(character for character in text if character not in BIDI_CONTROLS and character not in JOINERS)


def isolate_mask(mask: str) -> str:
    """Wrap a mask in a first-strong isolate so it keeps the value's position."""
    inner = strip_bidi(mask or "")
    if not inner:
        return FSI + PDI
    if inner.startswith(FSI) and inner.endswith(PDI) and len(inner) > 1:
        return inner
    return FSI + inner + PDI


def masked_line(text: str, spans: list) -> str:
    """Return text with every span replaced by an isolated mask, keeping the rest as typed."""
    pieces = []
    last = 0
    for start, end, mask in sorted(spans):
        if start < last or end <= start or start < 0 or end > len(text):
            raise ValueError("Mask spans must be ordered, disjoint and inside the text")
        pieces.append(text[last:start])
        pieces.append(isolate_mask(mask))
        last = end
    pieces.append(text[last:])
    return "".join(pieces)


def merge_regions(regions: list, page_gap: float = 0.01, line_gap: float = 0.004) -> list:
    """Union boxes that belong to one masked value so the mask cannot leave a gap.

    Boxes are normalised (left, top, width, height) per page. Two boxes on one line are
    treated as one mask when they carry the same `group` (the caller's value identity),
    so a value split by reordering is covered however wide the gap is, or when they are
    closer than `page_gap` of the page width. Boxes on different lines stay separate so
    the mask does not cover the text between them.
    """
    merged = []
    for box in sorted(regions, key=lambda item: (item["page"], item["top"], item["left"])):
        current = dict(box)
        for index, existing in enumerate(merged):
            if existing["page"] != current["page"]:
                continue
            same_line = abs(existing["top"] - current["top"]) <= line_gap and \
                abs(existing["height"] - current["height"]) <= line_gap * 2
            same_value = current.get("group") is not None and current.get("group") == existing.get("group")
            existing_right = existing["left"] + existing["width"]
            current_right = current["left"] + current["width"]
            overlaps = current["left"] <= existing_right and existing["left"] <= current_right
            adjacent = current["left"] - existing_right <= page_gap and existing["left"] - current_right <= page_gap
            if same_line and (same_value or overlaps or adjacent):
                left = min(existing["left"], current["left"])
                top = min(existing["top"], current["top"])
                right = max(existing_right, current_right)
                bottom = max(existing["top"] + existing["height"], current["top"] + current["height"])
                merged[index] = {"page": existing["page"], "left": left, "top": top,
                                 "width": right - left, "height": bottom - top}
                break
        else:
            merged.append(current)
    return merged
