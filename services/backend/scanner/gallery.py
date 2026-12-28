"""Collection discovery, cached provider prices and complete card details."""

import hashlib
import uuid
from datetime import timedelta
from typing import Literal

from fastapi import APIRouter, HTTPException
from sqlalchemy import String, and_, func, or_, select, true
from sqlalchemy.dialects.postgresql import JSONB

from scanner.auth import DB, Identity
from scanner.card_search import card_name_matches, number_matches, split_collector_search
from scanner.catalog import printing_json
from scanner.data_sync import FEEDS, PROVIDERS, trusted_url
from scanner.foil_types import FOIL_TYPES, owned_foil_type
from scanner.models import (
    Binder,
    CardPrice,
    CatalogSnapshot,
    DataFeed,
    InventoryLot,
    Printing,
    now,
)

router = APIRouter(prefix="/api/v1", tags=["gallery"])
Provider = Literal["tcgplayer", "cardkingdom", "manapool"]
Sort = Literal["name", "price", "price_asc", "price_desc", "quantity", "newest", "mana", "shuffle"]


def feed_json(feed):
    return {
        "name": feed.name,
        "state": feed.state,
        "enabled": feed.enabled,
        "progress": feed.progress,
        "updated_at": feed.updated_at,
        "checked_at": feed.checked_at,
        "source_time": feed.source_time,
        "next_at": feed.next_at,
        "records": feed.records,
        "error": feed.error,
        "stale": not feed.updated_at or feed.updated_at < now() - timedelta(hours=48),
    }


@router.get("/data/status")
def data_status(identity: Identity, db: DB):
    feeds = {feed.name: feed_json(feed) for feed in db.scalars(select(DataFeed))}
    return {
        "feeds": [
            feeds.get(name, {"name": name, "state": "WAITING", "progress": {}, "stale": True})
            for name in (*FEEDS, *(g for g in ("pokemon", "yugioh") if g in feeds))
        ],
        "providers": PROVIDERS,
        "available_games": [
            game
            for game in ("pokemon", "yugioh")
            if db.scalar(select(Printing.id).where(Printing.game == game).limit(1))
        ],
    }


def collection_revision(db, owner_id):
    """A short code that changes whenever the collection pages could show something new.

    The open Collection screen checks back every 15 seconds. Comparing this is far
    cheaper than building, sending and drawing every loaded page again.
    """
    lot = InventoryLot

    def fingerprint(*columns):
        row = func.jsonb_build_array(*columns).cast(String)
        return func.coalesce(func.sum(func.hashtextextended(row, 0)), 0)

    copies = select(
        fingerprint(
            lot.id,
            lot.version,
            lot.printing_id,
            lot.binder_id,
            lot.quantity_remaining,
            lot.finish,
            lot.misprint,
            lot.altered,
            lot.labels,
            lot.for_trade,
        )
    ).where(lot.owner_id == owner_id, lot.quantity_remaining > 0)
    places = select(fingerprint(Binder.id, Binder.version, Binder.name, Binder.kind)).where(
        Binder.owner_id == owner_id
    )
    prices = select(fingerprint(DataFeed.name, DataFeed.updated_at))
    catalog = select(func.max(CatalogSnapshot.created_at))
    values = db.execute(
        select(*(query.scalar_subquery() for query in (copies, places, prices, catalog)))
    ).one()
    return hashlib.sha256(repr(tuple(map(str, values))).encode()).hexdigest()[:32]


