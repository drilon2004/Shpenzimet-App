export const filtersCopy = {
  search: "Kërko transaksione", placeholder: "P.sh. ushqime, banka ose 24,50",
  heading: "Filtro transaksionet", apply: "Zbato filtrat", reset: "Pastro filtrat",
  resetSearch: "Pastro kërkimin dhe filtrat", any: "Të gjitha",
  start: "Nga data", end: "Deri më", min: "Shuma minimale (€)", max: "Shuma maksimale (€)",
  noResults: "Nuk u gjetën transaksione që përputhen.",
  count: count => count === 1 ? "1 rezultat" : count + " rezultate",
  active: count => count === 1 ? "1 filtër aktiv" : count + " filtra aktivë",
  remove: label => "Hiq filtrin: " + label,
  previous: "Faqja e mëparshme", next: "Faqja pasuese", page: (page, pages) => "Faqja " + page + " nga " + pages,
  totals: "Totali i rezultateve"
};

export const reportCopy = {
  period: "Periudha e raportit", month: "Ky muaj", previous: "Muaji i kaluar",
  quarter: "3 muajt e fundit", year: "Ky vit", custom: "Periudhë e personalizuar",
  applyDates: "Shfaq periudhën", compare: "Krahasimi me periudhën e mëparshme", before: "Periudha e mëparshme",
  metric: "Treguesi", current: "Kjo periudhë", change: "Ndryshimi", percent: "Ndryshimi (%)",
  noComparison: "Nuk ka periudhë të mëparshme për krahasim.", noBaseline: "Pa bazë krahasimi",
  closing: "Gjendja në fund të periudhës", accounts: "Gjendjet e llogarive",
  average: "Shpenzime mesatare në ditë", savings: "Lëvizjet e kursimeve", contributed: "Të shtuara", withdrawn: "Të tërhequra",
  noAccounts: "Nuk ka llogari me lëvizje deri në këtë datë.",
  expenseChart: "Shpenzimet sipas kategorive", timeChart: "Të hyrat dhe shpenzimet në kohë",
  top: "Kategoritë me më shumë shpenzime", other: "Kategoritë e tjera", uncategorized: "Pa kategori",
  noExpenses: "Nuk ka shpenzime në këtë periudhë.",
  noFlows: "Nuk ka të hyra ose shpenzime në këtë periudhë.",
  showTable: "Shfaq të dhënat në tabelë", share: "Pjesa e shpenzimeve",
  includedDays: days => "Mesatarja për " + days + " ditë kalendarike.",
  categorySummary: (count, amount) => "Kategoritë me shpenzime: " + count + ". Gjithsej: " + amount + ".",
  flowSummary: (income, expense) => "Gjithsej të hyra: " + income + ". Gjithsej shpenzime: " + expense + ".",
  group: (start, end) => start === end ? start : start + " – " + end,
  scale: amount => "Shkalla e grafikut: 0 deri në " + amount + "."
};

export const queryErrors = {
  filterValue: "Zgjidh një filtër të vlefshëm.",
  filterDates: "Data e fillimit duhet të jetë e vlefshme dhe të mos vijë pas datës së mbarimit.",
  filterAmounts: "Shuma minimale nuk mund të jetë më e madhe se ajo maksimale.",
  reportDates: "Zgjidh një interval të vlefshëm deri në ditën e sotme."
};
