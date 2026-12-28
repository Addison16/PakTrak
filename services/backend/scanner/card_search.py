"""Shared name aliases and collector-number shortcuts for local card searches."""

import json
import re

from sqlalchemy import String, cast, func, or_
from sqlalchemy.dialects.postgresql import array

from scanner.models import Printing

NAME_FIELDS = ("name", "printed_name", "flavor_name")


def card_names(name, source):
    """Keep canonical, localized, alternate-title and individual-face names."""
    names = {name, *name.split(" // ")}
    for part in [source, *(source.get("card_faces") or [])]:
        for field in NAME_FIELDS:
            value = part.get(field)
            if isinstance(value, str) and value.strip():
                names.add(value)
                names.update(value.split(" // "))
    return names


def card_display_name(name, source):
    """Show the title on this printing while retaining its canonical identity."""
    for field in ("flavor_name", "printed_name"):
        if source.get(field):
            return source[field]
    faces = source.get("card_faces") or []
    if faces:
        return (
            " // ".join(
                face.get("flavor_name") or face.get("printed_name") or face.get("name", "")
                for face in faces
            )
            or name
        )
    return name


def card_names_in(names):
    names = sorted({name.lower() for name in names})
    return or_(
        func.lower(Printing.name).in_(names),
        Printing.alias_names.has_any(array(names)),
    )


def card_name_matches(query, *, exact=False):
    if exact:
        return card_names_in([query])
    in_name = Printing.name.icontains(query, autoescape=True)
    if not any(character.isalnum() for character in query):
        return in_name  # Bare punctuation would match the list's own brackets and commas.
    # The saved aliases are searched as JSON text, so escape quotes and backslashes the same way.
    alias = json.dumps(query.lower(), ensure_ascii=False)[1:-1]
    return or_(in_name, cast(Printing.alias_names, String).contains(alias, autoescape=True))


def number_matches(value):
    number = value.strip().lower()
    stored = func.lower(Printing.collector_number)
    exact = stored == number
    # Pokémon prints "001/189". Search by either half before the slash or
    # the complete code. Keep Magic collector-number comparisons exact.
    if "/" in number:
        return exact
    main = func.split_part(stored, "/", 1)
    matches = main == number
    if number.isdigit():
        matches = or_(matches, func.ltrim(main, "0") == number.lstrip("0"))
    return or_(exact, (Printing.game == "pokemon") & matches)


def split_collector_search(query: str) -> tuple[str, str]:
    """Split a trailing #287 or #123a, preserving the printed number as text."""
    text = query.strip()
    match = re.fullmatch(r"(.*?)\s*#\s*([^\s#]{1,32})", text)
    return (match[1].strip(), match[2]) if match else (text, "")