def collection_cards(
    db,
    owner_id,
    *,
    offset,
    binder_id,
    q,
    provider,
    color,
    rarity,
    card_type,
    set_code,
    finish,
    sort,
    seed,
    foil_type="",
    label="",
    for_trade=False,
    min_price=None,
    max_price=None,
    printing_id=None,
    game="",
):
    condition = [InventoryLot.owner_id == owner_id, InventoryLot.quantity_remaining > 0]
    if game:
        condition.append(Printing.game == game)
    if printing_id:
        condition.append(InventoryLot.printing_id == printing_id)
    if binder_id:
        if not db.scalar(
            select(Binder.id).where(Binder.id == binder_id, Binder.owner_id == owner_id)
        ):
            raise HTTPException(404, "Collection resource not found.")
        condition.append(InventoryLot.binder_id == binder_id)
    search_text, collector_number = split_collector_search(q)
    if search_text:
        # Rules text of every face, kept lowercase in its own small column (see RULES_TEXT).
        condition.append(
            or_(
                card_name_matches(search_text),
                Printing.rules_text.contains(search_text.lower(), autoescape=True),
            )
        )
    if collector_number:
        condition.append(number_matches(collector_number))
    if color:
        condition.append(Printing.game == "mtg")
        colors = Printing.source_json["color_identity"]
        if color == "C":
            condition.append(colors == [])
        elif color == "M":
            condition.append(func.jsonb_array_length(colors) > 1)
        else:
            condition.append(colors.contains([color]))
    if rarity:
        condition.append(Printing.source_json["rarity"].astext == rarity)
    if card_type:
        condition.append(
            Printing.source_json["type_line"].astext.icontains(card_type, autoescape=True)
        )
    if set_code:
        condition.append(Printing.set_code == set_code.lower())
    if finish:
        condition.append(InventoryLot.finish == finish)
    if foil_type == "any":
        condition.append(InventoryLot.finish.in_(("foil", "etched")))
    elif foil_type:
        condition.append(owned_foil_type() == foil_type)
    if label:
        condition.append(lower_labels().contains([label.strip().lower()]))
    if for_trade:
        condition.append(InventoryLot.for_trade.is_(True))
    priced = and_(
        CardPrice.amount.is_not(None),
        InventoryLot.misprint.is_not(True),
        InventoryLot.altered.is_not(True),
    )
    if min_price is not None or max_price is not None:
        # Apply the selected provider's per-copy price to owned finishes before
        # grouping and pagination. An absent quote is never treated as zero.
        condition.append(priced)
        if min_price is not None:
            condition.append(CardPrice.amount >= min_price)
        if max_price is not None:
            condition.append(CardPrice.amount <= max_price)
    issues = {
        "unknown_finish": and_(
            InventoryLot.finish == "unknown",
            InventoryLot.misprint.is_not(True),
            InventoryLot.altered.is_not(True),
        ),
        "custom_value": or_(InventoryLot.misprint.is_(True), InventoryLot.altered.is_(True)),
    }
    # These are owned copies in this view, never the finishes a printing offers.
    finishes = ("nonfoil", "foil", "etched", "unknown")
    holdings = (
        select(
            InventoryLot.printing_id,
            InventoryLot.binder_id,
            func.sum(InventoryLot.quantity_remaining).label("quantity"),
            func.sum(InventoryLot.quantity_remaining * CardPrice.amount)
            .filter(priced)
            .label("value"),
            func.coalesce(func.sum(InventoryLot.quantity_remaining).filter(priced), 0).label(
                "priced_copies"
            ),
            func.min(CardPrice.amount).filter(priced).label("price_min"),
            func.max(CardPrice.amount).filter(priced).label("price_max"),
            func.max(InventoryLot.created_at).label("added_at"),
            *(
                func.coalesce(
                    func.sum(InventoryLot.quantity_remaining).filter(InventoryLot.finish == finish),
                    0,
                ).label("finish_" + finish)
                for finish in finishes
            ),
            *(
                func.coalesce(func.sum(InventoryLot.quantity_remaining).filter(condition), 0).label(
                    name
                )
                for name, condition in issues.items()
            ),
        )
        .select_from(InventoryLot)
        .join(Printing, Printing.id == InventoryLot.printing_id)
        .outerjoin(
            CardPrice,
            and_(
                CardPrice.printing_id == InventoryLot.printing_id,
                CardPrice.finish == InventoryLot.finish,
                CardPrice.provider == provider,
            ),
        )
        .where(*condition)
        .group_by(InventoryLot.printing_id, InventoryLot.binder_id)
        .cte("holdings")
    )
    totals = (
        select(
            holdings.c.printing_id,
            func.sum(holdings.c.quantity).label("quantity"),
            func.count().label("location_count"),
            func.sum(holdings.c.value).label("value"),
            func.sum(holdings.c.priced_copies).label("priced_copies"),
            func.min(holdings.c.price_min).label("price_min"),
            func.max(holdings.c.price_max).label("price_max"),
            func.max(holdings.c.added_at).label("added_at"),
            *(
                func.sum(holdings.c["finish_" + finish]).label("finish_" + finish)
                for finish in finishes
            ),
            *(func.sum(holdings.c[name]).label(name) for name in issues),
        )
        .group_by(holdings.c.printing_id)
        .cte("totals")
    )

    def ordering(table):
        prefix = {
            "price": [table.c.price_max.desc().nulls_last()],
            "price_asc": [table.c.price_min.asc().nulls_last()],
            "price_desc": [table.c.price_max.desc().nulls_last()],
            "quantity": [table.c.quantity.desc()],
            "newest": [table.c.added_at.desc()],
            "mana": [Printing.source_json["cmc"].as_float().asc().nulls_last()],
            "shuffle": [func.md5(Printing.id.cast(String) + seed)],
        }.get(sort, [])
        return (*prefix, Printing.name, Printing.set_code, Printing.collector_number, Printing.id)

    page = (
        select(totals)
        .join(Printing, Printing.id == totals.c.printing_id)
        .order_by(*ordering(totals))
        .offset(offset)
        .limit(41)
        .cte("card_page")
    )
    summary = select(
        func.coalesce(func.sum(totals.c.quantity), 0).label("copies"),
        func.count().label("cards"),
        func.sum(totals.c.value).label("total_value"),
        func.coalesce(func.sum(totals.c.priced_copies), 0).label("total_priced"),
        *(func.coalesce(func.sum(totals.c[name]), 0).label("total_" + name) for name in issues),
    ).cte("card_summary")
    locations = (
        select(
            holdings.c.printing_id,
            holdings.c.binder_id,
            holdings.c.quantity,
            Binder.name,
            Binder.kind,
            func.row_number()
            .over(partition_by=holdings.c.printing_id, order_by=(Binder.name, Binder.id))
            .label("position"),
        )
        .join(page, page.c.printing_id == holdings.c.printing_id)
        .join(Binder, Binder.id == holdings.c.binder_id)
        .cte("card_locations")
    )
    rows = db.execute(
        select(
            Printing,
            page.c.quantity,
            page.c.location_count,
            page.c.value,
            page.c.priced_copies,
            page.c.price_min,
            page.c.price_max,
            *(page.c["finish_" + finish] for finish in finishes),
            *(page.c[name] for name in issues),
            summary.c.copies,
            summary.c.cards,
            summary.c.total_value,
            summary.c.total_priced,
            *(summary.c["total_" + name] for name in issues),
            locations.c.binder_id,
            locations.c.name,
            locations.c.kind,
            locations.c.quantity.label("location_quantity"),
        )
        .select_from(summary)
        .outerjoin(page, true())
        .outerjoin(Printing, Printing.id == page.c.printing_id)
        .outerjoin(
            locations,
            and_(locations.c.printing_id == page.c.printing_id, locations.c.position <= 3),
        )
        .order_by(*ordering(page), locations.c.position)
    ).all()
    cards = {}
    for row in rows:
        printing = row[0]
        if printing is None:
            continue
        card = cards.setdefault(
            printing.id,
            {
                "printing": printing_json(printing),
                "quantity": int(row.quantity),
                "location_count": row.location_count,
                "locations": [],
                "value": str(row.value) if row.value is not None else None,
                "priced_copies": int(row.priced_copies),
                "price_min": str(row.price_min) if row.price_min is not None else None,
                "price_max": str(row.price_max) if row.price_max is not None else None,
                "finish_counts": {
                    finish: int(getattr(row, "finish_" + finish)) for finish in finishes
                },
                "pricing_issues": {
                    "unknown_finish": int(row.unknown_finish),
                    "custom_value": int(row.custom_value),
                    "missing_price": int(
                        row.quantity - row.priced_copies - row.unknown_finish - row.custom_value
                    ),
                },
            },
        )
        card["locations"].append(
            {
                "id": str(row.binder_id),
                "name": row.name,
                "kind": row.kind,
                "quantity": int(row.location_quantity),
            }
        )
    first = rows[0]
    feed = db.get(
        DataFeed,
        game
        if game in {"pokemon", "yugioh"} and provider == "tcgplayer"
        else PROVIDERS[provider]["feed"],
    )
    return {
        "copies": int(first.copies),
        "cards": first.cards,
        "items": list(cards.values())[:40],
        "next_offset": offset + 40 if len(cards) > 40 else None,
        "valuation": {
            "provider": provider,
            "amount": str(first.total_value) if first.total_value is not None else None,
            "priced_copies": int(first.total_priced),
            "unpriced_copies": int(first.copies - first.total_priced),
            "pricing_issues": {
                "unknown_finish": int(first.total_unknown_finish),
                "custom_value": int(first.total_custom_value),
                "missing_price": int(
                    first.copies
                    - first.total_priced
                    - first.total_unknown_finish
                    - first.total_custom_value
                ),
            },
            "feed": feed_json(feed) if feed else None,
        },
    }


