import { copy } from "./strings.mjs";

const paths = {
  brand: "M4 7h13a3 3 0 0 1 3 3v8H5a2 2 0 0 1-2-2V8a4 4 0 0 1 3-4l10-2M20 11h-5a2 2 0 0 0 0 4h5",
  home: "m3 10 9-7 9 7v10H3z M9 20v-6h6v6",
  transactions: "M5 7h14l-3-3 M19 17H5l3 3 M19 7l-3 3 M5 17l3-3",
  reports: "M4 4v16h16 M8 15v-4 M12 15V7 M16 15v-6",
  budgets: "M12 3a9 9 0 1 0 9 9h-9z M15 2v7h7a8 8 0 0 0-7-7",
  settings: "M4 7h16 M4 17h16 M8 4v6 M16 14v6",
  lock: "M6 10h12v10H6z M9 10V7a3 3 0 0 1 6 0v3 M12 14v2",
  plus: "M12 5v14 M5 12h14",
  income: "M5 17 18 4 M10 4h8v8",
  expense: "M5 6l13 13 M10 19h8v-8",
  accounts: "M3 9l9-6 9 6z M5 12v6 M12 12v6 M19 12v6 M3 21h18",
  savings: "M4 11c0-3 3-5 7-5h1l5-3v4l3 3h2v5h-3l-2 4h-3v-2H8v2H5l-1-4H2v-4z M16 10h1",
  debts: "M5 4h14v16l-3-2-4 2-4-2-3 2z M9 9h6 M9 13h6",
  arrow: "m9 6 6 6-6 6",
  card: "M3 6h18v12H3z M3 10h18 M6 15h4",
  basket: "M3 10h18l-3 10H6z M8 10l4-7 4 7",
  bus: "M5 5h14v13H5z M5 11h14 M7 18v3 M17 18v3",
  fuel: "M4 3h10v18H4z M6 6h6v5H6z M14 13h3v5h3V9l-3-3",
  bill: "M5 3h14v18l-3-2-4 2-4-2-3 2z M8 8h8 M8 12h8",
  health: "M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z",
  shirt: "m9 4-6 3 2 5 3-1v10h8V11l3 1 2-5-6-3q-3 4-6 0z",
  book: "M3 5h6l3 2 3-2h6v14h-6l-3 2-3-2H3z M12 7v14",
  music: "M9 18V6l11-3v12 M9 18a3 2 0 1 1-3-2h3 M20 15a3 2 0 1 1-3-2h3",
  food: "M4 3v6q0 4 4 4t4-4V3 M8 3v18 M19 21V3q-4 3-4 10h4",
  people: "M4 20v-3a4 4 0 0 1 4-4h3a4 4 0 0 1 4 4v3 M15 14a5 5 0 0 1 5 5 M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0",
  tools: "m14 7 4-4 3 3-4 4-3 1L6 20l-3-3 9-8z",
  plane: "M12 3v18 M12 7 3 13v2l9-2 9 2v-2z M8 20l4-2 4 2",
  dots: "M5 12h1 M11 12h2 M18 12h1",
  case: "M3 8h18v12H3z M8 8V4h8v4 M3 13h18",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 7v6l4 2",
  gift: "M4 11h16v10H4z M3 7h18v4H3z M12 7v14 M12 7Q5 7 7 3q3-2 5 4 2-6 5-4 2 4-5 4",
  close: "m6 6 12 12 M18 6 6 18"
};

export function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) {
    if (value !== undefined) node.setAttribute(key, value);
  }
  node.append(...children.filter(child => child != null));
  return node;
}

export function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute("d", paths[name] ?? paths.transactions);
  svg.append(path);
  return svg;
}

export function badge(name, tone = name) {
  return el("span", { class: "badge " + tone }, icon(name));
}

export function button(label, style = "primary", symbol, type = "button") {
  return el("button", { type, class: "button " + style }, symbol && icon(symbol), label);
}

export function field(label, control) {
  return el("label", { class: "field" }, el("span", {}, label), control);
}

export function select(options, value) {
  const node = el("select");
  for (const [key, label] of Object.entries(options)) node.add(new Option(label, key));
  node.value = value;
  return node;
}

export function empty(symbol, message) {
  return el("div", { class: "empty" }, badge(symbol), el("p", {}, message));
}

export function loading() {
  return el("p", { role: "status", class: "loading" }, copy.loading);
}

export function dialog(title, body, style = "") {
  const node = el("dialog", { class: style, "aria-labelledby": "dialog-title" });
  const close = button(copy.close, "secondary", "close");
  close.addEventListener("click", () => node.close());
  node.append(el("header", { class: "split" }, el("h2", { id: "dialog-title" }, title), close), body);
  return node;
}


export function progress(value, max, label) {
  return el("progress", { value, max, "aria-label": label });
}
