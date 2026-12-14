export const finance = {
  total: "Gjendja totale", income: "Të hyrat", expense: "Shpenzimet", net: "Bilanci i periudhës",
  addAccount: "Shto llogari", editAccount: "Ndrysho llogarinë", name: "Emri i llogarisë", type: "Lloji",
  opening: "Gjendja fillestare", openingHelp: "P.sh. 125,50 ose −25,00 për një gjendje negative.",
  icon: "Ikona", color: "Ngjyra", bank: "Llogaria bankare e lidhur",
  shared: "Gjendje e përbashkët me", archive: "Arkivo", archived: "Të arkivuara", history: "Historiku",
  save: "Ruaj", edit: "Ndrysho", remove: "Fshi", undo: "Zhbëje",
  amount: "Shuma (€)", amountHint: "P.sh. 24,50", category: "Kategoria", account: "Llogaria",
  from: "Nga llogaria", to: "Te llogaria", date: "Data", note: "Shënim (opsional)",
  fee: "Tarifa e transferimit (€), opsionale", feeTitle: "Tarifë transferimi",
  detail: "Hollësitë e transaksionit", saved: "Ndryshimi u ruajt.", deleted: "Transaksioni u fshi.",
  restored: "Transaksioni u rikthye.", previous: "Muaji i mëparshëm", next: "Muaji pasues",
  noAccounts: "Shto një llogari për të regjistruar transaksione.",
  twoAccounts: "Për transferim duhen dy llogari me gjendje të ndara.",
  futureFeature: "Do të ofrohet në një fazë të ardhshme."
};
export const types = { cash: "Para të gatshme", bank: "Llogari bankare", card: "Kartelë bankare" };
export const iconLabels = { brand: "Portofol", accounts: "Bankë", card: "Kartelë", savings: "Kursime" };
export const colorLabels = { green: "E gjelbër", blue: "Blu", amber: "Qelibar", purple: "Vjollcë", red: "E kuqe" };
export const kindLabels = { opening: finance.opening, income: "E hyrë", expense: "Shpenzim", transfer: "Transferim" };
export const quickLabels = { income: "Shto të hyra", expense: "Shto shpenzim", transfer: "Transfero mjete" };
export const financeErrors = {
  amount: "Shkruaj një shumë të vlefshme me deri në dy shifra pas presjes.",
  accountName: "Shkruaj një emër për llogarinë.",
  accountRequired: "Zgjidh një llogari të vlefshme.",
  bankRequired: "Kartela duhet të lidhet me një llogari bankare aktive.",
  archiveBalance: "Gjendja e llogarisë duhet të jetë zero dhe kartelat e lidhura duhet të jenë të arkivuara.",
  sameAccount: "Zgjidh dy llogari me gjendje të ndara.",
  transactionDate: "Zgjidh një datë të vlefshme deri në ditën e sotme.",
  transactionMissing: "Ky transaksion nuk mund të ndryshohet.",
  categoryRequired: "Zgjidh një kategori të vlefshme.",
  note: "Shënimi mund të ketë deri në 500 karaktere."
};
