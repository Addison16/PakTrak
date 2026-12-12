import { expect, test, type Page } from "@playwright/test";
import { fixture } from "./deck-fixture";

async function openHeld(page: Page, deckId = "saved-deck") {
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "no-preference" });
  await fixture(page, deckId === "partners");
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(`**/api/v1/decks/${deckId}`, async route => { await gate; await route.fallback().catch(() => {}); });
  await page.locator(`.deck-box-button[data-deck-id="${deckId}"]`).click();
  const opening = page.locator(".deck-opening");
  await expect(opening).toBeVisible();
  await opening.evaluate(root => {
    for (const animation of root.getAnimations({ subtree: true })) {
      animation.pause();
      if (animation.id !== "deck-lid-hinge") animation.currentTime = Number(animation.effect!.getTiming().delay) + Number(animation.effect!.getTiming().duration);
    }
  });
  return { opening, release };
}

async function pixels(page: Page, points: { x: number; y: number }[]) {
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const raster = await page.screenshot();
  return page.evaluate(async ({ raster, points }) => {
    const image = new Image(); image.src = raster; await image.decode();
    const canvas = document.createElement("canvas"); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d")!; context.drawImage(image, 0, 0);
    return points.map(point => [...context.getImageData(Math.floor(point.x), Math.floor(point.y), 1, 1).data]);
  }, { raster: `data:image/png;base64,${raster.toString("base64")}`, points });
}

