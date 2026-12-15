import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

export async function verifyPrivacy({ send, evaluate, go, waitFor, click, chosen, press, closed, title,
  submit, setInput, fill, phrase, assets }) {
  const folder = await mkdtemp(join(resolve(assets), "phase6-"));
  await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: folder });
  await send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await go("settings", "Cilësimet");
  await chosen("Paraqitja e datave", "iso");
  await waitFor(() => evaluate("!document.querySelectorAll('main select')[2].disabled"), "date preference saved");
  await chosen("Dita e fillimit", "15");
  await waitFor(() => evaluate("!document.querySelectorAll('main select')[3].disabled"), "cycle day preference saved");
  await go("reports", "Pasqyra");
  assert(await evaluate("/[0-9]{4}-[0-9]{2}-15/.test(document.querySelector('.report-range').textContent)"));
  await go("settings", "Cilësimet");

  const pageButton = text => evaluate("(() => {const button = [...document.querySelectorAll('main button')].find(row => row.textContent === " +
    JSON.stringify(text) + "); if (!button) throw Error('Missing settings action'); button.click(); })()");
  const error = text => waitFor(() => evaluate("document.querySelector('dialog [role=alert]')?.textContent.includes(" +
    JSON.stringify(text) + ")"), text);
  const chooseMode = mode => evaluate("(() => {const control = document.querySelector('dialog [name=credentialMode]'); control.value = " +
    JSON.stringify(mode) + "; control.dispatchEvent(new Event('change', {bubbles: true})); })()");
  const readDownload = extension => waitFor(async () => {
    const name = (await readdir(folder)).find(name => name.endsWith(extension));
    return name ? join(folder, name) : null;
  }, extension + " download completes");
  const password = "fictional independent backup password";
  const pin = "060781";
  await pageButton("Ndrysho fjalëkalimin ose PIN-in");
  await chooseMode("pin");
  await fill({ currentCredential: "wrong", newCredential: pin, confirmation: pin });
  await press("Ruaj");
  await error("nuk përputhet");
  await fill({ currentCredential: phrase, newCredential: pin, confirmation: pin });
  await press("Ruaj");
  await closed();
  await click(".topbar button");
  await title("Hap kasafortën");
  assert(await evaluate("document.querySelector('[name=credential]').inputMode === 'numeric'"));
  await submit(false);
  await waitFor(() => evaluate("document.querySelector('#credential-error')?.textContent.includes('nuk përputhet')"), "old credential is rejected");
  await evaluate("document.querySelector('[name=credential]').value = " + JSON.stringify(pin) + "; document.querySelector('form').requestSubmit()");
  await title("Cilësimet");

  await pageButton("Përgatit kopje të enkriptuar");
  await fill({ backupPassword: password, backupConfirmation: password });
  await press("Përgatit kopje të enkriptuar");
  await waitFor(() => evaluate("Boolean(document.querySelector('dialog a[download$=\x22.json\x22]'))"), "encrypted download link");
  await click("dialog a[download]");
  const backupPath = await readDownload(".json");
  const backup = await readFile(backupPath, "utf8");
  assert.equal(JSON.parse(backup).format, "financat-e-mia-backup");
  assert(!backup.includes("Banka provë"));
  await waitFor(() => evaluate("document.querySelector('dialog [role=status]')?.textContent.includes('u regjistrua')"), "backup filename requested");
  await press("Mbylle");
  await closed();

  await pageButton("Eksporto CSV për Excel");
  assert(await evaluate("document.querySelector('dialog .warning').textContent.includes('nuk është i enkriptuar')"));
  await press("Përgatit CSV");
  await click("dialog a[download]");
  const csv = await readFile(await readDownload(".csv"), "utf8");
  assert(csv.startsWith('\uFEFF"Data";"Lloji";"Kategoria"'));
  assert.match(csv, /"Arka provë"/);
  await press("Mbylle");
  await closed();

  async function preview(secret) {
    await click("#restore-backup");
    const { root } = await send("DOM.getDocument");
    const { nodeId } = await send("DOM.querySelector", { nodeId: root.nodeId, selector: "#backup-file-picker" });
    await send("DOM.setFileInputFiles", { nodeId, files: [backupPath] });
    await setInput("backupPassword", secret);
    await press("Kontrollo kopjen");
  }
  await go("accounts", "Llogaritë");
  await pageButton("Shto llogari");
  await fill({ name: "Vetëm pas kopjes", opening: "11" });
  await press("Ruaj");
  await closed();
  await go("settings", "Cilësimet");
  await preview("wrong backup password");
  await error("Fjalëkalimi i kopjes");
  await setInput("backupPassword", password);
  await press("Kontrollo kopjen");
  await waitFor(() => evaluate("document.querySelector('dialog')?.textContent.includes('do t’i zëvendësojë')"), "restore replacement confirmation");
  await press("Mbylle");
  await closed();
  await go("accounts", "Llogaritë");
  assert(await evaluate("document.querySelector('main').textContent.includes('Vetëm pas kopjes')"));
  await go("settings", "Cilësimet");
  await preview(password);
  await waitFor(() => evaluate("Boolean(document.querySelector('dialog [name=newCredential]'))"), "restore verified");
  await fill({ newCredential: phrase, confirmation: phrase });
  await press("Zëvendëso të dhënat");
  await title("Hap kasafortën");
  await submit(false);
  await title("Cilësimet");
  await go("accounts", "Llogaritë");
  assert(await evaluate("document.querySelector('main').textContent.includes('Banka provë') && !document.querySelector('main').textContent.includes('Vetëm pas kopjes')"));
  await go("settings", "Cilësimet");
  assert(await evaluate("document.querySelectorAll('main select')[2].value === 'iso' && document.querySelectorAll('main select')[3].value === '15'"));

  await pageButton("Fshi kasafortën");
  await setInput("resetCredential", phrase);
  await press("Fshi kasafortën");
  await error("Konfirmo");
  await setInput("resetCredential", phrase);
  await evaluate("document.querySelector('dialog [name=resetConfirmed]').checked = true");
  await press("Fshi kasafortën");
  await title("Mbroji financat e tua");
  await preview(password);
  await waitFor(() => evaluate("Boolean(document.querySelector('dialog [name=newCredential]'))"), "fresh restore verified");
  await fill({ newCredential: phrase, confirmation: phrase });
  await press("Konfirmo rikthimin");
  await title("Hap kasafortën");
  await submit(false);
  await title("Cilësimet");
  await go("accounts", "Llogaritë");
  assert(await evaluate("document.querySelector('main').textContent.includes('Banka provë')"));
  console.log("PASS: offline settings, password-to-PIN rotation, encrypted download, CSV, wrong backup password, cancelled restore, exact replacement, confirmed reset and fresh restore");
}