def lower_labels():
    """A copy's labels in lowercase, so "Signed" and "signed" are one label."""
    return func.lower(InventoryLot.labels.cast(String)).cast(JSONB)


@router.get("/collection/filters")
def filters(identity: Identity, db: DB):
    sets = db.execute(
        select(Printing.set_code, func.max(Printing.source_json["set_name"].astext), Printing.game)
        .join(InventoryLot)
        .where(InventoryLot.owner_id == identity.owner_id, InventoryLot.quantity_remaining > 0)
        .group_by(Printing.set_code, Printing.game)
        .order_by(Printing.set_code)
    ).all()
    kind = owned_foil_type()
    owned_foils = set(
        db.scalars(
            select(kind)
            .select_from(InventoryLot)
            .join(Printing)
            .where(
                InventoryLot.owner_id == identity.owner_id,
                InventoryLot.quantity_remaining > 0,
                InventoryLot.finish.in_(("foil", "etched")),
            )
            .group_by(kind)
        )
    )
    game_rarities = db.execute(
        select(Printing.game, Printing.source_json["rarity"].astext)
        .join(InventoryLot)
        .where(
            Printing.game != "mtg",
            InventoryLot.owner_id == identity.owner_id,
            InventoryLot.quantity_remaining > 0,
        )
        .distinct()
    ).all()
    used = {}
    for labels in db.scalars(
        select(InventoryLot.labels)
        .where(
            InventoryLot.owner_id == identity.owner_id,
            InventoryLot.quantity_remaining > 0,
            func.jsonb_array_length(InventoryLot.labels) > 0,
        )
        .distinct()
    ):
        for name in labels:
            used.setdefault(name.casefold(), name)
    return {
        "game_rarities": {
            game: sorted(
                {rarity for row_game, rarity in game_rarities if row_game == game and rarity}
            )
            for game in ("pokemon", "yugioh")
        }
        if game_rarities
        else {},
        "labels": sorted(used.values(), key=str.casefold),
        "for_trade": bool(
            db.scalar(
                select(InventoryLot.id)
                .where(
                    InventoryLot.owner_id == identity.owner_id,
                    InventoryLot.quantity_remaining > 0,
                    InventoryLot.for_trade.is_(True),
                )
                .limit(1)
            )
        ),
        "sets": [
            {
                "code": code,
                "name": name or code.upper(),
                **({"game": game} if game != "mtg" else {}),
            }
            for code, name, game in sets
        ],
        # Only the foil types this collection holds, in a stable order.
        "foil_types": [key for key in FOIL_TYPES if key in owned_foils],
    }


