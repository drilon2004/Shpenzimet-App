# Financat e mia

Financat e mia is an Android-first progressive web app for personal and household finance. The interface is in Albanian and uses EUR. The static application uses HTML, CSS, JavaScript ES modules, IndexedDB, Web Crypto, and a service worker. It has no runtime dependencies.

## Phase 6

Create cash and bank accounts, or link a debit card to an existing bank account. A linked card has the bank account's balance and keeps its own activity history. Its balance is counted once in the overall total. Transfers between a bank account and one of its linked cards are rejected because both represent the same funds. A linked card has no opening balance of its own. Set an opening balance when creating a cash or bank account.

Record income, expenses and account transfers from the quick-action sheet. Optional transfer fees are separate expenses that follow edits, deletion and undo of the transfer in the same encrypted commit. The Home and Reports screens share monthly ledger totals. Current cash and monthly net income are displayed separately. Savings goals reserve money inside an existing cash or bank account. The Home screen shows both allocated savings and remaining spending money. Principal borrowed, lent, repaid or recovered affects cash and debt balances. Interest and fees are separate ordinary ledger entries and can affect monthly reports and budgets.

Budgets support a single overall cap and separate category caps. The overall usage is calculated directly from monthly expenses. Copying a month fills missing caps in the next month and preserves limits already set there. Categories can be archived and restored in Settings. Historical transactions retain their category links.

Recurring income and expense rules run after unlock and after creating or resuming a rule. The app handles up to 64 due occurrences in one encrypted commit and offers a continuation in the recurring rules screen when more are due. A paused rule retains its next date. Resumption can catch up missed dates. An edited template applies from its next unprocessed date. The original day anchors monthly and yearly rules, so short months clamp to their last day and leap-day rules return to February 29 in leap years. Local calendar dates determine which occurrences are due. Clock or time-zone changes can shift that cutoff, while posted and deleted occurrence IDs remain stable. Rules that cannot post because of archived references or insufficient unallocated cash keep their scheduled date and are flagged for review.

The Reports tab shows cash and debt positions as of the selected end date. Income, expenses, and savings movements cover the selected interval. This Month and This Year are through today. Last Three Months includes the current partial month and the two preceding months. Previous Month uses the full month. Custom intervals include both endpoints and compare with the same number of immediately preceding days. Partial calendar comparisons align by day and clamp to the end of shorter months.

Transaction search is local and ignores case and accents. Search by text or enter an exact amount in euros. Applied filters are encrypted in the vault and persist after a restart. Search text stays in the unlocked session and clears on lock. Filtered income, expenses, and net cover every matching row. The visible list shows 40 rows per page.

Settings include the theme, idle lock, date display, monthly reporting cycle and vault credential. The reporting cycle can start on days 1–31 and clamps to the last day of a shorter month. Home and the monthly and three-month reports use that cycle. Annual and custom report periods and calendar-month budgets keep their existing boundaries.

The installable app is free and runs locally. It has no subscriptions, ads, paid services, backend, or external runtime dependencies. Android installation and offline readiness are explained during setup and in Settings. Settings also offers a persistent-storage request and reports the browser’s decision.

## Run locally

Serve the repository over a trustworthy origin such as localhost for development or HTTPS on another device. Node 24 can run the included dependency-free development server.

```sh
node tests/serve.mjs
```

Open `http://127.0.0.1:8080/`. To simulate a GitHub Pages repository path, run `node tests/serve.mjs 8080 /Shpenzimet-App/` and open the corresponding subpath. For static hosting, publish the app files at the desired path and omit the development test directory from the serving directory when practical.

## Test

```sh
node --test tests/domain.test.mjs tests/ledger.test.mjs tests/planning.test.mjs tests/reporting.test.mjs tests/privacy.test.mjs
node tests/chromium.mjs "<path-to-installed-Chromium>"
node tests/chromium.mjs "<path-to-installed-Chromium>" /
```

The Chromium tests use a temporary test profile and a loopback server. Screenshots are written to the ignored `test-results/` directory. The test data is fictional. The checks include actual IndexedDB migrations, authenticated encryption, concurrent revisions, persisted delay, responsive navigation, sample contrast pairs and an offline reload.

