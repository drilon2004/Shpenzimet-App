import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile, mkdtemp, realpath, rm } from "node:fs/promises";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { createStaticServer } from "./serve.mjs";
import { verifyPrivacy } from "./privacy-checks.mjs";
import { verifyPwa } from "./pwa-checks.mjs";

const binary = process.argv[2];
if (!binary) throw new Error("Pass the path to an installed Chromium browser.");
const prefix = process.argv[3] ?? "/Shpenzimet-App/";
const parent = await realpath(tmpdir());
const profile = await realpath(await mkdtemp(join(parent, "financat-browser-")));
assert.equal(dirname(profile), parent);
assert.match(basename(profile), /^financat-browser-/);
const script = await readFile(new URL("../sw.js", import.meta.url), "utf8");
const currentRelease = /^const release = "(\d+)";$/m.exec(script)[1];
const nextRelease = String(Number(currentRelease) + 1);
const failedRelease = String(Number(currentRelease) + 2);
let servedRelease = currentRelease;
let originAvailable = true;
const server = createStaticServer(prefix, (path, response) => {
  if (!originAvailable) {
    response.writeHead(503).end();
    return true;
  }
  if (path === "fictional.financat") {
    response.writeHead(200, { "Content-Type": "application/octet-stream" }).end("fictional backup");
    return true;
  }
  if (servedRelease === failedRelease && path === "src/views/reports.mjs") {
    response.writeHead(503).end();
    return true;
  }
  if (path !== "sw.js" || servedRelease === currentRelease) return false;
  response.writeHead(200, { "Content-Type": "text/javascript", "Cache-Control": "no-cache" });
  response.end(script.replace('const release = "' + currentRelease + '";', 'const release = "' + servedRelease + '";'));
  return true;
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const base = "http://127.0.0.1:" + server.address().port + prefix;
const browser = spawn(binary, ["--headless=new", "--no-first-run", "--disable-default-apps",
  "--disable-background-networking", "--no-default-browser-check", "--remote-debugging-port=0",
  "--user-data-dir=" + profile, "about:blank"], { stdio: "ignore", windowsHide: true });
browser.on("error", () => {});
let socket;

async function waitFor(check, name) {
  for (let frame = 0; frame < 120; frame++) {
    const result = await check();
    if (result) return result;
    await pause(100);
  }
  throw new Error("Timed out: " + name);
}

try {
  const port = await waitFor(async () => {
    if (browser.exitCode != null) throw new Error("Chromium exited with " + browser.exitCode);
    return (await readFile(join(profile, "DevToolsActivePort"), "utf8").catch(() => "")).split("\n")[0];
  }, "Chromium startup");
  const targets = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
  socket = new WebSocket(targets.find(target => target.type === "page").webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  let id = 0;
  const pending = new Map();
  const browserErrors = [];
  socket.addEventListener("message", event => {
    const payload = JSON.parse(event.data);
    if (payload.method === "Runtime.exceptionThrown") browserErrors.push(payload.params.exceptionDetails);
    const complete = pending.get(payload.id);
    if (complete) {
      pending.delete(payload.id);
      if (payload.error) complete.reject(new Error(payload.error.message));
      else complete.resolve(payload.result);
    }
  });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    pending.set(++id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params, sessionId }));
  });
  const evaluate = async expression => {
    const reply = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description ?? reply.exceptionDetails.text);
    return reply.result.value;
  };
  const selector = selector => evaluate("Boolean(document.querySelector(" + JSON.stringify(selector) + "))");
  const click = selector => evaluate("document.querySelector(" + JSON.stringify(selector) + ").click()");
  const assets = "test-results";
  await mkdir(assets, { recursive: true });
  const screenshot = async name => {
    const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    await writeFile(join(assets, name + ".png"), Buffer.from(shot.data, "base64"));
  };
  const viewport = (width, height, mobile) => send("Emulation.setDeviceMetricsOverride",
    { width, height, deviceScaleFactor: 1, mobile });
  const chosen = (label, value) => evaluate("(() => { const target = Array.from(document.querySelectorAll('label')).find(label => label.textContent.startsWith(" +
    JSON.stringify(label) + ")).querySelector('select'); target.value = " + JSON.stringify(value) +
    "; target.dispatchEvent(new Event('change', { bubbles: true })); })()");
  const title = expected => waitFor(() => evaluate("document.querySelector('h1')?.textContent === " + JSON.stringify(expected)), expected);
  const phrase = "fictional phrase for screen testing";
  function verifyContrast() {
    const pairs = [["body", "body"], [".quick", ".quick"], [".income .badge", ".income .badge"],
      [".expense .badge", ".expense .badge"], [".modules .badge.savings", ".modules .badge.savings"],
      [".modules .badge.debts", ".modules .badge.debts"], [".tabs a", ".tabs"]];
    function luminance(color) {
      const channels = color.match(/[0-9.]+/g).slice(0, 3).map(Number);
      return channels.reduce((total, channel, index) => {
        const value = channel / 255;
        return total + [0.2126, 0.7152, 0.0722][index] *
          (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
      }, 0);
    }
    return pairs.map(([foreground, background]) => {
      const left = luminance(getComputedStyle(document.querySelector(foreground)).color);
      const right = luminance(getComputedStyle(document.querySelector(background)).backgroundColor);
      return [foreground, (Math.max(left, right) + .05) / (Math.min(left, right) + .05)];
    });
  }
  async function assertContrast() {
    for (const [name, ratio] of await evaluate("(" + verifyContrast + ")()")) {
      assert(ratio >= 4.5, name + " contrast: " + ratio);
    }
  }
  const submit = confirmation => evaluate("(() => { document.querySelector('[name=credential]').value = " +
    JSON.stringify(phrase) + "; if (" + confirmation + ") document.querySelector('[name=confirmation]').value = " +
    JSON.stringify(phrase) + "; document.querySelector('form').requestSubmit(); })()");

  await send("Runtime.enable");
  await send("Page.enable");
  await send("Page.bringToFront");
  await viewport(390, 844, true);
  await send("Page.navigate", { url: base });
  await title("Mbroji financat e tua").catch(async error => {
    throw new Error(error.message + " / " + await evaluate("document.body.innerText") + " / " + JSON.stringify(browserErrors));
  });
  await click(".pwa-guide summary");
  assert(await evaluate("document.querySelector('.pwa-guide').textContent.includes('kopjet rezervë') && document.querySelector('.pwa-guide').textContent.includes('Në Android')"));
  await evaluate("(() => { const e = new Event('beforeinstallprompt', { cancelable: true }); e.prompt = async () => { window.installPromptUsed = true; return { outcome: 'dismissed' }; }; window.dispatchEvent(e); if (!e.defaultPrevented) throw Error('Prompt was not retained'); })()");
  await click("#install-pwa");
  await waitFor(() => evaluate("window.installPromptUsed && !document.querySelector('#install-pwa')"), "install onboarding prompt and fallback");
  await screenshot("phase5-install-onboarding");
  await click(".pwa-guide summary");
  await screenshot("mobile-onboarding");
  assert.match(await evaluate("document.documentElement.lang"), /^sq$/);
  await chosen("Mënyra e hapjes", "pin");
  assert.equal(await evaluate("document.querySelector('[name=credential]').inputMode"), "numeric");
  assert(await selector(".warning"));
  await chosen("Mënyra e hapjes", "passphrase");
  await submit(true);
  await title("Ballina");
  assert(await evaluate("/^(janar|shkurt|mars|prill|maj|qershor|korrik|gusht|shtator|tetor|nëntor|dhjetor) [0-9]{4}$/.test(document.querySelector('.period-control strong').textContent)"));
  assert(await evaluate("document.querySelector('.total').textContent.includes('0,00')"));
  await assertContrast();
  const setInput = (name, value) => evaluate("document.querySelector(" +
    JSON.stringify('dialog [name="' + name + '"]') + ").value = " + JSON.stringify(value));
  const chooseText = (label, text) => evaluate("(() => { const select = [...document.querySelectorAll('dialog label')].find(e => e.textContent.startsWith(" +
    JSON.stringify(label) + ")).querySelector('select'); select.value = [...select.options].find(e => e.text === " +
    JSON.stringify(text) + ").value; select.dispatchEvent(new Event('change', { bubbles: true })); })()");
  const press = label => evaluate("(() => { const button = [...document.querySelectorAll('dialog button')].find(e => e.textContent === " +
    JSON.stringify(label) + "); if (!button) throw Error('Missing button'); button.click(); })()");
  const closed = () => waitFor(async () => !(await selector("dialog[open]")) && !(await evaluate("Boolean(history.state?.quickActions)")), "financial editor closes");
  await click('a[href="#/accounts"]');
  await title("Llogaritë");
  for (const [name, type, opening] of [["Banka provë", "bank", "1000"], ["Arka provë", "cash", "100"],
    ["Kartela provë", "card", ""]]) {
    await click("main .primary");
    await setInput("name", name);
    await chosen("Lloji", type);
    if (type === "card") await chooseText("Llogaria bankare e lidhur", "Banka provë");
    else await setInput("opening", opening);
    await press("Ruaj");
    await closed();
  }
  await screenshot("phase2-accounts-mobile");
  async function entry(label, amount, first, category, to, fee) {
    await click(".quick");
    await press(label);
    await setInput("amount", amount);
    await chooseText(to ? "Nga llogaria" : "Llogaria", first);
    if (to) {
      await chooseText("Te llogaria", to);
      await setInput("fee", fee);
      await screenshot("phase2-quick-add-mobile");
    } else {
      await click(".category-picker summary");
      await evaluate("[...document.querySelectorAll(\x27.category-choice\x27)].find(e => e.textContent === " + JSON.stringify(category) + ").click()");
      await click(".category-picker summary");
    }
    await press("Ruaj");
    await closed();
  }
  await entry("Shto të hyra", "42,50", "Kartela provë", "Paga");
  await entry("Shto shpenzim", "12,50", "Arka provë", "Ushqime");
  await entry("Transfero mjete", "50", "Banka provë", null, "Arka provë", "1");
  await click('[data-route="transactions"]');
  await title("Transaksionet");
  const expense = () => evaluate("[...document.querySelectorAll('main .transaction-row')].find(e => e.textContent.includes('Ushqime')).click()");
  await expense();
  await press("Ndrysho");
  await setInput("amount", "22,50");
  await press("Ruaj");
  await closed();
  await expense();
  await press("Fshi");
  await closed();
  await click("#toast button");
  await waitFor(() => evaluate("document.querySelector('#toast').textContent.includes('u rikthye')"), "undo");
  assert(await evaluate("document.querySelector('main').textContent.includes('22,50')"));
  await screenshot("phase2-transactions-mobile");
  await click('[data-route="home"]');
  await title("Ballina");
  assert(await evaluate("document.querySelector('.total').textContent.replace(/[^0-9,]/g, '') === '1119,00'"));
  await screenshot("phase2-home-mobile");
  await screenshot("mobile-light");
  await viewport(1200, 900, false);
  await screenshot("desktop-light");
  await viewport(390, 844, true);
  await click(".quick");
  await waitFor(() => selector("dialog[open]"), "quick actions sheet");
  await evaluate("history.back()");
  await waitFor(async () => !(await selector("dialog[open]")), "Back dismisses the sheet");
  assert.equal(await evaluate("document.activeElement.classList.contains('quick')"), true);
  for (const [route, name] of [["transactions", "Transaksionet"], ["reports", "Pasqyra"],
    ["budgets", "Buxheti"], ["settings", "Cilësimet"]]) {
    await click('[data-route="' + route + '"]');
    await title(name);
    assert.equal(await evaluate("document.querySelector('[aria-current=page]').dataset.route"), route);
  }
  await chosen("Tema", "dark");
  await waitFor(() => evaluate("document.documentElement.dataset.theme === 'dark'"), "dark theme");
  await click('[data-route="home"]');
  await title("Ballina");
  await viewport(1200, 900, false);
  await waitFor(() => evaluate("!document.querySelector('#toast').textContent"), "toast clears");
  await assertContrast();
  await screenshot("desktop-dark");
  await viewport(390, 844, true);
  await screenshot("mobile-dark");
  await viewport(320, 720, true);
  assert(await evaluate("document.documentElement.scrollWidth === 320"), "320px layout has no horizontal overflow");
  assert(await evaluate("getComputedStyle(document.documentElement).colorScheme === 'dark'"));
  assert(await evaluate("[...document.querySelectorAll('.tabs a, .quick')].every(e => e.getBoundingClientRect().width >= 48 && e.getBoundingClientRect().height >= 48)"));
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.quick')).transitionDuration"), "0s");
  await viewport(390, 844, true);
  await click('[data-route="settings"]');
  await title("Cilësimet");
  await chosen("Kyçja pas pasivitetit", "1");
  await waitFor(() => evaluate("document.querySelector('#toast').textContent.includes('u ruajtën') && !document.querySelectorAll('select')[1].disabled"), "idle preference save");
  await evaluate("window.originalNow = Date.now; Date.now = () => originalNow() + 61000; document.dispatchEvent(new KeyboardEvent('keydown'))");
  await title("Hap kasafortën");
  await evaluate("Date.now = originalNow");
  await submit(false);
  await title("Cilësimet");
  assert.equal(await evaluate("document.documentElement.dataset.theme"), "dark");
  await evaluate("Object.defineProperty(document, 'hidden', { configurable: true, value: true }); document.dispatchEvent(new Event('visibilitychange'))");
  assert(await evaluate("!document.querySelector('nav') && !document.querySelector('form')"));
  await evaluate("delete document.hidden; document.dispatchEvent(new Event('visibilitychange'))");
  await title("Hap kasafortën");

  console.log(await evaluate("import('./tests/browser-checks.mjs').then(module => module.verifyIndexedDB())"));
  await waitFor(() => evaluate("Boolean(navigator.serviceWorker.controller)"), "service worker control");
  assert(await evaluate("caches.keys().then(async keys => (await (await caches.open(keys[0])).keys()).length === 42)"));
  await send("Network.enable");
  await send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await send("Page.reload");
  await title("Hap kasafortën");
  await submit(false);
  await title("Cilësimet");
  assert(await evaluate("document.querySelector('#offline-status').textContent.includes('Gati')"));
  await click('[data-route="home"]');
  await title("Ballina");
  assert(await evaluate("document.querySelector('.total').textContent.replace(/[^0-9,]/g, '') === '1119,00'"));
  const go = (route, name) => evaluate("location.hash = " + JSON.stringify("#/" + route)).then(() => title(name));
  const pageButton = label => evaluate("(() => { const button = [...document.querySelectorAll('main button')].find(e => e.textContent === " +
    JSON.stringify(label) + "); if (!button) throw Error('Missing page button'); button.click(); })()");
  const openDialog = () => waitFor(() => selector("dialog[open]"), "planning dialog opens");
  const fill = async fields => {
    for (const [name, value] of Object.entries(fields)) await setInput(name, value);
  };

  await go("savings", "Kursimet");
  await pageButton("Shto synim");
  await openDialog();
  await fill({ name: "Rezervë provë", amount: "200" });
  await press("Ruaj");
  await closed();
  await pageButton("Shiko synimin");
  await press("Shto kursime");
  await setInput("amount", "150");
  await chooseText("Llogaria", "Banka provë");
  await press("Ruaj");
  await closed();
  await pageButton("Shiko synimin");
  await press("Tërhiq kursime");
  await setInput("amount", "25");
  await chooseText("Llogaria", "Banka provë");
  await press("Ruaj");
  await closed();
  assert(await evaluate("document.querySelector('.savings-hero').textContent.includes('125,00')"));
  await screenshot("phase3-savings-mobile-dark");

  await go("debts", "Borxhet");
  await pageButton("Regjistro borxh");
  await openDialog();
  await fill({ contact: "Kreditori provë", amount: "200" });
  await chooseText("Llogaria", "Banka provë");
  await press("Ruaj");
  await closed();
  await pageButton("Shiko borxhin");
  await press("Regjistro shlyerje");
  await fill({ amount: "40", fee: "5" });
  await chooseText("Llogaria", "Banka provë");
  await press("Ruaj");
  await closed();
  await pageButton("Regjistro borxh");
  await openDialog();
  await fill({ contact: "Huamarrësi provë", amount: "50" });
  await chosen("Lloji", "receivable");
  await chooseText("Llogaria", "Banka provë");
  await press("Ruaj");
  await closed();
  await evaluate("document.querySelector('.debt-group.receivable button').click()");
  await press("Regjistro shlyerje");
  await fill({ amount: "20" });
  await chooseText("Llogaria", "Banka provë");
  await press("Ruaj");
  await closed();
  assert(await evaluate("document.querySelector('.debt-group.payable').textContent.includes('160,00') && document.querySelector('.debt-group.receivable').textContent.includes('30,00')"));
  await screenshot("phase3-debts-mobile-dark");

  await go("categories", "Kategoritë");
  await pageButton("Shto kategori");
  await openDialog();
  await fill({ name: "Mirëqenie provë" });
  await chosen("Ikona", "health");
  await chosen("Ngjyra", "purple");
  await press("Ruaj");
  await closed();
  const editCategory = name => evaluate("(() => { const card = [...document.querySelectorAll('.category-card')].find(row => row.querySelector('h3').textContent === " +
    JSON.stringify(name) + "); card.querySelector('button').click(); })()");
  const categoryWith = (name, color, path) => evaluate("(() => {const card = [...document.querySelectorAll('.category-card')].find(row => row.querySelector('h3').textContent === " +
    JSON.stringify(name) + "); return Boolean(card?.querySelector('.tone-" + color + "') && card.querySelector('svg path').getAttribute('d').startsWith(" +
    JSON.stringify(path) + "));})()");
  await editCategory("Mirëqenie provë");
  await fill({ name: "Mirëqenie e riemërtuar" });
  await chosen("Ikona", "tools");
  await chosen("Ngjyra", "amber");
  await press("Ruaj");
  await closed();
  assert(await categoryWith("Mirëqenie e riemërtuar", "amber", "m14"));
  await pageButton("Shto kategori");
  await openDialog();
  await fill({ name: "Përkthime provë" });
  await chosen("Lloji", "income");
  await chosen("Ikona", "book");
  await chosen("Ngjyra", "blue");
  await press("Ruaj");
  await closed();
  await editCategory("Përkthime provë");
  await fill({ name: "Përkthime dhe redaktim" });
  await chosen("Ikona", "gift");
  await chosen("Ngjyra", "red");
  await press("Ruaj");
  await closed();
  assert(await categoryWith("Përkthime dhe redaktim", "red", "M4 11"));
  await editCategory("Të hyra shtesë");
  assert(await evaluate("Array.from(document.querySelectorAll('dialog select')).some(control => control.value === 'plus')"));
  await fill({ name: "Të hyra shtesë provë" });
  await press("Ruaj");
  await closed();
  assert(await categoryWith("Të hyra shtesë provë", "blue", "M12 5"));
  await evaluate("[...document.querySelectorAll('.category-card')].find(e => e.textContent.includes('Mirëqenie e riemërtuar')).querySelector('.plan-command button').click()");
  await waitFor(() => evaluate("document.querySelector('.archived-accounts')?.textContent.includes('Mirëqenie e riemërtuar')"), "archived category");
  await evaluate("document.querySelector('.archived-accounts summary').click(); document.querySelector('.archived-accounts .plan-command button').click()");
  await waitFor(() => evaluate("!document.querySelector('.archived-accounts')"), "restored category");
  await screenshot("phase3-categories-mobile-dark");

  await go("budgets", "Buxheti");
  await pageButton("Cakto buxhet");
  await openDialog();
  await fill({ amount: "30" });
  await press("Ruaj");
  await closed();
  assert(await evaluate("document.querySelector('.budget-plan').textContent.includes('95%') && document.querySelector('.budget-plan').textContent.includes('Pranë kufirit')"));
  await pageButton("Kopjo për muajin tjetër");
  await waitFor(() => evaluate("document.querySelector('#toast').textContent.includes('u ruajt')"), "copied budgets");
  await click(".period-control button:last-child");
  await waitFor(() => evaluate("document.querySelector('.budget-plan')?.textContent.includes('Brenda kufirit')"), "copied budget is visible next month");
  await click(".period-control button:first-child");
  await screenshot("phase3-budgets-mobile-dark");

  await go("recurring", "Transaksionet periodike");
  await pageButton("Shto rregull");
  await openDialog();
  await chosen("Lloji", "income");
  await chooseText("Kategoria", "Paga");
  await chooseText("Llogaria", "Banka provë");
  await fill({ amount: "2" });
  await press("Ruaj");
  await closed();
  await waitFor(() => evaluate("document.querySelector('#toast').textContent.includes('periodike të regjistruara')"), "automatic posting");
  await screenshot("phase3-recurring-mobile-dark");
  await go("home", "Ballina");
  assert(await evaluate("document.querySelector('.total').textContent.replace(/[^0-9,]/g, '') === '1246,00'"));
  assert(await evaluate("document.querySelector('.available').textContent.replace(/[^0-9,]/g, '') === '1121,00'"));
  await viewport(1200, 900, false);
  await screenshot("phase3-home-desktop-dark");
  await send("Page.reload");
  await title("Hap kasafortën");
  await submit(false);
  await title("Ballina");
  assert(await evaluate("document.querySelector('.total').textContent.replace(/[^0-9,]/g, '') === '1246,00'"));
  await go("settings", "Cilësimet");
  await chosen("Tema", "light");
  await waitFor(() => evaluate("document.documentElement.dataset.theme === 'light'"), "light theme");
  await viewport(390, 844, true);
  await waitFor(() => evaluate("!document.querySelector('#toast').textContent"), "theme feedback clears");
  for (const [key, label] of [["savings", "Kursimet"], ["debts", "Borxhet"], ["budgets", "Buxheti"],
    ["categories", "Kategoritë"], ["recurring", "Transaksionet periodike"]]) {
    await go(key, label);
    await screenshot("phase3-" + key + "-mobile-light");
  }
  await go("reports", "Pasqyra");
  assert(await evaluate("document.querySelector('.report-summary').textContent.includes('44,50')"));
  await evaluate("document.querySelector(\x27.chart-key\x27).focus()");
  assert(await evaluate("document.activeElement.classList.contains('chart-key')"));
  await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: " ", code: "Space",
    windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: " ", code: "Space",
    windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 });
  await waitFor(() => evaluate("document.querySelector('.chart-key').getAttribute('aria-pressed') === 'true'"), "chart selection");
  await click(".chart-data summary");
  assert(await selector(".chart-data[open] table"));
  await screenshot("phase4-reports-mobile-light");
  async function period(value) {
    await chosen("Periudha e raportit", value);
  }
  await period("previous");
  assert(await evaluate("document.querySelector('.report-content').textContent.includes('Nuk ka shpenzime')"));
  await period("quarter");
  await period("year");
  await period("custom");
  await evaluate("document.querySelector('.custom-period').requestSubmit()");
  assert(await selector(".report-content"));
  await viewport(320, 720, true);
  assert.equal(await evaluate("document.documentElement.scrollWidth"), 320,
    "Reports fit a 320px screen: " + JSON.stringify(await evaluate(
      "[...document.querySelectorAll('main *')].filter(e => e.getBoundingClientRect().right > 320 && !e.closest('.chart-table-wrap')).slice(0,12).map(e => [e.tagName, e.className, e.getBoundingClientRect().right])")));
  await viewport(1200, 900, false);
  await go("settings", "Cilësimet");
  await chosen("Tema", "dark");
  await waitFor(() => evaluate("document.documentElement.dataset.theme === 'dark'"), "dark report theme");
  await go("reports", "Pasqyra");
  await waitFor(() => evaluate("!document.querySelector(\x27#toast\x27).textContent"), "theme feedback clears");
  await screenshot("phase4-reports-desktop-dark");

  await viewport(390, 844, true);
  await go("transactions", "Transaksionet");
  const query = value => evaluate("(() => { const input = document.querySelector('[type=search]'); input.value = " +
    JSON.stringify(value) + "; input.dispatchEvent(new Event('input',{bubbles:true})); })()");
  await query("USHQIME");
  assert(await evaluate("document.querySelector('.query-status').textContent === '1 rezultat'"));
  await query("22.50");
  assert(await evaluate("document.querySelector('.query-status').textContent === '1 rezultat'"));
  await query("");
  await pageButton("Filtro transaksionet");
  await openDialog();
  await chooseText("Lloji", "Shpenzim");
  await chooseText("Kategoria", "Ushqime");
  await chooseText("Llogaria", "Arka provë");
  const testDay = await evaluate("new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)");
  await fill({ start: testDay, end: testDay, min: "20", max: "25" });
  await press("Zbato filtrat");
  await closed();
  assert(await evaluate("document.querySelector('.query-status').textContent === '1 rezultat' && document.querySelector('.query-totals').textContent.includes('22,50')"));
  await screenshot("phase4-search-mobile-dark");
  await send("Page.reload");
  await title("Hap kasafortën");
  await submit(false);
  await title("Transaksionet");
  assert(await evaluate("document.querySelector('.filter-chips').children.length === 7"));
  await pageButton("Pastro filtrat");
  await waitFor(() => evaluate("!document.querySelector('.filter-chips')"), "filter reset");

  await click(".topbar button");
  await title("Hap kasafortën");
  await send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await evaluate("import('./tests/report-scale.mjs').then(module => module.seedReportScale(" + JSON.stringify(phrase) + "))");
  const beforeUnlock = performance.now();
  await submit(false);
  await title("Transaksionet");
  const unlockedMs = performance.now() - beforeUnlock;
  assert.equal(await evaluate("document.querySelectorAll('.query-results .transaction-row').length"), 40);
  const queryMs = await evaluate("(() => { const input = document.querySelector('[type=search]'); input.value = 'matje'; const start = performance.now(); input.dispatchEvent(new Event('input',{bubbles:true})); return performance.now() - start; })()");
  assert(await evaluate("document.querySelector('.query-status').textContent.startsWith('10000 rezultate')"));
  await click(".query-results .period-control button:last-child");
  assert(await evaluate("document.querySelector('.query-status').textContent.includes('Faqja 2 nga 250')"));
  const startReport = performance.now();
  await go("reports", "Pasqyra");
  assert(await selector(".flow-graph"));
  assert.equal(await evaluate("document.querySelectorAll('.chart-tick').length <= 12"), true);
  const reportMs = performance.now() - startReport;
  console.log("PASS: 10,000 added transactions, page size 40, pagination, offline preserved filters, report periods, chart keyboard controls and summaries.");
  console.log("10,000-entry Chromium measurements (ms): unlock + list " + Math.round(unlockedMs) +
    ", first text query " + Math.round(queryMs) + ", report route " + Math.round(reportMs));
  await verifyPwa({ send, base, prefix, currentRelease, nextRelease, failedRelease,
    evaluate, go, waitFor, click, selector, screenshot, chosen, press, closed, title, submit, serveRelease: release => { servedRelease = release; },
    serveAvailable: available => { originAvailable = available; } });
  await verifyPrivacy({ send, evaluate, go, waitFor, click, chosen, press, closed, title, submit, setInput, fill, phrase, assets });
  assert.deepEqual(browserErrors, []);
  console.log("PASS: offline savings and withdrawals, borrowed and lent principal, repayments, custom category archive and restore, budget copying, recurrence and reload without duplicate posting");
  console.log("PASS: account creation, linked card, income, expense, fee transfer, edit, delete, undo and offline financial persistence");
  console.log("PASS: Albanian setup, all five tabs, quick sheet history, responsive targets, dark theme, reduced motion, automatic locks and offline reload");
  console.log("Screenshots saved in " + assets + " for " + prefix);
} finally {
  socket?.close();
  browser.kill();
  server.closeAllConnections();
  server.close();
  if (browser.exitCode === null && browser.pid) await once(browser, "exit").catch(() => {});
  await rm(profile, { force: true, recursive: true, maxRetries: 8, retryDelay: 180 }).catch(error => {
    console.warn("Could not remove isolated Chromium test profile: " + error.code);
  });
}
