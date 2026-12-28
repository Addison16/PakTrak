"""Game-specific reading windows and collector numbers for non-Magic scans."""

import io
import re
import time
from collections import defaultdict

from PIL import Image
from sqlalchemy import select

from scanner import recognition as ocr
from scanner.db import session_factory
from scanner.image_enhancement import remaining_timeout
from scanner.models import Printing, now
from scanner.recognition_policy import close_match

# All boxes are in the same 600 x 840 reference frame used by read_text.
TITLES = {
    "pokemon": ((68, 21, 450, 80), (20, 32, 525, 103), (108, 31, 402, 77)),
    # Avoid the raised border and attribute icon on both title layouts.
    "yugioh": ((36, 36, 510, 94), (50, 43, 480, 96), (52, 56, 472, 104)),
}
NUMBERS = {
    # A single-line pass isolates the small number from the illustrator credit
    # and flavor text. Keep the wide strips for shifted crops and older layouts.
    "pokemon": ((12, 728, 295, 824), (345, 748, 596, 828), (87, 794, 156, 812)),
    "yugioh": ((330, 558, 574, 634), (353, 738, 587, 828), (430, 611, 540, 636)),
}
_indexes = {}


def code(value):
    """Normalize 001/189 and LOB-EN001 without treating the denominator as another card."""
    key = re.sub("[^A-Z0-9/]", "", value.upper())
    return re.sub(r"^([A-Z]*)0+(?=\d)", r"\1", key)


def read_codes(game, text):
    if game == "pokemon":
        found = re.findall(
            r"(?<![A-Z0-9])([A-Z]{0,5}\d{1,4}[A-Z]?)\s*/\s*([A-Z]{0,5}\d{1,4})(?!\d)", text.upper()
        )
        return {code(a + "/" + b) for a, b in found}
    # Keep the set prefix literal. Only repair lookalikes in the numeric suffix
    # after a visible dash. A tiny outlined zero sometimes produces two glyphs.
    tokens = {
        code(s)
        for s in re.findall(
            r"(?<![A-Z0-9])[A-Z0-9]{2,6}[ \t]*(?:EN|E)?\d{3}(?![A-Z0-9])", text.upper()
        )
    }
    for prefix, digits in re.findall(
        r"(?<![A-Z0-9])([A-Z0-9]{2,6}[ \t]*[-–—][ \t]*(?:EN|E)?)"
        r"([0-9OQIL]{3,4})(?![A-Z0-9])",
        text.upper(),
    ):
        if not any(char.isdigit() for char in digits):
            continue
        suffix = digits.translate(ocr.LOOKALIKES)
        if len(suffix) == 4:
            if digits.isdigit() or not suffix.startswith("00"):
                continue
            suffix = suffix[1:]
        tokens.add(code(prefix + suffix))
    return tokens


def game_index(game):
    cached = _indexes.get(game)
    if cached and time.monotonic() < cached[0]:
        return cached[1:]
    names, numbers = defaultdict(list), defaultdict(list)
    with session_factory()() as db:
        for key, name, number, alt, product, symbol in db.execute(
            select(
                Printing.id,
                Printing.name,
                Printing.collector_number,
                Printing.source_json["printed_name"].astext,
                Printing.source_json["tcgplayer_id"].astext,
                Printing.source_json["symbol"].astext,
            )
            .where(Printing.game == game)
            .order_by(Printing.id)
        ):
            record = (str(key), number, product, symbol, alt or name)
            for title in {ocr.normalized(name), ocr.normalized(alt or name)} - {""}:
                names[title].append(record)
            numbers[code(number)].append(record)
    # Never reuse a Magic index or the other game's fuzzy shortlist.
    if names:
        _indexes[game] = (time.monotonic() + 120, dict(names), dict(numbers))
        return _indexes[game][1:]
    return {}, {}


