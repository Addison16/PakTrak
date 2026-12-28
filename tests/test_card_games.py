"""Synthetic two-game catalogs, prices, scan/review, and Magic isolation."""

import uuid

import httpx
import pytest
from conftest import accept, create, upload
from sqlalchemy import delete
from test_collection_qol import location
from test_collections import catalog as catalog
from test_collections import key
from test_continuous_sheets import sheet
from test_deck_scans import deck

from scanner import data_sync, game_catalog, game_recognition, recognition
from scanner.card_images import source_image
from scanner.db import session_factory
from scanner.models import CardPrice, CatalogSnapshot, DataFeed, Printing
from scanner.recognition_policy import may_auto_import
from scanner.worker import process_job

STAMP = "2026-11-23T20:05:31+0000"
GAMES = ("pokemon", "yugioh")


def sample(game, group_id=777):
    pokemon = game == "pokemon"
    group = {
        "groupId": group_id,
        "categoryId": 3 if pokemon else 2,
        "name": "Demo",
        "abbreviation": "DMS",
    }
    card = {
        **group,
        "name": "Test Firebird",
        "productId": 42,
        "imageUrl": "https://invalid.example/indirect",
        "extendedData": [
            {"name": "Number", "value": "007/099" if pokemon else "DMS-EN007"},
            {"name": "Rarity", "value": "Common" if pokemon else "Super Rare"},
            {"name": "Card Type", "value": "Test"},
        ],
    }
    versions = ["Normal", "Reverse Holofoil"] if pokemon else ["1st Edition", "Unlimited"]
    prices = [
        {"productId": 42, "subTypeName": label, "marketPrice": i + 1.5}
        for i, label in enumerate(versions)
    ]
    return (
        group,
        [card, {**card, "productId": 43, "name": "Sealed box", "extendedData": []}],
        prices,
    )


@pytest.fixture
def games_db():
    game_recognition._indexes.clear()
    yield
    game_recognition._indexes.clear()
    with session_factory()() as db, db.begin():
        db.execute(delete(Printing).where(Printing.game.in_(GAMES)))
        db.execute(delete(CatalogSnapshot).where(CatalogSnapshot.game.in_(GAMES)))
        db.execute(delete(DataFeed).where(DataFeed.name.in_(GAMES)))


def seed(game):
    with session_factory()() as db, db.begin():
        db.add(DataFeed(name=game))
    cards, quotes = game_catalog.normalize_group(game, *sample(game))
    assert len(cards) == len(quotes) == 2
    game_catalog.save_group(game, STAMP, 777, cards, quotes)
    return [row["id"] for row in cards]


def test_collection_game_preferences_are_private_and_idempotent(games_db, clients):
    owner, _ = clients()
    other, _ = clients()
    path = "/api/auth/collection-games/"
    assert not owner.get("/api/auth/session").json()["multiple_scan_games"]
    assert owner.put(path + "baseball?enabled=true").status_code == 422
    for game in ("mtg", "pokemon", "mtg"):
        assert owner.put(path + game + "?enabled=true").status_code == 200
    assert owner.get("/api/auth/session").json()["collection_games"] == ["mtg", "pokemon"]
    assert other.get("/api/auth/session").json()["collection_games"] == []
    assert owner.put(path + "mtg?enabled=false").json()["collection_games"] == ["pokemon"]
    assert not owner.get("/api/auth/session").json()["multiple_scan_games"]


def test_opt_in_permissions_retry_and_cache(games_db, clients, monkeypatch):
    admin, _ = clients(role="admin")
    member, _ = clients(role="member")
    path = "/api/v1/catalog/games/pokemon?enabled=true"
    assert member.put(path).status_code == 403
    assert admin.put(path).status_code == 200
    assert admin.put(path).status_code == 200
    assert admin.put(path.replace("pokemon", "bogus")).status_code == 422
    assert admin.get("/api/auth/session").json()["collection_games"] == ["pokemon"]
    assert member.get("/api/auth/session").json()["collection_games"] == []
    assert member.get("/api/auth/session").json()["multiple_scan_games"]
    calls = []
    group, cards, prices = sample("pokemon")
    second = {**group, "groupId": 778}
    replies = {"3/groups": [group, second], "3/777/products": cards, "3/777/prices": prices}

    def respond(request):
        if request.url.path == "/last-updated.txt":
            return httpx.Response(200, text=STAMP)
        path = request.url.path.removeprefix("/tcgplayer/")
        calls.append(path)
        if path not in replies:
            return httpx.Response(429, headers={"Retry-After": "1800"})
        data = replies[path]
        body = {"results": data, "success": True, "errors": []}
        if not path.endswith("/prices"):
            body["totalItems"] = len(data)
        return httpx.Response(200, json=body)

    monkeypatch.setattr(game_catalog.time, "sleep", lambda _: None)
    with httpx.Client(transport=httpx.MockTransport(respond)) as client:

        def sync():
            return game_catalog.sync_game(client, "pokemon", lambda *args, **kwargs: None)

        with pytest.raises(data_sync.FeedError) as limited:
            sync()
        assert limited.value.retry_seconds == 1800
        replies["3/778/products"] = []
        assert sync() == (2, STAMP)
        assert calls.count("3/777/products") == 1
        with session_factory()() as db, db.begin():
            feed = db.get(DataFeed, "pokemon")
            feed.records = 2
            feed.source_time = STAMP
        calls.clear()
        assert sync() == (2, STAMP)
        assert not calls
    assert admin.put(path.replace("true", "false")).status_code == 200
    status = member.get("/api/v1/data/status").json()
    assert status["available_games"] == ["pokemon"]
    assert not next(f for f in status["feeds"] if f["name"] == "pokemon")["enabled"]


