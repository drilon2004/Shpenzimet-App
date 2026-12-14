export const routes = {
  home: "Ballina", transactions: "Transaksionet", reports: "Pasqyra", budgets: "Buxheti",
  settings: "Cilësimet", accounts: "Llogaritë", savings: "Kursimet", debts: "Borxhet", categories: "Kategoritë", recurring: "Transaksionet periodike"
};

export const copy = {
  app: "Financat e mia", skip: "Kalo te përmbajtja", navigation: "Navigimi kryesor",
  loading: "Po hapet aplikacioni…", busy: "Një çast…", lock: "Kyçe", close: "Mbylle",
  setup: "Mbroji financat e tua", unlock: "Hap kasafortën", create: "Krijo kasafortën",
  intro: "Zgjidh si do ta hapësh kasafortën në këtë pajisje.",
  locked: "Shkruaj fjalëkalimin ose PIN-in që zgjodhe për këtë pajisje.",
  method: "Mënyra e hapjes", passphraseMethod: "Fjalëkalim (i rekomanduar)", pinMethod: "PIN me 6 shifra",
  passphraseLabel: "Fjalëkalimi", pinLabel: "PIN-i", confirm: "Shkruaje edhe një herë",
  passphraseHelp: "Përdor të paktën 12 karaktere. Një frazë e gjatë me disa fjalë është më e sigurt.",
  pinWarning: "PIN-i me 6 shifra është më i dobët. Kushdo që kopjon kasafortën mund t’i provojë kodet jashtë aplikacionit.",
  recovery: "Nëse harron fjalëkalimin ose PIN-in, nuk mund ta rikuperosh.",
  month: "Ky muaj", balance: "Gjendja e përgjithshme", available: "Në dispozicion",
  income: "Të ardhura", expenses: "Shpenzime", recent: "Veprimet e fundit", activity: "Nuk ka ende transaksione.",
  accounts: "Llogaritë", accountsEmpty: "Nuk ke ende llogari.", savings: "Kursimet", savingsEmpty: "Nuk ke ende synime kursimi.",
  debts: "Borxhet", debtsEmpty: "Nuk ke ende borxhe ose hua.", allocated: "Të ndara për kursime",
  owed: "Për t’u paguar", receivable: "Për t’u marrë", budgetsEmpty: "Nuk ke ende buxhet për këtë muaj.",
  reportsEmpty: "Pasqyra plotësohet kur të kesh të ardhura ose shpenzime të regjistruara.",
  quick: "Shto një veprim", upcoming: "Ky veprim do të ofrohet në një version të ardhshëm.",
  appearance: "Pamja", theme: "Tema", security: "Siguria", idle: "Kyçja pas pasivitetit",
  minutes: count => count === 1 ? "1 minutë" : String(count) + " minuta",
  installation: "Instalimi dhe përdorimi pa internet", installHelp: "Në Android, hap menynë e shfletuesit dhe zgjidh instalimin ose shtimin në ekranin bazë.",
  offlineReady: "Gati për përdorim pa internet", offlinePending: "Po përgatitet përdorimi pa internet…",
  offlineError: "Përdorimi pa internet nuk është ende gati. Provo ta hapësh sërish me internet.",
  saved: "Cilësimet u ruajtën.", reload: "Rihape", update: "Një version i ri është gati.",
  storageNotice: "Shfletuesi mund t’i heqë të dhënat lokale. Kopjet rezervë do të mundësohen në një version të ardhshëm."
};

export const themeLabels = { system: "Sipas sistemit", light: "E çelët", dark: "E errët" };
export const actions = {
  income: "Shto të ardhura", expense: "Shto shpenzim", transfer: "Transfero para",
  savings: "Ndaj para për kursime", release: "Tërhiq nga kursimet",
  borrow: "Merr hua", lend: "Jep hua", repayment: "Shëno një shlyerje"
};

export const errors = {
  credentials: "Fjalëkalimi ose PIN-i nuk përputhet, ose kasaforta është dëmtuar.",
  passphrase: "Shkruaj një fjalëkalim me të paktën 12 karaktere.",
  pin: "PIN-i duhet të ketë saktësisht 6 shifra.",
  confirmation: "Dy vlerat nuk përputhen.",
  corrupt: "Kasaforta nuk mund të lexohet.",
  envelopeVersion: "Ky version i aplikacionit nuk e hap kasafortën.",
  payloadVersion: "Ky version i aplikacionit nuk i hap të dhënat.",
  storageVersion: "Hap versionin më të ri të aplikacionit për të vazhduar.",
  quota: "Nuk ka hapësirë të mjaftueshme për ta ruajtur ndryshimin.",
  storage: "Ruajtja lokale nuk u krye. Provo sërish.",
  blocked: "Mbylli skedat e tjera të aplikacionit për të vazhduar.",
  conflict: "Kasaforta ka ndryshuar në një skedë tjetër. Hape sërish.",
  secure: "Hape aplikacionin nga adresa e tij e sigurt, në një skedë më vete.",
  unexpected: "Diçka nuk shkoi siç duhej. Provo sërish.",
  delay: until => "Provo sërish pas orës " + new Intl.DateTimeFormat("sq", {
    hourCycle: "h23", hour: "2-digit", minute: "2-digit", second: "2-digit"
  }).format(until) + "."
};