def recognize(data, game, orientation, *, enhance, deadline):
    names, numbers = game_index(game)
    with Image.open(io.BytesIO(data)) as source:
        image = source.convert("RGB")
    if not enhance:
        image = image.resize((600, 840))
    if orientation == 180:
        image = image.rotate(180)

    def inspect(view):
        def read(box, psm):
            return ocr.read_text(view, box, psm, None, enhance=enhance, deadline=deadline)

        titles = [ocr._pool.submit(read, box, 7) for box in TITLES[game]]
        footers = [
            ocr._pool.submit(read, box, 7 if box[3] - box[1] <= 32 else 6) for box in NUMBERS[game]
        ]
        texts = [task.result() for task in titles]
        if game == "pokemon":
            texts = [
                re.sub(
                    r"^(?:basic|stage\s*[12])\s+|\s+(?:HP\s*\d+|\d+\s*HP).*$", "", title, flags=re.I
                )
                for title in texts
            ]
        footer = "\n".join(task.result() for task in footers)
        matches = ocr.name_matches(texts, names)
        codes = read_codes(game, footer)
        strength = (matches[0][1] if matches else 0) + 0.25 * any(c in numbers for c in codes)
        return strength, texts, footer, matches, codes

    rotation = orientation or 0
    result = inspect(image)
    if orientation is None and result[0] < 0.8:
        flipped = image.rotate(180)
        attempt = inspect(flipped)
        if attempt[0] > max(result[0], 0.7):
            result, rotation, image = attempt, 180, flipped
    _, titles, footer, matches, codes = result
    candidates = {}

    def include(row, similarity):
        key, number, product, symbol, _ = row
        exact = code(number) in codes
        if key in candidates and candidates[key]["name_score"] >= similarity:
            return
        evidence = []
        if similarity >= 0.78:
            evidence.append("Card name matches" if similarity == 1 else "Card name is similar")
        if exact:
            evidence.append("Collector number read from photo")
        candidates[key] = {
            "printing_id": key,
            "name_score": similarity,
            "identifiers_agree": exact,
            "set_read": symbol if exact and game == "yugioh" else None,
            "match_score": round(0.64 * similarity + 0.23 * exact, 3),
            "visual_inliers": 0,
            "evidence": evidence,
            "_product": product or key,
        }

    for name, score in matches:
        for row in names.get(name, []):
            include(row, score)
    for token in sorted(codes):
        for row in numbers.get(token, []):
            include(row, ocr.title_similarity(titles, row[-1]))

    # Compare each artwork once. All editions of that product get exactly the
    # same visual score, so a 1st edition cannot win a tie just by sorting first.
    ranked = sorted(candidates.values(), key=lambda c: (-c["match_score"], c["printing_id"]))
    samples = {}
    for candidate in ranked:
        samples.setdefault(candidate["_product"], candidate["printing_id"])
        if len(samples) >= ocr.DISTINCT_ARTWORKS:
            break
    references = ocr.catalog_cards(list(samples.values()))
    output = io.BytesIO()
    image.save(output, "JPEG", quality=95)
    query = ocr.visual_features(output.getvalue())
    checks = {
        product: ocr._pool.submit(
            ocr.artwork_agreement, query, references[key], remaining_timeout(deadline, 3)
        )
        for product, key in samples.items()
        if key in references
    }
    for candidate in ranked:
        task = checks.get(candidate.pop("_product"))
        count = task.result() if task else 0
        if count:
            candidate["visual_inliers"] = count
            candidate["match_score"] = round(
                candidate["match_score"] + 0.12 * min(count / 20, 1), 3
            )
            candidate["evidence"].append("Artwork features match")
    ranked = sorted(
        (c for c in ranked if c["name_score"] >= 0.78 or c["visual_inliers"] >= 8),
        key=lambda c: (-c["match_score"], c["printing_id"]),
    )[:6]
    if ranked:
        ranked = [c for c in ranked if c["match_score"] >= ranked[0]["match_score"] - 0.15]
    reason = "Check the set, number and edition before approving."
    if close_match(ranked):
        reason = "More than one version matches. Choose the edition or foil on your card."
    if not ranked:
        reason = (
            "No reliable suggestion yet. Check the game and crop, or search by name and number."
        )
    return {
        "status": "MATCHED" if ranked else "NO_MATCH",
        "version": f"{game}-ocr-v1",
        "reason": reason,
        "candidates": ranked,
        "title_text": titles,
        "footer_text": footer,
        "rotation": rotation,
        "processed_at": now().isoformat(),
    }
