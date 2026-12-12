// The highlight component's tokenizer, run without a browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const src = readFileSync(new URL("../../components/highlight/highlight.js", import.meta.url), "utf8");
const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(src, ctx);
const { html, guess } = ctx.window.DeckHighlight;
const has = (out, cls, text) => assert.ok(out.includes(`<span class="${cls}">${text}</span>`), `${cls} "${text}" in ${out}`);

test("C#: keywords, calls, strings, numbers, types and comments", () => {
  const out = html('var orders = await db.Orders.Where(o => o.Total > 25).ToListAsync(); // load\nList<Order> x = new List<Order>();', "csharp");
  has(out, "k", "var"); has(out, "k", "await"); has(out, "f", "Where"); has(out, "f", "ToListAsync");
  has(out, "n", "25"); has(out, "c", "// load"); has(out, "t", "List"); has(out, "t", "Order");
  assert.ok(!out.includes('<span class="k">Orders</span>'), "a member is never a keyword");
});

test("a block comment opener cannot overlap its closer", () => {
  for (const lang of ["csharp", "js", "sql"]) {
    const keyword = lang === "sql" ? "SELECT" : "return";
    const out = html("/*/ note */ " + keyword + " 1;", lang);
    has(out, "c", "/*/ note */");
    has(out, "k", keyword);
  }
});

test("C# verbatim strings take literal backslashes and doubled quotes", () => {
  for (const prefix of ["@", "$@", "@$"]) {
    const path = prefix + '"C:\\"';
    const quoted = prefix + '"a ""quote"" in text"';
    const out = html('var path = ' + path + '; Use("x"); Print(' + quoted + ');', "cs");
    has(out, "s", path); has(out, "f", "Use"); has(out, "s", '"x"'); has(out, "s", quoted);
  }
});

test("a long comparison chain stays fast and nested generic calls still highlight", () => {
  const text = "const check = " + "value < ".repeat(20000) + "value;";
  const start = performance.now();
  const out = html(text, "ts");
  const ms = performance.now() - start;
  assert.ok(ms < 1000, "20,000 comparisons took " + Math.round(ms) + " ms");
  assert.ok(!out.includes('class="f"'));
  has(html("Load <List<Order>, string[]> (1)", "cs"), "f", "Load");
  has(html("Get<Outer<Inner<T>>>()", "ts"), "f", "Get");
});

test("C#: an unmatched quote stays plain and the text survives", () => {
  const text = 'Console.WriteLine("half … ';
  const out = html(text, "csharp");
  assert.equal(out.replace(/<[^>]+>/g, ""), text);
});

test("SQL: case-insensitive keywords, parameters, N strings, column lists", () => {
  const out = html("select TOP(@p) [s].[Id], COUNT(*) FROM dbo.Orders (Id) WHERE s = N'Paid' -- c", "sql");
  has(out, "k", "select"); has(out, "k", "TOP"); has(out, "n", "@p"); has(out, "f", "COUNT");
  has(out, "s", "N'Paid'"); has(out, "c", "-- c");
  assert.ok(!out.includes('<span class="f">Orders</span>'), "a table before a column list is not a call");
});

test("shell, JSON and JS", () => {
  const sh = html("npm run qa -- --out x # check", "sh");
  has(sh, "f", "npm"); has(sh, "k", "--out"); has(sh, "c", "# check");
  const json = html('{ "a": 1, "b": true }', "json");
  has(json, "s", '"a"'); has(json, "n", "1"); has(json, "k", "true");
  const js = html("const x = `t`; // c", "js");
  has(js, "k", "const"); has(js, "s", "`t`"); has(js, "c", "// c");
});

test("shell command colouring survives indentation, prompts and line breaks", () => {
  const out = html("  npm test\n$ node app.js # ok\n  git log | grep ref && echo ok", "sh");
  for (const cmd of ["npm", "node", "git", "grep", "echo"]) has(out, "f", cmd);
  for (const arg of ["test", "app.js", "log", "ref", "ok"]) assert.ok(!out.includes('<span class="f">' + arg + '</span>'));
  has(html("$ npm test"), "f", "npm");
});

test("auto picks the language from the first line", () => {
  assert.equal(guess("-- a comment\nSELECT 1"), "sql");
  assert.equal(guess("dotnet run"), "sh");
  assert.equal(guess('{ "a": 1 }'), "json");
  assert.equal(guess("var x = 1;"), "csharp");
});

test("review edge cases: escaped brackets, @identifiers, trimmed generics", () => {
  const sql = html("SELECT [odd]]name--part] FROM dbo.T;", "sql");
  has(sql, "k", "FROM");
  assert.ok(!sql.includes('class="c"'), "-- inside [brackets] is not a comment");
  const cs = html("@class.Select(x => x); builder.Enrich<…>(…);", "csharp");
  assert.ok(!cs.includes('<span class="k">class</span>'), "@class is a name");
  has(cs, "f", "Select"); has(cs, "f", "Enrich");
});

test("a long run of whitespace is consumed once, not rescanned for every word", () => {
  // A word followed by 40,000 spaces and no "(" used to backtrack through the run (about 1.5-2 s per line in every language).
  // The limit is generous: the linear path takes about 10 ms.
  const pad = " ".repeat(40000);
  const lines = { "word then spaces": `total${pad}`, "word, spaces, word": `total${pad}next`, "type then spaces": `Total${pad}x`, "keyword then spaces": `new${pad}x`, "spaces, call": `total${pad}(1)` };
  for (const lang of ["csharp", "js", "sh", "sql"]) {
    for (const [name, text] of Object.entries(lines)) {
      const t = performance.now();
      const out = html(text, lang);
      const ms = performance.now() - t;
      assert.ok(ms < 400, `${lang} "${name}" took ${ms.toFixed(0)} ms`);
      assert.equal(out.replace(/<[^>]+>/g, ""), text, `${lang} "${name}": the text survives`);
    }
  }
  const words = Array.from({ length: 20000 }, (_, i) => `w${i}`).join(" ");
  const t = performance.now();
  html(words, "csharp");
  assert.ok(performance.now() - t < 1500, `20,000 words took ${(performance.now() - t).toFixed(0)} ms`);
  // and the call still needs its "(" after any amount of space
  has(html(`total${" ".repeat(50)}(1)`, "csharp"), "f", "total");
});

test("HTML in the source is escaped", () => {
  assert.ok(!html("if (a < b && c > d) { }", "js").includes("< b"));
});
