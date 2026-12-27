const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const base = class {};
const ctx = {
  require: () => ({ Plugin: base, ItemView: base, PluginSettingTab: base }),
  module: { exports: {} },
};
vm.runInNewContext(
  fs.readFileSync("main.js", "utf8") +
    "\nthis.api={fold,matches,searchDay,pieces,monthRecords,indexFor,highlight,findStart};",
  ctx,
);
const {
  fold,
  matches,
  searchDay,
  pieces,
  monthRecords,
  indexFor,
  highlight,
  findStart,
} = ctx.api;
const row = (raw, fm = {}) => ({ date: "2026-12-27", raw, fm });
const words = (s, q, whole = false) =>
  Array.from(matches(s, fold(q), whole), ([a, b]) => s.slice(a, b));
test("las tildes, las mayúsculas y los espacios no cambian la posición del resaltado", () => {
  const text = "☕ CAFÉ   con leche, cafe\u0301 con\nleche y café.";
  assert.deepEqual(words(text, "cafe con leche"), [
    "CAFÉ   con leche",
    "cafe\u0301 con\nleche",
  ]);
  assert.deepEqual(words(text, "CAFÉ"), ["CAFÉ", "cafe\u0301", "café"]);
  assert.deepEqual(words("año, ano, AN\u0303O", "año"), ["año", "AN\u0303O"]);
});
test("una palabra completa respeta puntuación y no coincide con prefijos", () => {
  assert.deepEqual(words("martes, mar. ¡Mar! marino submarino", "mar", true), [
    "mar",
    "Mar",
  ]);
  assert.equal(words("martes, mar. ¡Mar! marino submarino", "mar").length, 5);
  assert.deepEqual(words("[a] .* + [a]", "[a]"), ["[a]", "[a]"]);
  assert.equal(findStart("texto", "", false), -1);
});
test("el fragmento corresponde a la hora que contiene el término", () => {
  const r = row(
    "---\r\nprivado: prueba\r\n---\r\n08:00 → " +
      "x".repeat(500) +
      "\r\n18:35 → Última caminata por la costa",
    { titulo: "Otro título", tags: ["vacaciones"] },
  );
  assert.equal(searchDay(r, "prueba"), null);
  assert.equal(searchDay(r, "ultima caminata").p.time, "18:35");
  assert.equal(searchDay(r, "titulo").p.label, "Título");
  assert.equal(searchDay(r, "vacaciones").p.label, "Etiquetas");
  assert.equal(searchDay(r, "inexistente"), null);
  assert.equal(indexFor(r), indexFor(r));
});
test("preserva texto libre y no divide las horas dentro de código", () => {
  const r = row(
    "Apunte inicial\n08:30 → Primera\n~~~\n10:00 → ejemplo\n~~~\n18:22 → Segunda",
  );
  assert.deepEqual(
    Array.from(pieces(r), (p) => p.time),
    ["", "08:30", "18:22"],
  );
  assert.equal(searchDay(r, "ejemplo").p.time, "08:30");
  assert.equal(searchDay(r, "primera segunda"), null);
});
test("el fragmento recortado conserva el término como texto literal", () => {
  const text = "a".repeat(450) + "<b>último</b>" + "b".repeat(200);
  const out = [];
  const el = {
    ownerDocument: { createTextNode: (s) => s },
    appendChild: (s) => out.push(s),
    createEl: (tag, { text }) => {
      assert.equal(tag, "mark");
      out.push(text);
      return text;
    },
  };
  const marks = highlight(el, text, matches(text, "ultimo"), true);
  assert.equal(marks[0], "último");
  assert.match(out.join(""), /^…a+<b>último<\/b>b+…$/);
});
test("el calendario y el resumen solo toman el mes visible", () => {
  const r = monthRecords(
    [{ date: "2024-02-29" }, { date: "2024-03-01" }],
    "2024-02-01",
  );
  assert.equal(r.end, "2024-02-29");
  assert.equal(r.rows.length, 1);
  assert.equal(monthRecords([row("texto")], "2026-11-01").rows.length, 0);
});
