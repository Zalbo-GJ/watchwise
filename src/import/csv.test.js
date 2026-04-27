import { parseCsv, parseCsvObjects } from "./csv";

test("parses quotes, escaped quotes, commas and newlines inside fields", () => {
  const text = '﻿Name,Note\r\n"Crouching Tiger, Hidden Dragon","He said ""hi""\nthen left"\r\nAlien,\r\n';
  expect(parseCsv(text)).toEqual([
    ["Name", "Note"],
    ["Crouching Tiger, Hidden Dragon", 'He said "hi"\nthen left'],
    ["Alien", ""],
  ]);
});

test("parseCsvObjects keys rows by header and skips blank lines", () => {
  const { headers, rows } = parseCsvObjects("A,B\n1,2\n\n3\n");
  expect(headers).toEqual(["A", "B"]);
  expect(rows).toEqual([{ A: "1", B: "2" }, { A: "3", B: "" }]);
});
