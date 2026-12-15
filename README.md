# Financat e mia

Financat e mia is a free, Android-first progressive web app for personal and household finances. It uses Albanian and EUR. It runs in the browser with no account, backend, advertisements, or runtime dependencies.

Track income, expenses, transfers, savings, debts, budgets, and recurring transactions. **Cilësimet → Kategoritë** lets you create, rename, customize, archive, and restore income and expense categories. The app keeps historical category links and counts balances shared by a bank account and its linked cards once. Home and monthly reports follow the selected reporting cycle. Budgets follow calendar months.

## Run locally

Use Node.js 24 or newer to start the dependency-free development server.

```sh
node tests/serve.mjs
```

Open `http://127.0.0.1:8080/`. To test a repository subpath locally, run `node tests/serve.mjs 8080 /Shpenzimet-App/` and open `http://127.0.0.1:8080/Shpenzimet-App/`. Use localhost for desktop testing and an HTTPS origin for installation on another device.

## Test

```sh
node --test tests/*.test.mjs
node tests/chromium.mjs "<path-to-installed-Chromium>"
node tests/chromium.mjs "<path-to-installed-Chromium>" /
```

The Chromium suite uses isolated profiles, a loopback server, and fictional data. It exercises ledger reconciliation, revisions, restore, responsive layouts, installability, update guards, offline use, and a 10,000-entry fixture. Screenshots and test downloads go in the ignored `test-results/` directory.

## Install and use offline on Android

1. Open the HTTPS app link in Chrome and create a vault. Under **Cilësimet**, wait for **Gati për përdorim pa internet**.
2. Use **Instalo aplikacionin** when offered, or open Chrome’s **⋮** menu and choose **Install and create shortcut → Install**. [Chrome installation instructions](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid&hl=en)
3. Open the home-screen icon, enable airplane mode, and relaunch. Unlock, enter a fictional transaction, and relaunch again to confirm it persists. On a physical device, also check the launcher icon, TalkBack, and backup downloads and file selection.

Use **Përditëso** when an update is offered. Finish active edits and close other app windows before updating. The worker caches static app files and keeps IndexedDB intact. When maintaining the source, increment the release in `sw.js` whenever a precached asset changes.

## Back up and restore

- In **Cilësimet → Kopjet rezervë**, prepare and download the encrypted JSON backup. Use an independent backup passphrase and keep it separate from the file. The app shows a reminder after 30 calendar days. The browser can detect a download request, while retaining the file is up to you.
- Choose **Rikthe të dhënat nga kopja** during first-time setup or from unlocked Settings. Select the file, verify its password, and confirm the replacement. Set the restored vault’s local password or PIN. Restoring replaces the entire snapshot, including settings.
- **Eksporto CSV për Excel** saves plaintext. Keep it private. To import into Excel, choose **Data → From Text/CSV**, UTF-8, and a semicolon as the separator if needed. Exports use Albanian headings, decimal commas and ISO dates. Formula-like text receives a visible prefix. [Microsoft CSV import guidance](https://support.microsoft.com/en-us/excel/get-started/import-or-export-text-txt-or-csv-files) · [OWASP CSV injection guidance](https://owasp.org/www-community/attacks/CSV_Injection)

## Security and storage limits

The app encrypts the vault in local IndexedDB with AES-256-GCM and PBKDF2-SHA256. Settings and financial entries are part of the encrypted snapshot. The key is kept in memory while unlocked. Backups and CSV exports are written to local downloads. There is no app service that receives the vault, backups, or transactions.

Use a strong passphrase. A six-digit PIN is easier to guess against a copied vault. The interactive cooldown only applies inside the app. A compromised device, browser extension, or served app code can still access unlocked data. Settings can request persistent storage to reduce automatic eviction. Site-data clearing, device loss, or a move to a different origin can leave the local vault inaccessible. Use an encrypted backup to move it. [Persistent storage documentation](https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/persist)

## Publish on free GitHub Pages

1. Review tracked and staged files before pushing. Keep real financial data, exports, backups, and credentials outside the repository. Review commit emails before making history public. A GitHub noreply address applies to future commits when configured in Git. [GitHub commit email settings](https://docs.github.com/en/account-and-profile/how-tos/email-preferences/setting-your-commit-email-address)
2. In the public repository, open **Settings → Pages**, select **Deploy from a branch**, and choose **main → /(root)**. The included `.nojekyll` publishes the static files directly. [GitHub Pages publishing instructions](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
3. Enable **Enforce HTTPS**, open the Pages URL with its trailing slash, and complete the Android checks above before sharing it. [GitHub Pages HTTPS settings](https://docs.github.com/en/pages/getting-started-with-github-pages/securing-your-github-pages-site-with-https)

The Pages link is public. Each visitor starts with their own local vault. GitHub Pages can log visits, and repositories sharing the same host also share an origin-level security boundary. The app namespaces its database and cache by path. Changing the path or origin requires backup and restore to move the vault. A dedicated origin gives the app a separate browser security boundary.