def test_game_identities_search_market_price_and_ownership(games_db, clients, monkeypatch):
    owner, _ = clients()
    other, _ = clients()
    pokemon, yugioh = seed("pokemon"), seed("yugioh")
    assert not set(pokemon) & set(yugioh)
    assert pokemon == [
        row["id"] for row in game_catalog.normalize_group("pokemon", *sample("pokemon"))[0]
    ]

    def cards(**params):
        return owner.get("/api/v1/catalog/search", params={"q": "Test Firebird", **params}).json()[
            "items"
        ]

    assert not cards()
    preview = cards(game="pokemon")[0]["image_url"]
    monkeypatch.setattr(
        "scanner.card_images.load_image", lambda card: (b"demo", "image/jpeg", "abc")
    )
    assert other.get(preview).content == b"demo"
    assert len(cards(game="all")) == 4
    assert len(cards(q="Test Firebird #7", game="pokemon")) == 2
    assert not cards(q="#099", game="pokemon")
    assert len(cards(q="#007/099", game="pokemon")) == 2
    assert len(cards(q="#dms-en007", game="yugioh", rarity="Super Rare")) == 2
    assert not cards(q="#007/099", game="yugioh")
    with session_factory()() as db:
        card = db.get(Printing, pokemon[0])
        assert (
            source_image(card, 0, "detail")
            == "https://tcgplayer-cdn.tcgplayer.com/product/42_400w.jpg"
        )
        assert source_image(card, 1, "grid") is None
    binder = location(owner, "Demo")
    for printing in (pokemon[1], yugioh[0]):
        added = owner.post(
            "/api/v1/collection/add",
            headers=key(),
            json={
                "printing_id": str(printing),
                "binder_id": binder,
                "quantity": 2,
                "finish": "foil",
            },
        )
        assert added.status_code == 201, added.text
    page = "/api/v1/collection/cards"
    assert owner.get(page).json()["copies"] == 4
    assert other.get(page).json()["copies"] == 0
    for game, expected in [("pokemon", 5), ("yugioh", 3)]:
        result = owner.get(page, params={"game": game}).json()
        assert result["items"][0]["printing"]["game"] == game
        assert result["copies"] == 2 and float(result["valuation"]["amount"]) == expected
    assert owner.get(page, params={"game": "mtg"}).json()["cards"] == 0
    assert owner.get("/api/v1/collection/filters").json()["game_rarities"]["yugioh"] == [
        "Super Rare"
    ]
    details = owner.get(f"/api/v1/collection/printings/{pokemon[1]}").json()
    assert details["printing"]["variant"] == "Reverse Holofoil"
    assert [p["provider"] for p in details["prices"]] == ["tcgplayer"]


