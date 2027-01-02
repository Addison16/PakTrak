# Changelog

## v0.5.1 — Single-card price checks

- **Price check** lets you scan one Magic, Pokémon or Yu-Gi-Oh! card from **Upload** or the menu. Compare prices for different printings and finishes without adding copies, saving a batch or starting a review. [See how it works](docs/SCANNING.md#price-check).
- Back up the data folder before updating. A database migration marks temporary price checks separately. Existing collection and deck scans keep their original behavior.

## v0.5.0 — Pokémon, Yu-Gi-Oh! and continuous scanning

- **Choose a game** before scanning when multiple catalogs are available. PakTrak remembers it on this device, shows it on the camera and searches that catalog. An administrator can download English Pokémon and Yu-Gi-Oh! singles under **Scan game**.
- **Collection tabs are personal.** Adding or scanning a game makes it appear with its own cards, quantities and value. Use **Collection → View → Game tabs** to choose which empty tabs to show. Binders stay shared between games on the same account.
- **Check the version before you approve.** Close matches show the set, rarity, edition or holo treatment and available TCGplayer estimates. Magic decks stay separate.
- **Continuous scan crops to the outline.** Line the card up with the guide. The original margin remains available under **Adjust crop**. Ordinary photos still use edge detection.
- Back up the data folder before upgrading. Existing cards and scans keep their Magic identities. See [card data](docs/CARD_DATA.md) for updates, coverage and rollback.

### Cards first, wider screens

- **Your cards show on the first Collection screen.** Price source, sorting, layout, cards per row, shuffle and saved views now sit behind one **View** button next to **Filters**. Value over time, the collection breakdown and the note on unpriced copies sit behind **Insights** under the total. **Add a card** and **Select cards** share a line with the card count.
- **Desktop uses the whole window.** Collection widens to show more cards per row, and Filters and View open in a column beside the cards. In a batch, the card you're checking stays beside the card list instead of below it. Phones look as before.
- **Batches that need you come first.** The batch list puts batches with cards or foils to check at the top under **Needs review**, on every page, ahead of finished ones.
- **Continuous scan is a full button** beside **Take photo** and **Choose photo**.
- **Searching rules text is faster.** In a test with 24,000 cards, a search like "dragon" went from about 0.2 seconds to under 0.01 in the database.
- **The card back in the animations loads faster.** It is about 220 KB instead of 1.1 MB and looks the same.
- **Back up your data folder before updating.** This update changes the database: it adds a small searchable copy of each card's rules text to the card catalog. That can take a minute or two on a slow disk. Your collection, decks and scans are not changed.

## Smoother reviews and faster searches

- **Go straight from one batch to the next.** When every card in a batch is settled, the bar at the bottom offers **Next batch** and the finished batch shows how many are still waiting. If the foils still need a look, it offers **Check foils** first. You can also skip a batch and come back to it. Back still returns to the list.
- **One bad file no longer stops the rest.** When you choose several photos, files PakTrak can't read or that are too large are set aside and named, and the others upload. If an upload stops partway, PakTrak names the photos that still need sending.
- **Price alerts work for very large collections.** Above roughly 9,000 different cards and finishes, the first price check failed and Home never showed alerts.
- **Finding cards by name is faster**, in the catalog, when correcting a match and in deck tools. In a test copy with 96,000 printings, an exact name went from about 1 second to 0.1.
- **An open Collection screen uses far less data.** It now asks whether anything changed and reloads the cards only when something did.
- **Back up your data folder before updating.** This update changes the database: it adds a small list of alternate names to the card catalog. That can take a minute or two on a slow disk. Your collection, decks and scans are not changed.

## Scanner, collection and deck updates — December 12, 2026

- Close matches and copies above your optional per-printing limit wait for individual review. Choose a storage location before scanning. Compare competing editions side by side.
- Continuous capture shows local and accepted counts. Undo the last tile on an unfinished sheet. Reopen Scan on the same device to recover work for up to seven days. Completed sheets retry transient errors. Sign-out clears local copies.
- The home snapshot shows priced value, recent pulls and how many retained automatic imports now use another printing. Review totals include older pages.
- Choose two, three or four cards per row, enable tilt reflections, record a binder page and pocket, and print private location links. A full offline download now survives ordinary cache cleanup.
- Decks have detailed case trim, a smaller header, ownership progress and a pull checklist grouped by location. Animation follows the device by default. Choose On or Off in Appearance to override it.
- Back up the data folder before upgrading. The database migration adds four optional columns. Existing collection quantities and scan destinations are unchanged.

## Continuous camera scanning — December 5, 2026

- **Scan cards one after another.** In the in-app camera, choose **Continuous** and hold each card inside the outline. PakTrak captures a card as soon as it settles, keeping the sharpest of a few frames, and waits for the next one. It won't take the same card twice in a row, but another copy counts once the outline was emptied in between. **Capture card now** and **Pause** are there when you need them.
- Every 12 cards are sent as one batch while you keep scanning, through the same upload, matching and review as a photo. **Finish and send** sends the rest and opens Batches. Strong matches are added automatically; the rest wait for a quick check.
- The server looks for exactly one card in each spot on these sheets, so table patterns can't be mistaken for cards, and a card whose edges blend into the table still gets read.
- This update changes the database. Back up your data folder before updating.

## Up-to-date building blocks — December 5, 2026

- The photo library PakTrak uses to read your card pictures is updated to a version with 45 security fixes, several of them for damaged or booby-trapped image files. Every other server and app library is brought up to its latest compatible version, along with the bundled sign-in service (a patch update), the base system images and the build tools.
- Nothing looks or works differently, and the database is not changed.

## Plain http:// addresses — November 26, 2026

- **PakTrak opens at a plain http:// address again.** Opened at an address like `http://192.168.1.50:8095`, PakTrak showed a blank page after signing in (and before it), in every browser. Browsers leave out one of the tools PakTrak used to make request IDs on http:// addresses other than localhost, and the app stopped before it drew anything. It now makes them another way that works everywhere. HTTPS addresses are unchanged. The camera and full offline use still need HTTPS.

## Privacy fixes — November 23, 2026

- **Saved prices no longer hint at what other accounts own.** PakTrak saves daily prices only for cards someone on the server owns, wants or has in a deck. A deck's price-jump notes and a card's price chart showed those saved prices to any signed-in account, so an account could tell that somebody else on the server had a card. Each account now sees saved prices only from the day after it had the card itself. On a new card the chart and the jump notes fill in over the following days. For cards in a deck you don't own, the notes restart from the deck's last change.
- **The sign-up form is closed while sign-ups are off.** With **Allow guest signup** turned off, the sign-in service's sign-up form could still be opened directly, and it answers "username already exists", which tells a visitor who has an account. The form now opens only while guest signup is on (or before the first administrator exists); otherwise the visitor is sent back to PakTrak.
- A connected PakTrak server can leave at most 25 friend requests waiting for one person.
- This update changes the database. Back up your data folder before updating.

## Security follow-ups — November 22, 2026

- The sign-in service's administration console is no longer reachable through PakTrak's address. Before, anyone who could open your server could also open its sign-in administration page at `/identity/admin/` and try the `admin` password. PakTrak's own **Menu → Administration** is unchanged. If you ever need the console, set `IDENTITY_ADMIN_CONSOLE=true` for a while (a container variable on Unraid, or in `.env` for Compose).
- Card catalog search needs a signed-in account. Visitors without an account could run the server's heaviest search as often as they liked. Share links still open without an account.
- A stored dark appearance is painted before the app finishes loading, so the page no longer flashes light for a moment on a slow connection.

## Labels in bulk, wishlist prices and shortcuts — November 20, 2026

- **Label many cards at once.** **Collection → Select cards → Organize selected** can now add a label, remove a label, or mark the selected cards as available for trade (or not), alongside moving them and setting their finish. The preview shows exactly which copies will change before anything is saved.
- **Pay up to.** Each card on your wishlist has a **Pay up to** box for the most you'd pay for one copy. When today's price is at or under it, the card says **At your price** and the top of the wishlist counts how many are there. Only you see the amount; friends and share links never do. Clear the box to forget it.
- **For trade across servers.** **Only cards they've marked for trade** now works for friends on a connected PakTrak server too, once both servers run this version. A friend's server that hasn't updated simply doesn't offer the checkbox.
- **Keyboard shortcuts** for a computer: **/** searches the page you're on (or opens your collection's search), **G** then a letter jumps to a page (**C** Collection, **D** Decks, **W** Wishlist, **U** Upload photo, **B** Batches, **S** Set completion, **T** Trade value, **F** Friends), and **?** lists them all. They never fire while you're typing in a box. On a computer the menu has a **Keyboard shortcuts** entry.

## Quality-of-life pass — November 19, 2026

- **Collection → Add a card** adds a card without a photo or an import file. Search for it, pick the printing, then choose its finish, condition, storage location and how many copies. The search clears after each card so the next one can be typed right away, and the storage location is remembered.
- The first card can name a new storage location on the spot, and **New location…** does the same later.
- **What you paid.** Each group of copies can record what you paid per copy, in **Add a card** and under **Manage copies → Edit card details**. Prices that came in with an import file now show too. Next to it PakTrak shows today's price for that finish and how far it is up or down, for example "Paid $2.00 each · now $3.50 (up $1.50)". Clear the box to forget a price.
- **Collection → Collection breakdown** shows where your cards and their value sit: by color, rarity, card type, set or storage location. Below it are your ten most valuable cards (tap one to open it) and, once any copies have a recorded price, what you paid for them next to what they're worth today.
- **Print proxies.** A deck's buy list has a **Print proxies** button that lays out the cards you're missing at real card size, nine to a page with cut lines, ready for your browser's Print. Use them to try a deck before buying; they aren't for sanctioned events.
- **Labels.** Give copies your own labels (for example "Signed" or "Cube") under **Manage copies → Edit card details**, then find them with **Collection → Filters → Label**. Only you see your labels.
- **For trade.** Tick **Available for trade** on copies you'd part with. **Filters → Label → For trade** lists them, and a friend you share your collection with can tick **Only cards they've marked for trade** on your page.
- **Price jumps in decks.** Deck value notes when cards in the deck have jumped over the last month, and the card list marks each one, for example "Up 67% since Oct 21 (was $6.00)". A move counts at 20% and $1 per copy. PakTrak now saves daily prices for deck cards too, so the notes appear for a deck's cards a day or two after updating.
- **ARM64 images.** Releases now also publish images for ARM64 computers (a Raspberry Pi 4 or 5 with a 64-bit system, and other ARM servers), under the same tags. The single-container image is built and started on an ARM machine for every change. If an ARM64 build ever fails, the amd64 images still publish.
- **Share links.** **Share this deck** on a deck, and **Share your wishlist** on the wishlist, make a read-only link for someone without a PakTrak account. Nothing is shared until you create a link. The page shows card names, quantities and pictures only: never your name, notes, prices, storage locations or the rest of your collection. **Turn off link** ends it at once, and a new link gets a new address. The link uses your server's address, so it opens only where your server can be reached.

## Cancel a collection import — October 16, 2026

- Long text and CSV imports no longer stall. Before, a list of card names without set codes could take longer than the server allows for one step; the work was thrown away and started over, and after three tries the import failed with "The server will retry this processing step." The server now saves matched rows as it goes and picks up where it left off, so large lists finish.
- Rows that name a card with several printings and no set are recognized as needing a printing choice much faster.
- **Import / export** shows **Cancel import** while a preview is being prepared. Nothing is added to your collection, the import no longer counts toward the two that can run at once, and you can choose the same file again.
- While copies are being added, **Cancel import** asks first, then stops and removes the copies that import already added. Cards from scans and other imports stay.
- If a step is interrupted and the server is trying again, the import says so.

## Special foil prices after a scan — October 12, 2026

- Approving strong matches or importing selected cards in a batch now keeps the special foil (fracture, galaxy, surge and the rest) you chose in the foil step. Before, those quick approvals saved the regular printing instead, so the card was valued at the regular foil price.

## Foil types — October 10, 2026

- PakTrak now knows the named foil treatments from the card data: etched, galaxy, surge, fracture, textured, gilded, confetti, halo, neon ink, oil slick, double rainbow, raised, ripple, silver, dragonscale, singularity, cosmic, silver scroll, gleaming gold and more. A copy's foil type follows from its printing, so cards you already own pick it up without any changes.
- **Collection → Filters → Foil type** shows only the kinds of foil in your collection, plus **Any foil**. Pick one to see just those cards; it combines with every other filter.
- Cards with a named foil say so wherever a finish appears: the label on the card art in Collection, the price buttons in card details, your copies, the finish menus, and the foil choices after a scan (for example "✓ Selected as galaxy foil").
- When you mark a card as foil after a scan, **Foil type** lists only the foils that card really comes in: regular foil, etched foil where it exists, and its special foil versions from the same set, each with its price. Special foils are usually their own printing with a different collector number, so choosing one switches the copy to that printing and it is valued at that foil's price.

## Animations on for everyone — October 10, 2026

- PakTrak's animations (the falling cards, card flights, the deck box opening and the rest) now play for every account by default, including on phones and computers set to reduce motion, such as an iPhone with **Settings → Accessibility → Motion → Reduce Motion** on.
- **My account → Appearance → Animations** offers **On** (the default), **Auto**, which pauses animations whenever the device asks for less motion, and **Off**. The choice is saved per browser.
- My account's appearance choices are labeled **Light or dark**, **Color theme** and **Animations**, and the price alert checkbox sits neatly beside its words.

## Deck balancing stats — October 10, 2026

- Under the mana curve on a deck, **Land drops** shows how many lands an opening hand averages, how often it has 2 to 4 of them, and a turn-by-turn table for turns 1 to 7: the average mana your lands give you that turn and the chance you've had a land to play every turn so far, both on the play and on the draw.
- **Color balance** compares the colored mana symbols in your spells' costs with the lands and other cards that make each color, and points out a color that's short on sources.
- **Card types** counts creatures, instants, sorceries, artifacts, enchantments, planeswalkers, battles and lands.
- Everything is worked out on your device from the deck itself, so it works offline and updates as you edit.

## Card legality and rulings — October 10, 2026

- Opening a card in your collection or in a deck now lists its format legality and its official rulings right under the card. Legality covers the main paper formats (Standard through Brawl), with banned and restricted marked. Rulings are listed by date; the first three show, and **Show all** opens the rest.
- PakTrak saves the rulings with its daily card catalog update, so viewing a card never asks Scryfall. After updating, rulings appear once that daily update has run. A card you've opened while connected keeps its rulings for offline use.

## Friends page tidy-up — October 9, 2026

- **Menu → Friends** is easier to scan: each friend is one row with their initials, their name and what they share with you, and tapping anywhere on the row opens them. Friend requests show at the top with Accept and Decline, and requests you sent sit quietly under your list.
- Your code and the box for theirs now sit together under **Add a friend**, side by side on wider screens. **Copy code** says "Copied" when it worked.
- **Find a friend** filters the list once you have more than eight friends.
- A friend's page opens with their initials, how long you've been friends and what they share. **Remove** moved from the list to the bottom of that page, so it can't be tapped by accident while scrolling.

## Friends on other PakTrak servers — October 9, 2026

- Administrators can connect their PakTrak to other PakTrak servers under **Menu → Administration → Other PakTrak servers**. It is off by default, and a connection starts only after the administrators of both servers approve it. **Disconnect** ends it on both sides.
- People on connected servers add each other with a friend code followed by `@` and the server's address, such as `ABCDE-23456@cards.example.net`. Friends on other servers appear in the Friends list with their server's address, and their collection, wishlist and matching cards open like any other friend's.
- Servers sign every request to each other and never list or search each other's accounts. Each person's sharing switches still decide what friends see, and storage locations and notes are never sent. Trade offers stay between people on the same server for now. See [connecting to other PakTrak servers](docs/OPERATIONS.md#connecting-to-other-paktrak-servers).

## Security review — October 8, 2026

- A review of sign-in, sessions, friends, trade offers, imports, backups and the web app found no way for one account to read or change another account's cards. Smaller hardening fixes shipped:
- A card's price history chart now opens only for cards you own or want. Before, any signed-in account could check whether someone else on the server owned a card by asking for its history.
- When a different account signs in on the same phone or computer, the previous account's saved offline copies, queued edits, card pictures, unfinished scan photo and drafts are removed first. Signing out now also removes unfinished deck-import and trade drafts from the device.
- Import column mappings are limited in size, so one account can't fill the database through the import preview.
- Removing copies with a very long request key no longer fails with a server error.

## Automatic backups — October 7, 2026

- The single-container install backs up its databases every day into the `backups` folder of its Data folder. **Menu → Administration → Backups** sets how many to keep (7 by default), turns daily backups off, backs up right away, and downloads, restores or deletes a backup. Only administrators can see them.
- Restoring happens on the next container restart, after PakTrak saves the current data as a new backup.
- To move to another server, put a downloaded backup in a `restore` folder inside the new Data folder and start the container. Accounts, collections, decks and settings come along; see the Unraid guide.

## Offline mode — October 7, 2026

- View your collection, card details, storage locations and decks when the server can't be reached. Everything opened while connected is saved on the device, the whole collection and every deck are saved in the background about once a day, and **Menu → Queued actions → Save collection for offline** saves them now along with card pictures.
- Removing copies, editing a copy's finish, condition or notes, moving copies, new storage locations and deck saves made offline wait in a queue and are sent in order when PakTrak is reachable again. Changes the server turns down stay in the list with the reason.
- The header shows **Offline** and how many changes are waiting. **Menu → Queued actions** lists every waiting change so it can be tracked, retried or removed.
- On an HTTPS address PakTrak also opens with no connection and keeps up to 1,000 card pictures. When the server's address is HTTPS, a plain http:// visit moves to it automatically. See [using PakTrak offline](docs/OFFLINE.md).
- Offline mode also starts when Cloudflare or another proxy in front of PakTrak shows an error page such as Bad gateway, for example while the server restarts after an update. The app opens from its saved copy, shows saved lists and queues edits instead of showing the error page (October 8, 2026).

## Wishlist, friends, trade offers and price history — October 7, 2026

- Add **Menu → Wishlist** with finishes, quantities, prices and store buttons. Add cards by search, a pasted list, a deck's missing cards, a set's missing cards, or the wishlist rows of an imported file.
- Add **Menu → Friends**. People connect only with a private friend code and an accepted request; PakTrak never lists accounts, a wrong code gets the same answer whether or not the account exists, and repeated wrong codes are slowed. Friends can browse each other's collections and wishlists (each can be turned off) and see which of their cards are on the other's wishlist. Storage locations and notes stay private.
- Add **Menu → Trade offers** and a notice at the top of Home when an offer needs you. Send offers from Trade value or a friend's page. Accepting adds the cards you get to a **Trades** binder and removes the cards you give; each person's app updates only their own collection.
- Save daily price history for owned and wanted cards and each collection's daily value. **Collection → Value over time** and card details chart them.
- Card details list the decks using a card and how many copies are free; deck cards note the other decks that use them.
- Scan review notes when you already own a card, and where.
- Decks get a mana curve, sample opening hands with mulligans, and **Export for MTG Arena** / **Export for MTGO**.
- Add **Menu → Set completion** with progress for each set you own cards from, the missing cards and the cost to finish.

## Price alerts — October 7, 2026

- A short banner on Home says when your cards went up or down in price since you last checked. Tapping it opens the full list with each card's old and new price, the change and the percent. "Got it" clears it, and nothing shows when nothing moved.
- Choose the size of change that counts in My account: a percent, a dollar amount or both (both must be met). New accounts start at 20% and $1.00, so cheap cards don't alert over cents. Alerts can be turned off.
- Each account keeps its own settings and the prices it last saw. A card only takes its new price as the starting point once you dismiss its alert, so slow changes still add up to an alert. Switching price source starts fresh, so prices from different stores are never compared.
- Misprints, altered cards and cards with an unknown finish are left out, because their value isn't the market price.
- The banner names the biggest mover and how many others went up or down, with no dollar total, so it can't be mistaken for the whole collection. The list opens with two rows: what the cards on it add up to (every copy), and the whole collection's price change since the previous price update. Copies added or removed don't count toward that change (October 9, 2026).

## Store buttons and referral links — October 7, 2026

- Add **Open in TCGplayer**, **Open in ManaPool** and **Open in Card Kingdom** buttons to a deck's buy list, and the same three for the whole deck under **Export deck list**. TCGplayer and ManaPool open with the list already filled in; Card Kingdom opens its deck builder with the list copied to paste. Very long lists fall back to copy and paste.
- Add optional **Store referral links** to **Menu → Administration**. When an administrator fills one in, every store button and price listing link on that server uses it, and people see a short note that store links include a referral. They're empty by default, so nothing changes until an owner adds their own.

## Faster, more accurate card reading — October 6, 2026

- Read light title text on dark strips (old black frames, showcase and borderless cards) by also reading a dark strip inverted, alongside the usual read. On synthetic light-text titles, correct reads rose from 6 of 10 to 10 of 10.
- When the printed code is unreadable, compare one printing of each artwork of a reprinted name (up to eight) instead of the first few printings by ID, so the printing with matching art can be suggested.
- When the usual title strip gives no confident name, also read strips at the very top of the crop (on a dark table the outline can follow the coloured frame rather than the black border) and, last, gold title bars inverted. On 7 real layout photos (92 detected cards), cards with a name suggestion rose from 68 to 87.
- Also read a slightly wider footer area, so set codes whose first letter sits right at the card edge are read whole. On the same photos, set code and number agreed on 19 cards instead of 7.
- Read both title strips and the printed code in parallel, shortlist fuzzy name search by shared letter pairs, and reuse earlier title searches. On synthetic cards with a 32,000-name catalog, the text stage dropped from about 845 ms to about 397 ms per card on a 4-core machine.
- Keep recently compared catalog artwork features in memory, look up compared printings in one query, and skip rereading an unchanged catalog every five minutes.

## Single-container image — October 6, 2026

- Publish `ghcr.io/addison16/paktrak`, one container with the database, sign-in service, photo storage, app and web server, started in order and stopped cleanly. It keeps everything in one `/data` folder and creates its private passwords on first start.
- Add an Unraid template so PakTrak can be added and updated from Unraid's Docker page, and rewrite the [Unraid guide](docs/UNRAID.md) around it.
- Add `scripts/move-to-single-container.sh`, which copies a Compose installation's database, photos and passwords into the single container's data folder and leaves the old volumes untouched.

## Unraid installs — October 6, 2026

- Add an [Unraid guide](docs/UNRAID.md): install from a downloaded archive, set up and start from the Unraid terminal.
- `sh scripts/update.sh` now works without Git. An installation unpacked from a source archive downloads each release's archive instead of checking out its tag, keeping `.env` and data volumes.
- `sh scripts/setup.sh --allow-http` accepts a plain HTTP home-network address such as `http://192.168.1.50:8095`. Without it, plain HTTP is still limited to `localhost`.

## Simpler interface styling — October 6, 2026

- Remove decorative dots and marks: the dot beside the current menu item, the hook before section labels, the dot in the home banner and the onboarding progress dots (the "1 of 5" step count stays).
- Replace most nested boxes with plain sections divided by rules. Status badges are now plain labels, panels lose their drop shadows, and corners are smaller throughout, including the menu button, filters, dialogs and the menu drawer.
- Notices that need attention (recoveries, password resets, foil cards to mark) keep their tinted background with a side rule.

## Smoother self-hosted updates — October 6, 2026

- Run PakTrak from just `compose.yaml` and `.env`, with no Git checkout or host files mounted. A one-shot `database-setup` service creates missing database roles and databases, the login theme ships in the web image and is copied by a one-shot `identity-theme` service, SeaweedFS reads its S3 keys from `.env`, and bootstrap creates the sign-in realm on fresh installations.
- Keep the site up when Compose recreates the API or identity service on a new IP address: nginx re-resolves them instead of returning 502 errors, and Compose restarts the web service when they are replaced.
- Upgrade existing installations in place with `sh scripts/update.sh` or `sh scripts/start.sh`. Collections, photos, S3 credentials and sign-in accounts are kept; the older `infra/generated/` files are simply no longer needed.
- Back up installations without `infra/generated/`, skip the rebuilt theme volume, and leave completed one-shot containers stopped when resuming after a backup.
## AGPL-3.0 relicense — October 5, 2026

- Relicense original PakTrak code from PolyForm Noncommercial 1.0.0 to the GNU Affero General Public License v3.0 (AGPL-3.0-only). PakTrak is now free and open-source software, and commercial use is permitted under the AGPL's terms.
- Update the notice, README, contribution guide, third-party notices, dependency register and published image license label.

## Container dependency notices — October 4, 2026

- Include the complete React, React DOM and Scheduler MIT licenses and the npm lockfile in the production web image, alongside project notices and bundled font licenses.

## Pull-based Docker releases — October 4, 2026

- Publish tested Linux amd64 backend and web images to GHCR when a GitHub release is published. Version and commit tags include provenance and SBOM attestations; `latest` advances after both stable-release images publish.
- Pull application images in the default Compose setup, with opt-in source builds through `compose.build.yaml` and `sh scripts/start.sh --build`.
- Add `sh scripts/update.sh` to install a matching published source tag and image version while retaining existing credentials, project identifiers and named data volumes.
- Download images before pausing services, stop application processes before migrations, refresh the identity theme, and start the app only after successful bootstrap and API readiness.
- Document installation, updates, release publication and initial public package visibility; include project notices in application images.

## Easier batch review and sleeved-card OCR — October 3, 2026

- Open every batch ready for review. The separate **Edit batch** / **Done editing** mode is gone; older `/edit` batch links open the same batch.
- Put **Approve & import** in the sticky bottom bar between Previous and Next, so approving and moving to the next card is one thumb tap.
- Give crop corners finger-sized handles, keep the grab offset while dragging, and show a magnifier with a crosshair and outline edges on the side away from your finger. Keep the draft notice below the photo so it cannot shift corners mid-drag.
- Read sleeved cards: try lower title strips when the usual position has no confident name, in both orientations, and only flip a card for a plausible upside-down name.
- Count set codes with digits (M15, C18, MH3), tolerate common footer misreads, and suggest printings from a readable set code and collector number when the title is unreadable.
- On 133 previously manual-review crops, correct top printings rose from 66 to 99 (standard) and 73 to 103 (enhanced); 40 now qualify for automatic import with enhanced scanning.

## Deck case edge refinement — October 3, 2026

- Keep the compact proportions and prominent commander artwork while refining the lid, base, and corners.
- Give the front and side walls one continuous beveled base, replace the dark bottom strip with softer material shading, and tighten the contact shadow.
- Soften the lid's upper and lower edges and finger notch while preserving its slim profile and fixed rear hinge.
- Align grain and pointer lighting with the physical front silhouette, keep cap joins opaque, and give artwork a dark backing to prevent pale edge flecks in WebKit.

## Compact deck case redesign — October 3, 2026

- Rebuild deck boxes with compact proportions, beveled corners, solid walls, and a slim fitted lid that opens around a rear hinge.
- Enlarge the commander artwork window while preserving both partner commanders, featured cards, saved finishes, emblems, and mana colors.
- Replace the oversized lid branding, clasp, and stitched trim with a matte surface, narrow seam, recessed artwork frame, and discreet branding.
- Keep card flights behind the enclosure and seal grazing lid edges in WebKit. Preserve the missing-art placeholder when an image fails before the first effects run.
- Add browser regressions for thin lids, prominent commander displays, compact proportions, and initial artwork failures; retain rendered-pixel seam and enclosure checks.

## Realistic deck case construction — October 3, 2026

- Replace the sliding flat lid with a cap that rotates around a fixed rear hinge, including all four exterior walls, recessed lining, and thick edge rims.
- Build the body, lined cavity, and lid from shared projected vertices to seal panel joins and prevent edge gaps. Keep hover motion on one stable painted surface.
- Conceal cards behind the front and side walls until they emerge above the mouth, and give the lid time to clear before launching cards.
- Verify intermediate cap seams, body joins, visible lining, and card enclosure with rendered-pixel regressions in Chromium and WebKit.

## Premium deck cases — October 3, 2026

- Give deck boxes deeper proportions that scale with their size, with extra capacity for commander decks.
- Add framed artwork, padded lids, stitched edges, embossed spines, and brushed metal clasps while retaining saved finishes and emblems.
- Keep the side and top panels painted in WebKit, align the case seams, and soften pointer tilting and lid opening.
- Add a rendered-pixel regression for disappearing side panels and verify deck layouts, customization, opening, landing, cancellation, and reduced motion in Chromium and WebKit.

## Card viewer animation polish — October 2, 2026

- Keep the cached collection artwork visible while its larger image loads and decodes, including when the detail image fails. Reveal the painted viewer before blending away a single front surface and its shadow to prevent the final handoff flash and a mirrored back appearing in WebKit.
- Replace pale card edges with near-black charcoal shading so viewer spins and deck openings avoid bright edge flashes.
- Finish deck openings after their animations complete, with distinct visible landing targets and smooth exits for the remaining cards.
- Give deck cases greater depth, with larger commander cases, and keep artwork corners proportional as cards scale.
- Soften the lift and tilt when opening a card from a deck or collection while retaining the full spin and visible card edges.
- Hide the flight before cancelling its animations so completion, resizing, and navigation cannot flash an unpositioned card across the screen.
- Give late card-detail layout changes time to settle smoothly before revealing the destination artwork.
- Verify card arrivals with 64 Chromium/WebKit checks covering phone and desktop layouts, rendered front artwork during the handoff, delayed and failed images, exact landing, late responses, cleanup, focus, card faces, and reduced motion.

## Source publication checks — October 2, 2026

- Keep unfinished photos recoverable in WebKit private contexts by storing bytes and MIME type, while continuing to read previously saved Blob/File photos.
- Preserve failed banner-artwork fallback even when an image error arrives before the component's effects run.
- Give selected back-facing cards a longer visible pass during deck opening.
- Reject composed and forward archive links that escape a backup restoration destination, while preserving valid links, numeric ownership and permissions.
- Update browser regressions for persistent collection URLs, individual-card lookups and asynchronous recovery saves; verify restored upload bytes, MIME type and size.

## Deck presentation and card motion — October 1, 2026

- Add sculpted deck cases, responsive lighting, commander-led banners, artwork layouts, and named case finishes and emblems.
- Open decks with a card scatter that shows several real Magic card backs clearly before the cards land on their matching gallery positions. Separate surface fades from the 3D rotation to prevent mirrored fronts, while retaining thin card edges.
- Lift cards from their actual deck or collection position into the detail viewer with a 3D spin, accurate landing, and focus restoration. Respect reduced motion and clean up interrupted transitions.
- Show foil and etched treatments for owned finishes without changing card artwork.
- Fix duplicated deck-value panels accumulating during refreshes and stale deck/import responses during navigation.

## Quality of life upgrades — September 30, 2026

- Recover unfinished photos, scan reviews, foil selections, crop corners, decks and deck imports on the same device.
- Keep unrelated scan edits when saving foils; inspect enlarged images and zoomed crops with keyboard precision.
- Filter scan issues without changing physical card numbers; retain printing filters and show artwork in search results.
- Remember and bookmark collection views; organize selected printings together or move part of a copy group while preserving import provenance and undo.
- Open collection card links independently of the current gallery page; edit condition and notes alongside finish.
- Repair deck import quantities and sections inline, preserve reviewed choices when rebuilding previews, and navigate collection import issues directly.
- Compare edited decks with live ownership, recover conflicting edits, undo recent changes, duplicate decks and copy their complete lists.
- Add verified cold backups and restore into fresh projects, with a repeatable database/photo/configuration restore drill.

See [the feature guide](docs/QOL.md) and [backup operations](docs/OPERATIONS.md#upgrades-and-backups).

## Unreleased — September 23, 2026

This update collects the current PakTrak features and fixes. It is a source update, not a claim that physical-device qualification or every release gate is complete. See [validation status](docs/STATUS.md).

### Scanning and review

- Fixed cards with alternate titles, such as Search for the Frozen Esper (Nature's Claim), being absent from manual search and scan suggestions. Shared name matching covers alternate/localized titles and every card face in catalog, collection and import searches; printing choices and scan review show both printed and canonical titles.
- Docker workers process accepted uploads independently of the phone, with durable jobs, retries, progress and recoverable batches.
- JPEG, PNG, WebP, HEIC/HEIF, AVIF, TIFF, BMP and still GIF uploads use server-side decoding. Camera capture saves JPEG by default; primary-photo handling accepts still JPEG/HEIF files with auxiliary images.
- In-app camera selection, device-local camera preference, framing guides, available light/zoom controls, capture review and retakes.
- Improved detection of borderless and adjacent cards, manual missed-card outlines, and crop orientation correction.
- Matches above 88% strength are approved automatically; other suggestions show the likely card and match strength for approval or editing. Review uses bottom Previous/Next controls.
- Foil count and finish selection distinguish chosen foils from remaining nonfoil cards. Card-count and quantity fields can be cleared before entering a new value.
- Batch lists show card previews, processing progress and estimated value. Deletion explains and removes the batch's remaining collection copies.
- Optional administrator-enabled CPU image enhancement helps difficult scans without requiring a GPU.

### Collection and pricing

- Card-art gallery with search, rarity/edition corrections, price filters and sorting, card details, and quantities for duplicates.
- Named binders and boxes connect collection searches to physical storage locations.
- Cached Scryfall metadata/artwork and account-saved pricing choices for TCGplayer, Card Kingdom and ManaPool, with visible missing prices and update status.
- CSV column mapping, CSV/text previews and exports, preserved quantities/finishes, progress estimates and reversible collection imports.
- Collector-number search such as `Plains #287`, with set filters for numbers shared across editions.

### Decks

- Three-column deck-box gallery with deck colors and commander artwork, plus detailed card-image previews.
- CSV/text imports into new or existing decks, including replacement/addition previews and matching to owned editions by card name.
- Owned/missing comparisons, physical storage locations, and missing-card buy lists for TCGplayer, Card Kingdom and ManaPool.
- Commander import ordering, section editing, format legality/construction checks, and token/emblem checklists from the cached catalog.
- Multi-photo scanning into new or existing decks. Deck-only saves are the default; adding the scanned copies to the collection is an explicit option.
- Deck value by selected price source, with duplicate quantities, section subtotals, finish estimates, individual card values and an unpriced breakdown.

### Accounts and navigation

- First-boot administrator creation and an eight-character password minimum.
- Optional guest signup with a lifetime allowance of 100 scanned cards. Approval grants unlimited scanning by default and shows a membership welcome.
- Personal account settings and administrator user management: approval, suspension, sign-out, scan pauses, lifetime caps and temporary password resets.
- PakTrak branding, locally served fonts, light/dark/device appearance settings, a welcome tour, and browser Back/Forward navigation with unsaved-edit protection.
- Added Ocean, Amethyst, Ember and Slate color themes alongside the original Forest palette. Theme previews follow light/dark/device mode; choices apply before rendering, persist in this browser, and sync across app tabs and sign-in pages.
- Dismissible action errors, retry controls, and private administrator error logs with request references.

### Hostname recovery

- Startup binds the installation to its existing identity realm and updates login destinations when `APP_URL` changes.
- Existing account IDs, roles, allowances, preferences and owned data survive address changes; previous application sessions are revoked during a move.
- Unknown realms, conflicting legacy identities and outdated login callbacks cannot silently create replacement guest accounts.
- Before moving an older installation, upgrade once at its existing address. Keep credentials and volumes; follow the [hostname-change instructions](docs/OPERATIONS.md#https-and-access-from-a-phone).

### Validation and scope

- Source publication includes PolyForm Noncommercial 1.0.0, the project notice, third-party notices, contribution/security guidance and issue templates. Private deployment configuration, data and generated artifacts are excluded.
- Latest backend verification: 416 passing tests, including account-preserving origin changes and failure/retry cases.
- Latest origin-recovery browser verification: 20 error-handling cases and two repeated live-sign-in cases across Chromium and WebKit.
- Other features have their own recorded backend/browser evidence in [implementation status](docs/STATUS.md).
- Real-phone qualification, general recognition-accuracy claims, coordinated backup/restore automation and release packaging remain separate work. The project retains its source-available, noncommercial release direction.
