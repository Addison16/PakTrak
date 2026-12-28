"""Continuous camera scanning sends card sheets: one card per tile on grey.

Original synthetic cards and tables; no private uploads or catalog images.
"""

import io
import uuid

import cv2
import numpy as np
import pytest
from conftest import accept, create
from PIL import Image
from sqlalchemy import select

from scanner import detection
from scanner.db import session_factory
from scanner.models import Observation, Scan
from scanner.worker import process_job

TW, TH, GAP = detection.SHEET_TILE_WIDTH, detection.SHEET_TILE_HEIGHT, detection.SHEET_GAP


def table(kind, rng):
    surface = np.zeros((TH, TW, 3), np.uint8)
    if kind == "stripes":
        # Even, straight grain: with the tile's edge it can outline card-shaped
        # strips, which is why each tile is searched on its own.
        surface[:] = (122, 90, 60)
        for y in range(0, TH, 37):
            surface[y : y + 9] = (110, 80, 52)
    elif kind == "grid":
        surface[:] = (40, 70, 50)
        for step in range(0, max(TH, TW), 120):
            surface[step : step + 3] = (200, 200, 200)
            surface[:, step : step + 3] = (200, 200, 200)
    elif kind == "dark":
        surface[:] = (10, 10, 10)
    else:
        surface[:] = (150, 105, 60)
        surface[:] = (surface + rng.normal(0, 18, surface.shape)).clip(0, 255)
    return surface


def card_tile(kind, rng):
    surface = table(kind, rng)
    height = int(TH * detection.SHEET_OUTLINE_HEIGHT)
    width = int(height * 63 / 88)
    face = np.zeros((height, width, 3), np.uint8)
    border = int(height * 0.035)
    face[border:-border, border:-border] = rng.integers(60, 220, 3)
    face[int(height * 0.11) : int(height * 0.55), int(width * 0.08) : int(width * 0.92)] = (
        rng.integers(0, 255, 3)
    )
    face[int(height * 0.6) : int(height * 0.9), int(width * 0.08) : int(width * 0.92)] = (
        230,
        225,
        210,
    )

    # Held a little off-center and tilted, as a hand would.
    def jitter():
        return rng.uniform(-35, 35)

    cx, cy = TW / 2 + jitter(), TH / 2 + jitter()
    corners = np.float32(
        [
            [cx - width / 2 + jitter(), cy - height / 2 + jitter()],
            [cx + width / 2 + jitter(), cy - height / 2 + jitter()],
            [cx + width / 2 + jitter(), cy + height / 2 + jitter()],
            [cx - width / 2 + jitter(), cy + height / 2 + jitter()],
        ]
    )
    transform = cv2.getPerspectiveTransform(
        np.float32([[0, 0], [width, 0], [width, height], [0, height]]), corners
    )
    warped = cv2.warpPerspective(face, transform, (TW, TH))
    mask = cv2.warpPerspective(np.ones((height, width), np.uint8), transform, (TW, TH))
    surface[mask > 0] = warped[mask > 0]
    return surface, corners


def sheet(kinds, cards, seed=0):
    rng = np.random.default_rng(seed)
    image = np.full((detection.SHEET_HEIGHT, detection.SHEET_WIDTH, 3), 128, np.uint8)
    truth = []
    for index in range(cards):
        row, column = divmod(index, detection.SHEET_COLUMNS)
        x, y = GAP + column * (TW + GAP), GAP + row * (TH + GAP)
        tile, corners = card_tile(kinds[index % len(kinds)], rng)
        image[y : y + TH, x : x + TW] = tile
        truth.append((corners + [x, y]) / [detection.SHEET_WIDTH, detection.SHEET_HEIGHT])
    output = io.BytesIO()
    Image.fromarray(image).save(output, "JPEG", quality=90)
    return output.getvalue(), truth


def iou(first, second):
    a, b = detection.ordered(first) * 4096, detection.ordered(second) * 4096
    shared = cv2.intersectConvexConvex(a, b)[0]
    return shared / (cv2.contourArea(a) + cv2.contourArea(b) - shared)


@pytest.mark.parametrize(
    ("kinds", "cards"),
    [(["stripes"], 12), (["wood", "grid", "stripes", "dark"], 12), (["wood"], 5)],
)
def test_sheet_finds_one_card_per_filled_tile_in_order(kinds, cards):
    photo, truth = sheet(kinds, cards)
    regions = detection.detect_sheet_regions(photo)
    assert len(regions) == cards
    for region, expected in zip(regions, truth, strict=True):
        assert iou(region["polygon"], expected) > 0.9
        assert Image.open(io.BytesIO(region["crop"])).size == (600, 840)