@pytest.mark.parametrize("game", GAMES)
def test_scans_use_the_selected_game_and_require_an_edition(games_db, clients, monkeypatch, game):
    client, _ = clients()
    photo, _ = sheet(["grid"], 1)
    assert create(client, photo, game=game).status_code == 409
    expected = seed(game)
    wrong = seed(next(g for g in GAMES if g != game))
    assert create(client, photo, game=game, target_deck_id=str(uuid.uuid4())).status_code == 422
    scan_id = upload(client, photo, game=game, capture_layout="card-sheet-v1", sheet_cards=1)
    assert client.get("/api/auth/session").json()["collection_games"] == []
    job = accept(client, scan_id)["job_id"]
    assert client.get("/api/auth/session").json()["collection_games"] == [game]
    process_job(job)

    def read(view, box, psm, *args, **kwargs):
        # Simulate a title obscured by the right-hand icon on wide strips,
        # and tiny numbers that OCR can read only as an isolated line.
        left, top, right, bottom = box
        if box in game_recognition.TITLES[game]:
            if game == "yugioh" and (right > 480 or bottom < 96):
                return ""
            return "Test Firebird"
        assert box in game_recognition.NUMBERS[game]
        if psm != 7:
            return ""
        if game == "pokemon":
            return "007/099" if left <= 94 and top <= 798 and bottom >= 810 else ""
        return "DMS-EN007" if left <= 440 and top <= 616 and bottom >= 631 else ""

    monkeypatch.setattr(recognition, "read_text", read)
    monkeypatch.setattr(recognition, "artwork_agreement", lambda *args: 20)
    process_job(job)
    path = "/api/v1/scans/" + scan_id
    data = client.get(path + "/observations?provider=cardkingdom").json()
    assert data["summary"]["provider"] == "tcgplayer"
    assert float(data["summary"]["value_min"]) == 1.5
    assert float(data["summary"]["value_max"]) == 2.5
    assert data["game"] == game and data["summary"]["needs_review"] == 1
    (row,) = data["items"]
    assert {c["printing_id"] for c in row["candidates"]} == set(map(str, expected))
    assert all(c["identifiers_agree"] for c in row["candidates"])
    assert {float(c["market_price"]) for c in row["candidates"]} == {1.5, 2.5}
    assert not may_auto_import({"status": "MATCHED", "candidates": row["candidates"]})

    def approve(printing_id):
        return client.post(
            path + "/approve",
            headers=key(),
            json={
                "items": [
                    {
                        "observation_id": row["id"],
                        "expected_version": row["version"],
                        "printing_id": str(printing_id),
                        "finish": "foil",
                    }
                ]
            },
        )

    assert approve(wrong[1]).status_code == 422
    assert approve(expected[1]).status_code == 200
    assert client.get(path + "/observations").json()["finishes"]["confirmed"]
    assert client.get("/api/v1/collection/cards").json()["copies"] == 1
    target = deck(client)
    preview = {"deck_id": target["id"], "scan_ids": [scan_id]}
    assert client.post("/api/v1/deck-scans/preview", headers=key(), json=preview).status_code == 404
    batches = client.get(
        "/api/v1/deck-scans/batches", params={"deck_id": target["id"], "linked_only": False}
    )
    assert not batches.json()["items"]


def test_no_price_substitution_and_code_parsing():
    group, cards, prices = sample("pokemon")
    prices.append({**prices[1], "marketPrice": 90})
    values, quotes = game_catalog.normalize_group("pokemon", group, cards, prices)
    assert len(values) == 2 and len(quotes) == 1 and quotes[0]["finish"] == "nonfoil"
    assert "DMSEN7" in game_recognition.read_codes("yugioh", "DMS-EN007")
    assert "7/099" in game_recognition.read_codes("pokemon", "007 / 099")
    assert "DMS7" in game_recognition.read_codes("yugioh", "DMS-007")
    assert "DMSEN7" in game_recognition.read_codes("yugioh", "DMS-ENO0O7")
    assert "DMSEN7" not in game_recognition.read_codes("yugioh", "DMS-EN0007")
    assert not game_recognition.read_codes("yugioh", "TEXT-ILL")
    assert not game_recognition.read_codes("pokemon", "2025 099")
    assert "7/099" != game_recognition.code("007/100")


def test_magic_price_refresh_preserves_both_game_catalogs(games_db, catalog):
    ids = [seed(game)[0] for game in GAMES]
    data_sync.replace_prices(
        "tcgplayer",
        [
            {
                "printing_id": uuid.UUID(catalog[0]),
                "provider": "tcgplayer",
                "amount": 10,
                "finish": "foil",
            }
        ],
    )
    with session_factory()() as db:
        for card_id, finish in zip(ids, ["nonfoil", "foil"], strict=True):
            assert db.get(CardPrice, (card_id, "tcgplayer", finish)).amount == 1.5


def test_incomplete_set_does_not_block_later_sets(games_db, monkeypatch):
    group, cards, prices = sample("pokemon")
    with session_factory()() as db, db.begin():
        db.add(DataFeed(name="pokemon"))

    def respond(request):
        if request.url.path == "/last-updated.txt":
            return httpx.Response(200, text=STAMP)
        path = request.url.path.removeprefix("/tcgplayer/")
        if path == "3/776/products":
            return httpx.Response(200, json={"results": [], "success": True, "totalItems": 5})
        data = {
            "3/groups": [{**group, "groupId": 776}, group],
            "3/777/products": cards,
            "3/777/prices": prices,
        }[path]
        return httpx.Response(200, json={"results": data, "success": True, "totalItems": len(data)})

    monkeypatch.setattr(game_catalog.time, "sleep", lambda _: None)
    with httpx.Client(transport=httpx.MockTransport(respond)) as client:
        with pytest.raises(data_sync.FeedError, match="Retrying 1 incomplete"):
            game_catalog.sync_game(client, "pokemon", lambda *args, **kwargs: None)
    with session_factory()() as db:
        assert db.get(DataFeed, "pokemon").checkpoint["done"] == [777]