@router.get("/collection/cards/{printing_id}")
def owned_collection_card(
    printing_id: uuid.UUID, identity: Identity, db: DB, provider: Provider = "tcgplayer"
):
    result = collection_cards(
        db,
        identity.owner_id,
        offset=0,
        binder_id=None,
        q="",
        provider=provider,
        color="",
        rarity="",
        card_type="",
        set_code="",
        finish="",
        sort="name",
        seed="",
        printing_id=printing_id,
    )
    if not result["items"]:
        raise HTTPException(404, "This card is not in your collection.")
    return result["items"][0]


@router.get("/collection/printings/{printing_id}")
def card_detail(printing_id: uuid.UUID, identity: Identity, db: DB):
    if not db.scalar(
        select(InventoryLot.id)
        .where(
            InventoryLot.owner_id == identity.owner_id,
            InventoryLot.printing_id == printing_id,
            InventoryLot.quantity_remaining > 0,
        )
        .limit(1)
    ):
        raise HTTPException(404, "This card is not in your collection.")
    card = db.get(Printing, printing_id)
    raw = card.source_json
    feeds = {feed.name: feed_json(feed) for feed in db.scalars(select(DataFeed))}
    prices = db.scalars(select(CardPrice).where(CardPrice.printing_id == printing_id)).all()
    fields = (
        "name",
        "mana_cost",
        "type_line",
        "oracle_text",
        "flavor_text",
        "power",
        "toughness",
        "loyalty",
        "defense",
        "artist",
    )
    faces = raw.get("card_faces") or [raw]
    return {
        "printing": printing_json(card),
        "faces": [
            {
                **{key: face.get(key) for key in fields},
                "image_url": image_url(card, index, "detail"),
            }
            for index, face in enumerate(faces)
        ],
        "legalities": raw.get("legalities", {}),
        "released_at": raw.get("released_at"),
        "scryfall_url": trusted_url(raw.get("scryfall_uri"), "scryfall.com"),
        "prices": [
            {
                "provider": provider,
                **config,
                "feed": feeds.get(config["feed"] if card.game == "mtg" else card.game),
                **({"kind": "Market · via TCGCSV"} if card.game != "mtg" else {}),
                "finishes": [
                    {
                        "finish": price.finish,
                        "amount": str(price.amount),
                        "url": price.url,
                        "available": price.available,
                    }
                    for price in prices
                    if price.provider == provider
                ],
            }
            for provider, config in PROVIDERS.items()
            if card.game == "mtg" or provider == "tcgplayer"
        ],
    }


def image_url(card, face=0, size="grid"):
    from scanner.card_images import source_image

    return (
        f"/api/v1/card-images/{card.id}/{face}/{size}" if source_image(card, face, size) else None
    )