For manual review on Android, open an authorized HTTPS test origin and complete setup with a fictional passphrase. Confirm that the PIN option explains its weaker protection and that confirmation rejects a mismatch. Visit all five tabs, open the quick-action sheet and dismiss it with Back. Change the theme and set the inactivity timer to one minute. Verify manual lock, automatic lock after idling, and immediate lock on sending the app to the background. On a separate test vault, make five incorrect attempts, reload, and verify that the cooldown is still enforced. Wait for it to end, then unlock. After the settings screen reports offline readiness, install from the browser menu, enable airplane mode and relaunch. Check keyboard access and screen-reader announcements, along with both themes and small-screen scrolling.

### Manual ledger check

1. Create a bank account with opening funds of €1,000, a cash account with €100, and a card linked to that bank account. Confirm the overall balance is €1,100 and period income is zero.
2. Add €42.50 of income to the card and €22.50 of expenses to cash. Transfer €50 from the bank to cash with a €1 fee. The overall balance should be €1,119, period income €42.50, and period expenses €23.50. Check the bank and card histories and the monthly Reports screen.
3. Open the expense, edit it, then delete it and use Undo. Test a zero amount, three decimal places, a future date, and a transfer between the card and its bank account.
4. Lock or close the browser and reopen it offline once the app reports offline readiness. Unlock and verify the same balances and transaction history. Test both themes on mobile. Archive an unused zero-balance account and verify its status under Archived accounts.

### Manual Phase 3 checks

1. Create a savings goal with a €200 target. Allocate €150 from a funded account and release €25. Verify €125 allocated and a corresponding reduction in available funds. Check that an expense consuming those reserved funds is rejected.
2. Record €200 borrowed and €50 lent. Repay €40 of the borrowed principal with a separate €5 fee. Recover €20 of the lent principal. Confirm €160 payable and €30 receivable, with €5 additional expense. Repay the remaining balance and archive the completed debt.
3. Add a custom expense category, record an expense, archive the category, and verify the transaction still displays its category. Restore it from the archived section. Set monthly and category limits, copy them to the next month, and inspect both months.
4. Add a recurring income rule with a start date due today. Confirm one transaction appears and that locking and unlocking again leaves the amount unchanged. Try a monthly rule anchored on the 31st with fictional test data.
5. Check Home, Savings, Debts, Budgets, Categories and recurring rules in both themes. Test Android installation, airplane-mode relaunch and TalkBack on a physical device when available.

### Manual Phase 4 checks

1. In Pasqyra, choose each preset and apply a custom date range. Compare the closing balances and period totals against the ledger. Check a period with no expenses and one with a zero comparison baseline.
2. Use Tab and Enter to select an expense category in the donut legend. Open both chart data tables and verify that their values match the summary and chart. Repeat in light and dark mode and at a narrow viewport.
3. In Transaksionet, search for a note, category, account or amount. Combine type, category, account, date and amount filters. Verify the result count, aggregate totals and page controls. Lock and reopen, then confirm filters persist and reset clears them.

### Manual Phase 6 checks

