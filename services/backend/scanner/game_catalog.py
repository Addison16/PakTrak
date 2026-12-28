"""Optional English singles catalogs from TCGCSV's daily TCGplayer export.

One row per product and subtype. An edition, reverse holo, or parallel rarity must
never inherit a different variant's quote. Nothing in this module receives a photo.
"""

import hashlib
import html
import json
import re
import time
import uuid
from collections import defaultdict
from datetime import datetime

import httpx
from sqlalchemy import delete, insert, select
from sqlalchemy.dialects.postgresql import insert as upsert

from scanner.db import session_factory
from scanner.feed_utils import FeedError, amount, check_response
from scanner.models import CardPrice, CatalogSnapshot, DataFeed, Printing
from scanner.price_history import record_history

CATEGORIES = {"pokemon": 3, "yugioh": 2}
ROOT = "https://tcgcsv.com"
MAX_FILE = 16 * 1024**2
MAX_GROUPS = 1500


class IncompleteSet(FeedError):
    """Skip this set and resume it on the next attempt."""


def clean(value, limit=255):
    if not isinstance(value, str):
        return ""
    return " ".join(html.unescape(re.sub("<[^>]+>", " ", value)).split())[:limit]


def read(client, path, limit=MAX_FILE):
    # TCGCSV requests identified server-side clients and at least 100 ms between calls.
    time.sleep(0.12)
    with client.stream("GET", ROOT + path) as response:
        check_response(response)
        buf = bytearray()
        for chunk in response.iter_bytes(65536):
            if len(buf) + len(chunk) > limit:
                raise FeedError("A catalog file was too large. Previous data was kept.")
            buf.extend(chunk)
        return bytes(buf)


def rows(client, path):
    payload = json.loads(read(client, "/tcgplayer/" + path))
    # Prices omit totalItems. Groups and products supply it.
    result = payload.get("results") if isinstance(payload, dict) else None
    if (
        not isinstance(result, list)
        or payload.get("success") is not True
        or payload.get("errors")
        or ("totalItems" not in payload and not path.endswith("/prices"))
        or ("totalItems" in payload and len(result) != payload["totalItems"])
        or not all(isinstance(row, dict) for row in result)
    ):
        raise IncompleteSet("Incomplete card data. The server will retry this set.")
    return result


def finish_for(game, subtype, rarity):
    if game == "pokemon":
        if "holo" in subtype.lower():
            return "foil"
        if subtype.lower().endswith("normal"):
            return "nonfoil"
    elif rarity:
        # Both first and unlimited editions can have the same foil treatment.
        if rarity.lower() in {"common", "short print", "super short print", "normal"}:
            return "nonfoil"
        if re.search("rare|foil|parallel|holo|shatter|prismatic", rarity, re.I):
            return "foil"
    return None


def normalize_group(game, group, products, prices):
    """Build local printings from numbered singles only. Ignore decks, packs and supplies."""
    group_id = group["groupId"]
    category = CATEGORIES[game]
    by_product = defaultdict(dict)
    for entry in prices:
        product_id = entry["productId"]
        label = clean(entry["subTypeName"], 80)
        if not label:
            continue
        variants = by_product[product_id]
        # Conflicting duplicate quotes are not a safe estimate.
        variants[label] = amount(entry["marketPrice"]) if label not in variants else None
    cards, quotes = {}, []
    for product in products:
        if product["categoryId"] != category or product["groupId"] != group_id:
            raise FeedError("Unexpected catalog group. Saved data was kept.")
        pid = product["productId"]
        fields = {
            item["name"]: clean(item.get("value"), 8000)
            for item in (product.get("extendedData") or [])
        }
        number, name = fields.get("Number", ""), clean(product["name"])
        if type(pid) is not int or pid <= 0 or not name or not number or len(number) > 32:
            continue
        if number.lower() in {"n/a", "none", "-"}:
            continue
        rarity = fields.get("Rarity", "")[:80]
        symbol = clean(group.get("abbreviation"), 16)
        if game == "yugioh" and "-" in number:
            symbol = number.split("-", 1)[0]
        # A unique internal set key is needed for reprints with the same short code.
        set_code = ("pk" if game == "pokemon" else "yg") + str(group_id)
        attributes = (
            ("HP", "Stage", "Attack 1", "Attack 2", "Attack 3", "Ability", "CardText", "Card Text")
            if game == "pokemon"
            else ("Attribute", "MonsterType", "Attack", "Defense", "Description")
        )
        description = "\n".join(f"{key} · {fields[key]}" for key in attributes if fields.get(key))
        for variant, price in (by_product.get(pid) or {"Unspecified": None}).items():
            identity = f"tcgplayer:{game}:{pid}:{variant.casefold()}"
            key = uuid.uuid5(uuid.NAMESPACE_URL, identity)
            if key in cards:
                raise FeedError("The provider returned duplicate card identities.")
            finish = finish_for(game, variant, rarity)
            raw = {
                "name": name,
                "set_name": clean(group["name"]),
                "symbol": symbol,
                "variant": variant,
                "rarity": rarity,
                "collector_number": number,
                "type_line": fields.get("Card Type", "")[:160],
                "oracle_text": description,
                "tcgplayer_id": pid,
                "released_at": clean(group.get("publishedOn"), 10) or None,
                "illustration_id": f"tcgplayer-{pid}",
                "image": bool(product.get("imageUrl")),
            }
            # Some Pokémon products append a set number to the printed card name.
            printed = re.sub(r"\s+(?:-\s*[A-Za-z]*\d+|(?:-\s*)?\(?[A-Za-z]*\d+/\w+\)?)$", "", name)
            if game == "pokemon" and printed and printed != name:
                raw["printed_name"] = printed
            cards[key] = {
                "id": key,
                "game": game,
                "name": name,
                "set_code": set_code,
                "collector_number": number,
                "language": "en",
                "finishes": [finish] if finish else ["nonfoil", "foil"],
                "source_json": raw,
            }
            if price and finish:
                quotes.append(
                    {
                        "provider": "tcgplayer",
                        "printing_id": key,
                        "amount": price,
                        "finish": finish,
                        "available": None,
                        "url": f"https://www.tcgplayer.com/product/{pid}",
                    }
                )
    return list(cards.values()), quotes


