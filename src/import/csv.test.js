import { parseCsv, parseCsvObjects } from "./csv";

test("parses quotes, escaped quotes, commas and newlines inside fields", () => {
  const text = '﻿Name,Note\r\n"Crouching Tiger, Hidden Dragon","He said ""hi""\nthen left"\r\nAlien,\r\n';
  expect(parseCsv(text)).toEqual([
    ["Name", "Note"],
    ["Crouching Tiger, Hidden Dragon", 'He said "hi"\nthen left'],
    ["Alien", ""],
  ]);
});