for (const width of [390, 1280]) {
  test(`slim fitted lids leave the commander prominent on the front at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await fixture(page, true);
    await page.mouse.move(1, 1);
    for (const id of ["saved-deck", "red-deck"]) {
      const box = page.locator(`.deck-box-button[data-deck-id="${id}"]`);
      await expect(box).toBeVisible();
      const front = await box.locator(".deck-box-front").boundingBox();
      const cap = await box.locator(".deck-box-cap-front").boundingBox();
      const cover = await box.locator(".deck-box-cover").boundingBox();
      if (!front || !cap || !cover) throw new Error("Case surfaces did not render");
      expect(cap.height, "the closed lid must not dominate the front face").toBeLessThan(front.height * .08);
      expect(front.height / front.width, "compact case proportions").toBeLessThan(1.5);
      expect(cover.height, "the commander display stays prominent").toBeGreaterThan(front.height * .6);
      expect(cover.width).toBeGreaterThan(front.width * .8);
    }
    const commander = page.locator('.deck-box-button[data-deck-id="saved-deck"]');
    await expect(commander).toHaveAccessibleName(/Commander: Fixture Card 2/);
    await expect(commander.locator('.deck-box-front .deck-box-image[title="Fixture Card 2"] img')).toHaveAttribute("src", "/api/v1/card-images/deck-card-1/0/art");
    const partners = page.locator('.deck-box-button[data-deck-id="partners"]');
    await expect(partners.locator(".deck-box-front .deck-box-image")).toHaveCount(2);
  });

  test(`cards emerge above the rim and cannot paint through the front wall at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const { opening, release } = await openHeld(page);
    try {
      const flight = opening.locator(".deck-opening-card").first();
      await opening.locator(".deck-opening-card").evaluateAll(elements => elements.forEach(element => { (element as HTMLElement).style.visibility = "hidden"; }));
      await flight.evaluate(element => {
        const motion = element.getAnimations().find(animation => animation.effect instanceof KeyframeEffect && animation.effect.getKeyframes().some(frame => frame.transform !== undefined))!;
        motion.currentTime = Number(motion.effect!.getTiming().delay);
        for (const image of element.querySelectorAll<HTMLElement>("img")) image.remove();
        // Paint both sides to check enclosure regardless of the current face.
        for (const surface of element.querySelectorAll<HTMLElement>(".deck-opening-card-front, .deck-opening-card-back")) surface.style.background = "#ff00ff";
      });
      const rect = await flight.boundingBox();
      if (!rect) throw new Error("Card did not render");
      const samples = [{ x: rect.x + rect.width * .5, y: rect.y + rect.height * .5 }, { x: rect.x + rect.width * .3, y: rect.y + rect.height * .3 }];
      const before = await pixels(page, samples);
      await flight.evaluate(element => { (element as HTMLElement).style.visibility = "visible"; });
      const after = await pixels(page, samples);
      for (let index = 0; index < before.length; index++) {
        expect(Math.max(...after[index].map((value, channel) => Math.abs(value - before[index][channel]))), `card concealed by shell at ${width}px`).toBeLessThanOrEqual(1);
      }
      await flight.evaluate(element => {
        const motion = element.getAnimations().find(animation => animation.effect instanceof KeyframeEffect && animation.effect.getKeyframes().some(frame => frame.transform !== undefined))!;
        const timing = motion.effect!.getTiming();
        motion.currentTime = Number(timing.delay) + Number(timing.duration) * .16;
      });
      const lifted = await flight.boundingBox();
      if (!lifted) throw new Error("Lifted card did not render");
      const [visible] = await pixels(page, [{ x: lifted.x + lifted.width / 2, y: lifted.y + lifted.height / 2 }]);
      expect(visible[0]).toBeGreaterThan(220);
      expect(visible[1]).toBeLessThan(30);
      expect(visible[2]).toBeGreaterThan(220);
    } finally { release(); }
  });

  test(`cap seams stay opaque through a hinged opening with a solid underside at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const { opening, release } = await openHeld(page);
    try {
      await opening.locator(".deck-opening-card").evaluateAll(elements => elements.forEach(element => { (element as HTMLElement).style.visibility = "hidden"; }));
      const lid = opening.locator(".deck-box-lid");
      for (const phase of [0, .25, .55, 1]) {
        const expected = await lid.evaluate((svg, phase) => {
          const animation = svg.getAnimations().find(animation => animation.id === "deck-lid-hinge")!;
          const timing = animation.effect!.getTiming();
          animation.currentTime = Number(timing.delay) + Number(timing.duration) * phase;
          return (animation.effect!.getComputedTiming().progress || 0) * 112;
        }, phase);
        await expect.poll(() => lid.getAttribute("data-hinge-angle").then(value => Number(value))).toBeCloseTo(expected, 1);
        const samples = await lid.evaluate(svg => {
          const edges = new Map<string, { sides: Set<number>; point: { x: number; y: number } }>();
          for (const face of svg.querySelectorAll(".deck-box-cap-face")) {
            const vertices = [...face.getAttribute("d")!.matchAll(/[ML](-?[\d.]+),(-?[\d.]+)/g)].map(match => ({ x: Number(match[1]), y: Number(match[2]) }));
            const centroid = { x: vertices.reduce((sum, p) => sum + p.x, 0) / vertices.length, y: vertices.reduce((sum, p) => sum + p.y, 0) / vertices.length };
            vertices.forEach((a, index) => {
              const b = vertices[(index + 1) % vertices.length];
              const key = [a, b].map(p => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).sort().join("|");
              const edge = edges.get(key) || { sides: new Set<number>(), point: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
              edge.sides.add(Math.sign((b.x - a.x) * (centroid.y - a.y) - (b.y - a.y) * (centroid.x - a.x)));
              edges.set(key, edge);
            });
          }
          // A seam is an edge two faces meet at from opposite sides. Where the
          // projected faces fold onto the same side, the edge is the lid's
          // silhouette with the page behind it, so its pixels blend with the page.
          return [...edges.values()].filter(edge => edge.sides.has(1) && edge.sides.has(-1)).map(edge => {
            const position = new DOMPoint(edge.point.x, edge.point.y).matrixTransform((svg as SVGSVGElement).getScreenCTM()!);
            return { x: position.x / position.w, y: position.y / position.w };
          });
        });
        expect(samples.length).toBeGreaterThan(0);
        samples.push(...await opening.locator(".deck-box-body").first().evaluate(svg => [.28, .6, .87].map(ratio => {
          const y = (svg as SVGSVGElement).viewBox.baseVal.height * ratio;
          const point = new DOMPoint(100, y).matrixTransform((svg as SVGSVGElement).getScreenCTM()!);
          return { x: point.x / point.w, y: point.y / point.w };
        })));
        for (const color of await pixels(page, samples)) {
          expect(Math.max(...color.slice(0, 3)), `sealed cap seam at ${phase}: ${color}`).toBeLessThan(200);
          expect(color[3]).toBe(255);
        }
      }
      const lining = await lid.locator(".deck-box-cap-lining").boundingBox();
      const front = await opening.locator(".deck-box-front").first().boundingBox();
      expect(lining).not.toBeNull();
      expect(lining!.height).toBeGreaterThan(front!.height * .3);
      expect(lining!.y).toBeLessThan(front!.y - front!.height * .25);
    } finally { release(); }
  });
}

for (const [width, height, deckId] of [[390, 844, "partners"], [700, 390, "saved-deck"], [1280, 844, "partners"]] as const) {
  test(`all cards lift through the mouth and stay clear of the case at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const { opening, release } = await openHeld(page, deckId);
    try {
      const result = await opening.evaluate(root => {
        const box = root.querySelector(".deck-opening-box--foreground")!;
        const bounds = box.getBoundingClientRect();
        const front = box.querySelector(".deck-box-front")!.getBoundingClientRect();
        const cards = [...root.querySelectorAll<HTMLElement>(".deck-opening-card")].map(card => ({
          card, motion: card.getAnimations().find(a => a.effect instanceof KeyframeEffect && a.effect.getKeyframes().some(k => k.transform))!,
          cleared: false,
        }));
        const violations = new Set<string>();
        // Sample the interpolated transforms too. A turn can sweep a corner
        // through the rim even if the center of the card is outside the case.
        for (let frame = 0; frame <= 180; frame++) {
          for (const { motion } of cards) {
            const { delay, duration } = motion.effect!.getTiming();
            motion.currentTime = Number(delay) + Number(duration) * frame / 180;
          }
          cards.forEach((item, i) => {
            const rect = item.card.getBoundingClientRect();
            if (rect.bottom <= bounds.top) item.cleared = true;
            else if (item.cleared) {
              if (rect.right > bounds.left && rect.left < bounds.right) violations.add(`card ${i} returned through the box`);
            } else if (rect.left < front.left || rect.right > front.right || rect.bottom > front.bottom) {
              violations.add(`card ${i} escaped the side or bottom`);
            }
          });
        }
        return { violations: [...violations], cleared: cards.filter(c => c.cleared).length };
      });
      expect(result.violations).toEqual([]);
      expect(result.cleared).toBe(deckId === "partners" ? 12 : 6);
    } finally { release(); }
  });
}