1. Set a date format and monthly cycle in Settings, then check Home and Reports. Change the vault password or PIN, lock, and verify that the old credential fails and the replacement unlocks the same data.
2. Prepare and download an encrypted JSON backup with its own password. Add a fictional account afterward. Verify that a wrong backup password and cancelling the verified replacement leave the new account intact. Restore with the correct password and a new local credential, then check that the balances match the backup.
3. Open Settings in airplane mode and export CSV with a date range or the current transaction filters. In Excel, choose **Data → From Text/CSV**, UTF-8 and a semicolon if automatic import uses another separator. CSV is plaintext and is not a restore format. [Microsoft CSV import guidance](https://support.microsoft.com/en-us/excel/get-started/import-or-export-text-txt-or-csv-files)
4. On a disposable test vault, confirm the reset and restore the backup from first-launch setup. Check the 30-day in-app reminder on a test vault whose last backup is at least 30 local calendar days old.

## Backup and export format

The JSON backup contains an authenticated, versioned ciphertext envelope. It uses the vault's PBKDF2-SHA256 and AES-256-GCM primitives with fresh salt and IV, a separate authenticated backup purpose and a separate user-selected password. Imports are bounded at 32 MiB. Restore previews the counts, validates the structure, references and financial invariants, and replaces the complete snapshot only after confirmation. Restoring an existing vault starts from unlocked Settings. An empty installation can restore during setup. A restore uses a fresh local vault ID and a newly selected password or PIN.

The in-app reminder starts at vault setup or the first unlock of an older vault, and becomes due 30 local calendar days after that date or the last backup download request. A browser cannot verify that the download was retained. It checks the reminder while the app is open.

CSV files use a UTF-8 BOM, quoted Albanian headings, semicolon delimiters, decimal commas and ISO dates. Amounts are generated from integer cents. Formula-like user text has a visible text prefix before quoting to avoid spreadsheet formula interpretation. The CSV contains posted entries in the chosen scope and excludes deleted rows. [Microsoft UTF-8 CSV guidance](https://support.microsoft.com/en-us/excel/opening-csv-utf-8-files-correctly-in-excel) · [OWASP CSV injection guidance](https://owasp.org/www-community/attacks/CSV_Injection)

## How storage works

The current encrypted snapshot authenticates unlock and contains settings and prepared financial collections. A successful AES-GCM authentication and schema validation serve as the credential verifier. The repository holds one ciphertext record. Encrypted changes commit atomically after a vault-ID and revision check. The browser can see the credential mode, encryption metadata, ciphertext size, and the failed-attempt counter and deadline. These fields are technical only. IndexedDB schema version 2 adds the attempt-state store while preserving the v1 vault store.

A 12-character minimum applies to new passphrases, and a long, multiword passphrase is recommended. PBKDF2-HMAC-SHA256 uses 600,000 iterations and a fresh 128-bit salt per vault. AES-256-GCM uses a fresh random 96-bit IV and a 128-bit authentication tag per write. Associated data binds the local record purpose, ID, format version, vault ID, revision, credential mode and KDF parameters. The key is non-extractable and is held for the unlocked session. Browser memory is managed by the runtime, so releasing application references cannot guarantee physical erasure.

After five unsuccessful attempts, the application starts a five-second delay, doubling it on further failures up to five minutes. This protects the app's interactive unlock screen. Copies of the encrypted vault can be tested offline, and a short PIN has limited resistance to that attack. The protection also depends on the device, browser, served code and operating system. Web storage can be cleared or evicted, and different origins use different storage. An encrypted backup can restore the saved snapshot when its own password is available. Forgotten vault credentials cannot be recovered. Use fictional data during this phase. HTTPS and safe origin isolation are important for a public installation. GitHub Pages permits a meta CSP, while framing and worker-response policy require control of HTTP headers.

## Offline releases

The worker precaches the complete app from an allowlist of static files. It signals offline readiness only after it controls the page and confirms that all assets are cached. A failed release leaves the active release usable. If a cache is incomplete, the worker displays the offline fallback and can rebuild its complete cache when the same release is available online. It never opens IndexedDB, caches vault data, or handles backup files.

Increment the release number in `sw.js` and keep its asset list current whenever a precached file changes. A waiting release activates when the last old client closes or through **Përditëso** from a single open app window. Close dialogs, finish or discard edited report dates, and wait for financial or settings writes to finish. The app keeps the encrypted vault through the reload. The first upgrade from the Phase 4 worker uses the standard close-all-windows flow because the old interface lacks the update handshake.

Persistent browser storage reduces automatic eviction when granted. Users can still clear the site's data, and an origin change does not move data. Cache and IndexedDB names include the application and canonical path. Installations on different GitHub Pages project paths therefore use separate vault names, but apps on the same origin share the browser storage security boundary and quota. A custom domain, changed scheme, or different port has a different origin. A changed repository path uses a different local vault name even on the same origin. Use an encrypted backup to move data to another installation. [MDN persistent storage](https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/persist)

## GitHub Pages compatibility

The root contains `.nojekyll` for direct static serving. A GitHub Free public project site can serve these files under `/<repository>/` over HTTPS. Keep the manifest, service worker and all asset directories together. Use the URL with its trailing slash and keep relative asset paths. GitHub Pages can log visits to the static site. The running app has no service that receives the encrypted vault or its contents. Actual publication requires separate approval. [GitHub Pages documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)

## Manual Phase 5 checks

1. Open the app from an authorized HTTPS test URL in Chrome on Android. Expand the setup guide, create a fictional vault, and wait for **Gati për përdorim pa internet**. Use **Instalo aplikacionin** when offered or install from Chrome’s menu. Confirm the icon under your launcher’s mask and open the app in standalone mode.
2. In Settings, choose **Kërko ruajtje të qëndrueshme** and check the displayed result. Enable airplane mode, fully close and reopen the installed app, then unlock. Create and edit fictional entries, use reports and filters, and check that the next offline launch retains the changes.
3. With a test release waiting, leave a financial dialog or edited custom report dates open. Finish the work, close any other app windows, and select **Përditëso**. After reload, check the existing balances and preferences. Use Chrome DevTools to verify manifest scope, cache entries and the service worker. [Chrome installability checks](https://developer.chrome.com/blog/update-install-criteria)
