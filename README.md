# Financat e mia

Financat e mia is an Android-first progressive web app for personal and household finance. The interface is in Albanian and uses EUR. The static application uses HTML, CSS, JavaScript ES modules, IndexedDB, Web Crypto, and a service worker. It has no runtime dependencies.

## Phase 4

Create cash and bank accounts, or link a debit card to an existing bank account. A linked card has the bank account's balance and keeps its own activity history. Its balance is counted once in the overall total. Transfers between a bank account and one of its linked cards are rejected because both represent the same funds. A linked card has no opening balance of its own. Set an opening balance when creating a cash or bank account.

Record income, expenses and account transfers from the quick-action sheet. Optional transfer fees are separate expenses that follow edits, deletion and undo of the transfer in the same encrypted commit. The Home and Reports screens share monthly ledger totals. Current cash and monthly net income are displayed separately. Savings goals reserve money inside an existing cash or bank account. The Home screen shows both allocated savings and remaining spending money. Principal borrowed, lent, repaid or recovered affects cash and debt balances. Interest and fees are separate ordinary ledger entries and can affect monthly reports and budgets.

Budgets support a single overall cap and separate category caps. The overall usage is calculated directly from monthly expenses. Copying a month fills missing caps in the next month and preserves limits already set there. Categories can be archived and restored in Settings. Historical transactions retain their category links.

Recurring income and expense rules run after unlock and after creating or resuming a rule. The app handles up to 64 due occurrences in one encrypted commit and offers a continuation in the recurring rules screen when more are due. A paused rule retains its next date. Resumption can catch up missed dates. An edited template applies from its next unprocessed date. The original day anchors monthly and yearly rules, so short months clamp to their last day and leap-day rules return to February 29 in leap years. Local calendar dates determine which occurrences are due. Clock or time-zone changes can shift that cutoff, while posted and deleted occurrence IDs remain stable. Rules that cannot post because of archived references or insufficient unallocated cash keep their scheduled date and are flagged for review.

The Reports tab shows cash and debt positions as of the selected end date. Income, expenses, and savings movements cover the selected interval. This Month and This Year are through today. Last Three Months includes the current partial month and the two preceding months. Previous Month uses the full month. Custom intervals include both endpoints and compare with the same number of immediately preceding days. Partial calendar comparisons align by day and clamp to the end of shorter months.

Transaction search is local and ignores case and accents. Search by text or enter an exact amount in euros. Applied filters are encrypted in the vault and persist after a restart. Search text stays in the unlocked session and clears on lock. Filtered income, expenses, and net cover every matching row. The visible list shows 40 rows per page.

## Run locally

Serve the repository over a trustworthy origin such as localhost for development or HTTPS on another device. Node 24 can run the included dependency-free development server.

```sh
node tests/serve.mjs
```

Open `http://127.0.0.1:8080/`. To simulate a GitHub Pages repository path, run `node tests/serve.mjs 8080 /Shpenzimet-App/` and open the corresponding subpath. For static hosting, publish the app files at the desired path and omit the development test directory from the serving directory when practical.

## Test

```sh
node --test tests/domain.test.mjs tests/ledger.test.mjs tests/planning.test.mjs tests/reporting.test.mjs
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

## How storage works

The current encrypted snapshot authenticates unlock and contains settings and prepared financial collections. A successful AES-GCM authentication and schema validation serve as the credential verifier. The repository holds one ciphertext record. Encrypted changes commit atomically after a vault-ID and revision check. The browser can see the credential mode, encryption metadata, ciphertext size, and the failed-attempt counter and deadline. These fields are technical only. IndexedDB schema version 2 adds the attempt-state store while preserving the v1 vault store.

A 12-character minimum applies to new passphrases, and a long, multiword passphrase is recommended. PBKDF2-HMAC-SHA256 uses 600,000 iterations and a fresh 128-bit salt per vault. AES-256-GCM uses a fresh random 96-bit IV and a 128-bit authentication tag per write. Associated data binds the local record purpose, ID, format version, vault ID, revision, credential mode and KDF parameters. The key is non-extractable and is held for the unlocked session. Browser memory is managed by the runtime, so releasing application references cannot guarantee physical erasure.

After five unsuccessful attempts, the application starts a five-second delay, doubling it on further failures up to five minutes. This protects the app's interactive unlock screen. Copies of the encrypted vault can be tested offline, and a short PIN has limited resistance to that attack. The protection also depends on the device, browser, served code and operating system. Web storage can be cleared or evicted, and different origins use different storage. Phase 4 has no backup or credential recovery. Use fictional data during this phase. HTTPS and safe origin isolation are important for a public installation. GitHub Pages permits a meta CSP, while framing and worker-response policy require control of HTTP headers.

## Offline releases

The service worker caches an allowlist of app assets only. When changing any cached asset in a later release, increment the cache version in `sw.js` and keep its file list current. The installed shell continues using its complete cache when an update fails to install. A waiting update activates when the previous clients close or through the app's update action. Public deployment is a separate approval step.
