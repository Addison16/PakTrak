"""Price checks use real upload/worker steps, synthetic cards and fixed match scores."""

import uuid
from datetime import timedelta

import pytest
from conftest import accept, create, upload
from sqlalchemy import select
from test_card_games import games_db as games_db
from test_card_games import seed
from test_collections import catalog as catalog
from test_collections import geometry_photo, key
from test_deck_scans import deck
from test_scan_batches import approve, result

from scanner import recognition
from scanner.accounts_api import account_summary
from scanner.db import session_factory
from scanner.maintenance import cleanup
from scanner.models import CardPrice, InventoryLot, Job, Observation, Scan, User, now
from scanner.worker import process_job


@pytest.mark.parametrize("game", ["mtg", "pokemon", "yugioh"])
def test_price_only_is_read_only_even_for_strong_matches(
    games_db, catalog, clients, monkeypatch, game
):
    owner, user_id = clients(scan_cards_used=99)
    other, _ = clients()
    ids = catalog if game == "mtg" else [str(value) for value in seed(game)]
    with session_factory()() as db, db.begin():
        db.get(User, user_id).preferred_price_source = "cardkingdom"
        if game == "mtg":
            for provider, finish, amount in [
                ("cardkingdom", "nonfoil", 2),
                ("cardkingdom", "foil", 11),
                ("tcgplayer", "nonfoil", 9),
            ]:
                db.add(
                    CardPrice(
                        printing_id=uuid.UUID(ids[0]),
                        provider=provider,
                        finish=finish,
                        amount=amount,
                    )
                )

    def recognize(*args, **kwargs):
        assert kwargs.get("game", "mtg") == game
        return result(ids[0])

    monkeypatch.setattr(recognition, "recognize", recognize)
    # Two outlines in the frame, but each price check can charge for at most one.
    photo = geometry_photo()
    request_key = uuid.uuid4().hex
    options = {"key": request_key, "game": game, "price_only": True, "add_to_collection": False}
    scan_id = upload(owner, photo, **options)
    path = f"/api/v1/scans/{scan_id}"
    assert owner.get("/api/v1/scans").json()["items"] == []
    assert owner.get(path + "/prices").status_code == 404
    assert create(owner, photo, key=request_key, game=game).status_code == 409
    job = accept(owner, scan_id)["job_id"]
    assert owner.get(path + "/prices").json()["state"] == "QUEUED"
    process_job(job)
    process_job(job)
    process_job(job)
    assert accept(owner, scan_id)["job_id"] == job
    receipt = create(owner, photo, **options)
    assert receipt.status_code == 200
    assert receipt.json()["price_only"] and not receipt.json()["add_to_collection"]
    data = owner.get(path + "/prices").json()
    assert data["state"] == "PHOTO_READY" and data["game"] == game
    assert not data["close_match"]
    (top,) = data["candidates"]
    assert top["printing"]["id"] == ids[0] and top["match_score"] == 0.99
    assert other.get(path + "/prices").status_code == 404
    assert other.get(data["crop_url"]).status_code == 404
    assert owner.get(data["crop_url"]).status_code == 200
    manual = owner.get(path + "/prices", params={"printing_id": ids[1]}).json()["candidates"][0]
    assert manual["printing"]["id"] == ids[1] and manual["match_score"] is None
    if game == "mtg":
        assert data["provider"] == "cardkingdom"
        assert top["prices"] == {"nonfoil": "2.0000", "foil": "11.0000"}
        assert manual["prices"] == {}
    else:
        assert data["provider"] == "tcgplayer"
        assert top["prices"] == {"nonfoil" if game == "pokemon" else "foil": "1.5000"}
        assert manual["prices"] == {"foil": "2.5000"}
        assert owner.get(path + "/prices", params={"printing_id": catalog[0]}).status_code == 404
    assert owner.get(path + "/prices").json()["candidates"] == [top]
    assert owner.get(path + "/observations").status_code == 404
    assert receipt.json()["summary"] is None and receipt.json()["preview_cards"] == []
    with session_factory()() as db:
        row = db.scalars(select(Observation).where(Observation.scan_id == uuid.UUID(scan_id))).one()
        assert row.confirmed_printing_id is None
        rows = [{"id": str(row.id), "version": row.version}]
    assert approve(owner, scan_id, rows, ids[0]).status_code == 409
    assert (
        owner.post(
            path + "/observations/" + rows[0]["id"] + "/decision",
            headers=key(),
            json={"action": "add", "printing_id": ids[0], "expected_version": rows[0]["version"]},
        ).status_code
        == 409
    )
    assert owner.get("/api/v1/scans").json() == {
        "items": [],
        "next_offset": None,
        "review_count": 0,
    }
    assert owner.get("/api/v1/collection").json()["copies"] == 0
    account = owner.get("/api/auth/session").json()
    assert account["collection_games"] == [] and account["scan_cards_used"] == 100
    assert create(owner, photo, price_only=True).status_code == 403
    with session_factory()() as db:
        assert account_summary(db, db.get(User, user_id))["saved_batches"] == 0
        assert not db.scalar(select(InventoryLot.id).where(InventoryLot.owner_id == user_id))


