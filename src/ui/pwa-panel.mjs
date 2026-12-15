import { button, el } from "./components.mjs";
import { copy } from "./strings.mjs";

export const pwaCopy = {
  guide: "Instalimi, përdorimi pa internet dhe kopjet rezervë",
  install: "Instalo aplikacionin",
  installed: "Aplikacioni është instaluar.",
  manual: "Në Android, hap menynë ⋮ të shfletuesit dhe zgjidh «Instalo aplikacionin» ose «Shto në ekranin bazë».",
  offlineHelp: "Hape një herë me internet dhe prit derisa aplikacioni të jetë gati. Më pas mund të punosh pa lidhje.",
  backups: "Kopjet rezervë të enkriptuara do të ofrohen në një fazë të ardhshme. Mbaje mend fjalëkalimin ose PIN-in.",
  persistence: "Ruajtja në pajisje",
  persist: "Kërko ruajtje të qëndrueshme",
  storageChecking: "Po kontrollohet ruajtja në pajisje…",
  storageGranted: "Shfletuesi e ka miratuar ruajtjen e qëndrueshme.",
  storageDefault: "Të dhënat ruhen lokalisht. Mund të kërkosh ruajtje të qëndrueshme.",
  storageDenied: "Shfletuesi nuk e miratoi ruajtjen e qëndrueshme.",
  storageUnsupported: "Ky shfletues nuk ofron kërkesë për ruajtje të qëndrueshme.",
  storageUnavailable: "Ruajtja e qëndrueshme nuk mund të kontrollohej.",
  storageLimits: "Ruajtja e qëndrueshme zvogëlon rrezikun e pastrimit automatik. Fshirja e të dhënave të faqes, ndryshimi i adresës ose humbja e pajisjes mund t’i bëjë të dhënat të paarritshme.",
  update: "Përditëso",
  applying: "Po përditësohet…",
  ready: "Një version i ri është gati.",
  updateBusy: "Ruaj ose mbyll formularin dhe prit të përfundojnë veprimet para përditësimit.",
  updateOtherWindows: "Mbylli dritaret ose skedat e tjera të aplikacionit, pastaj provo përsëri.",
  updateUnavailable: "Përditësimi nuk u krye. Provo përsëri kur aplikacioni të jetë gati."
};

export function pwaPanel(pwa, compact) {
  const { installable, installed, offline, persistence } = pwa.status();
  const node = el("div", { class: "pwa-panel" },
    el("p", { id: "offline-status", role: "status" }, copy[offline]),
    el("p", { class: "muted" }, pwaCopy.offlineHelp),
    el("p", { class: "muted" }, installed ? pwaCopy.installed : pwaCopy.manual));
  if (installable && !installed) {
    const install = button(pwaCopy.install, "primary", null);
    install.id = "install-pwa";
    install.addEventListener("click", pwa.install);
    node.append(install);
  }
  node.append(el("p", { class: "muted" }, pwaCopy.backups));
  if (!compact) {
    node.append(el("h3", {}, pwaCopy.persistence), el("p", { role: "status", id: "persistence-status" }, pwaCopy[persistence]),
      el("p", { class: "muted" }, pwaCopy.storageLimits));
    if (!["storageGranted", "storageUnsupported"].includes(persistence)) {
      const persist = button(pwaCopy.persist, "secondary");
      persist.id = "request-persistence";
      persist.disabled = persistence === "storageChecking";
      persist.addEventListener("click", pwa.requestPersistence);
      node.append(persist);
    }
  }
  return node;
}

export function refreshPwa(pwa, updateRegion, unlocked) {
  for (const mount of document.querySelectorAll("[data-pwa-panel]")) {
    const focused = mount.contains(document.activeElement) ? document.activeElement.id : "";
    mount.replaceChildren(pwaPanel(pwa, mount.dataset.pwaPanel === "compact"));
    if (focused) (document.getElementById(focused) ?? mount.querySelector("#persistence-status"))?.focus();
  }

  const { updateReady, applying } = pwa.status();
  const show = unlocked && (updateReady || applying);
  updateRegion.hidden = !show;
  if (!show) {
    updateRegion.replaceChildren();
    return;
  }
  let update = updateRegion.querySelector("button");
  if (!update) {
    update = button(pwaCopy.update, "primary");
    update.classList.add("update-button");
    update.addEventListener("click", pwa.applyUpdate);
    updateRegion.append(el("p", { role: "status" }, pwaCopy.ready), update);
  }
  update.disabled = applying;
  update.textContent = applying ? pwaCopy.applying : pwaCopy.update;
}