def save_group(game, stamp, group_id, cards, quotes):
    # Never hold a database connection across a provider request. The checkpoint and
    # prices commit together so a restart resumes at the first unfinished set.
    with session_factory()() as db, db.begin():
        feed = db.get(DataFeed, game, with_for_update=True)
        if not feed.enabled:
            return False
        checkpoint = feed.checkpoint or {}
        completed = checkpoint.get("done", []) if checkpoint.get("stamp") == stamp else []
        if group_id in completed:
            return True
        checksum = hashlib.sha256(f"tcgcsv:{game}:{stamp}".encode()).hexdigest()
        snapshot = db.scalar(select(CatalogSnapshot).where(CatalogSnapshot.checksum == checksum))
        if snapshot is None:
            snapshot = CatalogSnapshot(
                game=game,
                source=f"{ROOT}/tcgplayer/{CATEGORIES[game]}/groups",
                checksum=checksum,
                printings=0,
            )
            db.add(snapshot)
            db.flush()
        if cards:
            for start in range(0, len(cards), 250):
                batch = [{**row, "snapshot_id": snapshot.id} for row in cards[start : start + 250]]
                stmt = upsert(Printing).values(batch)
                db.execute(
                    stmt.on_conflict_do_update(
                        index_elements=["id"],
                        where=Printing.game == game,
                        set_={
                            k: getattr(stmt.excluded, k)
                            for k in batch[0]
                            if k not in {"game", "id"}
                        },
                    )
                )
            # Keep old printings for inventory, but don't show a removed variant's stale price.
            db.execute(
                delete(CardPrice)
                .where(
                    CardPrice.provider == "tcgplayer",
                    CardPrice.printing_id.in_(
                        select(Printing.id).where(
                            Printing.game == game, Printing.set_code == cards[0]["set_code"]
                        )
                    ),
                )
                .execution_options(synchronize_session=False)
            )
            if quotes:
                db.execute(insert(CardPrice), quotes)
            snapshot.printings += len(cards)
        feed.checkpoint = {
            "stamp": stamp,
            "done": [*completed, group_id],
            "quotes": (checkpoint.get("quotes", 0) if completed else 0) + len(quotes),
        }
        return True


def sync_game(client, game, progress):
    progress("Checking daily card data", force=True)
    stamp = read(client, "/last-updated.txt", 128).decode().strip()
    date = datetime.fromisoformat(stamp)
    if not date.tzinfo:
        raise FeedError("The provider did not supply a valid update time.")
    with session_factory()() as db:
        feed = db.get(DataFeed, game)
        if feed.source_time and datetime.fromisoformat(feed.source_time) >= date:
            return feed.records, feed.source_time
        checkpoint = feed.checkpoint or {}
    done = set(checkpoint.get("done", [])) if checkpoint.get("stamp") == stamp else set()
    category = CATEGORIES[game]
    groups = rows(client, f"{category}/groups")
    if not 0 < len(groups) <= MAX_GROUPS:
        raise FeedError("Unexpected number of sets. Existing cards are still available.")
    skipped = 0
    for group in groups:
        gid = group["groupId"]
        if type(gid) is not int or not 0 < gid < 10**10 or group["categoryId"] != category:
            raise FeedError("The catalog returned an invalid set.")
        if gid in done:
            continue
        progress("Updating sets", len(done), len(groups), "sets")
        base = f"{category}/{gid}/"
        try:
            products = rows(client, base + "products")
            prices = rows(client, base + "prices") if products else []
            cards, quotes = normalize_group(game, group, products, prices)
            if cards and not prices:
                raise IncompleteSet("This set has no prices yet.")
        except httpx.HTTPStatusError as exc:
            if exc.response.status_code != 404:
                raise
            skipped += 1
            continue
        except (IncompleteSet, json.JSONDecodeError):
            skipped += 1
            continue
        if not save_group(game, stamp, gid, cards, quotes):
            return None
        done.add(gid)
    if skipped:
        raise FeedError(f"Updated {len(done)} sets. Retrying {skipped} incomplete sets later.")
    with session_factory()() as db, db.begin():
        feed = db.get(DataFeed, game)
        count = (feed.checkpoint or {}).get("quotes", 0)
        if not count:
            raise FeedError("No matching market prices arrived for this game.")
        record_history(db, "tcgplayer")
    return count, stamp