def test_tied_versions_are_priced_separately(games_db, clients, monkeypatch):
    owner, _ = clients()
    first, second = map(str, seed("pokemon"))
    match = result(first)
    match["candidates"].extend(result(second)["candidates"])
    monkeypatch.setattr(recognition, "recognize", lambda *a, **kw: match)
    scan_id = upload(owner, geometry_photo(), price_only=True, game="pokemon")
    job = accept(owner, scan_id)["job_id"]
    process_job(job)
    process_job(job)
    data = owner.get(f"/api/v1/scans/{scan_id}/prices").json()
    assert data["close_match"]
    assert [(item["printing"]["variant"], item["prices"]) for item in data["candidates"]] == [
        ("Normal", {"nonfoil": "1.5000"}),
        ("Reverse Holofoil", {"foil": "2.5000"}),
    ]


def test_no_detected_card_still_allows_lookup_without_using_allowance(clients, photo, catalog):
    owner, _ = clients()
    scan_id = upload(owner, photo, price_only=True)
    process_job(accept(owner, scan_id)["job_id"])
    path = f"/api/v1/scans/{scan_id}/prices"
    data = owner.get(path).json()
    assert data["state"] == "PHOTO_READY" and data["candidates"] == []
    assert data["crop_url"] is None
    choice = owner.get(path, params={"printing_id": catalog[0]}).json()["candidates"]
    assert choice[0]["printing"]["id"] == catalog[0]
    assert owner.get("/api/auth/session").json()["scan_cards_used"] == 0


def test_no_match_deck_isolation_duplicate_and_expiry(clients, catalog, monkeypatch):
    owner, _ = clients(role="member")
    target = deck(owner)
    photo = geometry_photo()
    for option in (
        {"add_to_collection": True},
        {"target_deck_id": target["id"]},
        {"copy_limit": 2},
        {"capture_layout": "card-sheet-v1"},
        {"scan_binder": "Binder"},
        {"foil_count": 0},
        {"foil_count": 1},
    ):
        assert create(owner, photo, price_only=True, **option).status_code == 422
    monkeypatch.setattr(
        recognition, "recognize", lambda *a, **kw: {"status": "NO_MATCH", "candidates": []}
    )
    token = uuid.uuid4().hex
    scan_id = upload(owner, photo, key=token, price_only=True)
    path = f"/api/v1/scans/{scan_id}/prices"
    job = accept(owner, scan_id)["job_id"]
    process_job(job)
    process_job(job)
    assert owner.get(path).json()["candidates"] == []
    assert (
        owner.get(path, params={"printing_id": catalog[0]}).json()["candidates"][0]["printing"][
            "id"
        ]
        == catalog[0]
    )
    assert (
        owner.get(
            "/api/v1/deck-scans/batches", params={"deck_id": target["id"], "linked_only": False}
        ).json()["items"]
        == []
    )
    assert (
        owner.post(
            "/api/v1/deck-scans/preview",
            headers=key(),
            json={"deck_id": target["id"], "scan_ids": [scan_id]},
        ).status_code
        == 404
    )
    normal = upload(owner, photo)
    assert owner.get(f"/api/v1/scans/{normal}").json()["duplicate_scan_id"] is None
    with session_factory()() as db, db.begin():
        check = db.get(Scan, uuid.UUID(scan_id))
        assert check.expires_at - now() <= timedelta(hours=1)
        check.expires_at = now() - timedelta(minutes=1)
    assert owner.get(path).status_code == 410
    cleanup()
    assert owner.get(path).status_code == 410
    assert create(owner, photo, key=token, price_only=True).status_code == 410
    with session_factory()() as db:
        assert not db.get(Job, uuid.UUID(job))
        assert not db.scalar(
            select(Observation.id).where(Observation.scan_id == uuid.UUID(scan_id))
        )
        assert db.get(Scan, uuid.UUID(normal)).source_key