def test_card_without_visible_edges_uses_the_outline():
    image = np.full((detection.SHEET_HEIGHT, detection.SHEET_WIDTH, 3), 128, np.uint8)
    # A flat tile with nothing card-shaped in it, but not the empty background.
    image[GAP : GAP + TH, GAP : GAP + TW] = (30, 30, 30)
    image[GAP + 300 : GAP + 500, GAP + 300 : GAP + 500] = (200, 40, 40)
    output = io.BytesIO()
    Image.fromarray(image).save(output, "JPEG", quality=90)
    regions = detection.detect_sheet_regions(output.getvalue())
    assert len(regions) == 1
    x0, y0, x1, y1 = detection.sheet_outline()
    points = np.array(regions[0]["polygon"]) * [detection.SHEET_WIDTH, detection.SHEET_HEIGHT]
    assert points.min(axis=0) == pytest.approx([GAP + x0 * TW, GAP + y0 * TH], abs=2)
    assert points.max(axis=0) == pytest.approx([GAP + x1 * TW, GAP + y1 * TH], abs=2)


def test_other_shapes_fall_back_to_normal_detection(monkeypatch):
    calls = []
    monkeypatch.setattr(detection, "detect_regions", lambda data: calls.append(data) or [])
    output = io.BytesIO()
    Image.new("RGB", (1200, 900), (128, 128, 128)).save(output, "JPEG")
    assert detection.detect_sheet_regions(output.getvalue()) == []
    assert len(calls) == 1


def test_sheet_upload_is_scanned_per_tile(clients):
    client, _ = clients()
    photo, _ = sheet(["stripes"], 6, seed=4)
    response = create(client, photo, capture_layout="card-sheet-v1")
    assert response.status_code == 201, response.text
    scan_id = response.json()["id"]
    assert (
        client.put(
            f"/api/v1/scans/{scan_id}/upload",
            content=photo,
            headers={"Content-Type": "image/jpeg"},
        ).status_code
        == 200
    )
    process_job(accept(client, scan_id)["job_id"])
    with session_factory()() as db:
        scan = db.get(Scan, uuid.UUID(scan_id))
        assert scan.capture_layout == "card-sheet-v1"
        rows = db.scalars(
            select(Observation)
            .where(Observation.scan_id == scan.id)
            .order_by(Observation.region_index)
        ).all()
        assert len(rows) == 6
        centers = [np.mean(row.polygon, axis=0) for row in rows]
        # Left to right, then the next row: the order the cards were captured.
        assert [round(float(x), 1) for x, _ in centers] == [0.1, 0.4, 0.6, 0.9, 0.1, 0.4]


def test_unknown_layout_is_rejected(clients, photo):
    client, _ = clients()
    assert create(client, photo, capture_layout="card-sheet-v9").status_code == 422


@pytest.mark.parametrize("count", [1, 3, 12])
def test_guide_is_the_crop_even_on_a_busy_or_flat_tile(monkeypatch, count):
    photo, _ = sheet(["grid", "dark", "stripes"], 12)
    with Image.open(io.BytesIO(photo)) as source:
        image = source.copy()
    # No contrast at all in the first captured tile. An unused tile can have noise.
    image.paste((128, 128, 128), (GAP, GAP, GAP + TW, GAP + TH))
    out = io.BytesIO()
    image.save(out, "JPEG")
    monkeypatch.setattr(detection, "card_candidates", lambda *_: pytest.fail("Redetected edges"))
    regions = detection.detect_sheet_regions(out.getvalue(), count)
    assert len(regions) == count
    for index, region in enumerate(regions):
        row, column = divmod(index, 4)
        center = np.array([GAP + column * (TW + GAP) + TW / 2, GAP + row * (TH + GAP) + TH / 2])
        half = TH * 0.76 / 2
        actual = np.array(region["polygon"]) * [image.width, image.height]
        assert actual[0] == pytest.approx(center - [half * 63 / 88, half], abs=0.01)
        assert actual[2] == pytest.approx(center + [half * 63 / 88, half], abs=0.01)


def test_guide_upload_count_and_legacy_hash(clients, photo):
    client, _ = clients()
    assert create(client, photo, sheet_cards=3).status_code == 422
    for n in [0, 13, False, 1.5]:
        assert (
            create(client, photo, capture_layout="card-sheet-v1", sheet_cards=n).status_code == 422
        )
    key = str(uuid.uuid4())
    first = create(client, photo, key=key, capture_layout="card-sheet-v1")
    assert first.status_code == 201
    assert create(client, photo, key=key, capture_layout="card-sheet-v1").status_code == 200
    assert (
        create(client, photo, key=key, capture_layout="card-sheet-v1", sheet_cards=1).status_code
        == 409
    )
