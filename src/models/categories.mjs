const expenses = [
  ["Ushqime", "basket", "green"], ["Transport", "bus", "blue"], ["Karburant", "fuel", "amber"],
  ["Fatura", "bill", "purple"], ["Qira", "home", "blue"], ["Shëndetësi", "health", "red"],
  ["Veshmbathje", "shirt", "purple"], ["Arsim", "book", "blue"], ["Argëtim", "music", "purple"],
  ["Restorante", "food", "amber"], ["Familje", "people", "red"], ["Mirëmbajtje", "tools", "green"],
  ["Udhëtime", "plane", "blue"], ["Të tjera", "dots", "amber"]
];
const income = [
  ["Paga", "brand", "green"], ["Të hyra shtesë", "plus", "blue"], ["Biznes", "case", "purple"],
  ["Pension", "clock", "amber"], ["Dhurata", "gift", "red"], ["Qira", "home", "blue"],
  ["Të tjera", "dots", "green"]
];

export const defaultCategories = Object.entries({ expense: expenses, income }).flatMap(
  ([direction, rows]) => rows.map(([name, icon, color], index) => ({
    id: direction + "-" + index, name, icon, color, direction, archived: false, builtIn: true
  }))
);
export const transferFeeCategory = "expense-13";
