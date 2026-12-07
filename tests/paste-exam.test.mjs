import { test } from "node:test";
import assert from "node:assert/strict";
import { parseExamText } from "../paste-exam.js";

const cats = [{key:"neungyul-light", name:"능률 라이트"}, {key:"onlyone-voca", name:"온리원보카"}];
const units = cats.flatMap(book => Array.from({length: 10}, (_, index) => ({
  category_key: book.key, unit_order: index + 1, label: "DAY " + String(index + 1).padStart(2, "0"),
})));
const students = [{name:"김예시", school:"가온중"}, {name:"이예시", school:"나래중"}];
const parse = (input, options = {}) => parseExamText(input, {cats, units, students, date:"2026-12-07", ...options});

test("pasted spreadsheet rows retain student, book, date and visible days", () => {
  const {groups, errors} = parse("학생명\t단어장\t범위\n가온중 · 김예시\t능률라이트\tDAY 03~05\n이예시 / 온리원보카 / DAY 7, 9");
  assert.deepEqual(errors, []);
  assert.deepEqual(groups, [
    {school:"가온중", name:"김예시", bookId:"neunglyulLite", examDate:"2026-12-07", names:["Day 03","Day 04","Day 05"]},
    {school:"나래중", name:"이예시", bookId:"onlyone", examDate:"2026-12-07", names:["Day 07","Day 09"]},
  ]);
});

test("book headings and the selected common book work across lines", () => {
  const text = "김예시 4-5\n[온리원보카]\n이예시 6,8\n김예시 능률 라이트 DAY 02, 05";
  const {groups, errors} = parse(text, {defaultBook:"neungyul-light"});
  assert.deepEqual(errors, []);
  assert.deepEqual(groups.map(g => [g.bookId, g.names]), [
    ["neunglyulLite", ["Day 02","Day 04","Day 05"]], ["onlyone", ["Day 06","Day 08"]],
  ]);
});

test("multiline cells, print-status columns and unassigned rows", () => {
  const {groups, errors, skipped} = parse("가온중 · 김예시\n능률 라이트\nDAY 03~05 (복습)\t○\t출력\n나래중 이예시\t해당 날짜 미배정\t—\t—");
  assert.deepEqual(errors, []);
  assert.deepEqual(groups[0].names, ["Day 03","Day 04","Day 05"]);
  assert.deepEqual(skipped, ["이예시"]);
});

test("unresolved lines, ambiguous names and invalid days are identified", () => {
  const input = "김예시 온리원보카 DAY 2\n\n이예시 DAY 1\n최예시 능률 라이트 DAY 11\n박예시 능률 라이트 DAY 5~3";
  const {groups, errors} = parse(input);
  assert.equal(groups.length, 1);
  assert.deepEqual(errors.map(e => e.split("행")[0]), ["3","4","5"]);
  const sameNames = [...students, {name:"김예시", school:"나래중"}];
  assert.equal(parse("김예시 온리원보카 DAY 1", {students:sameNames}).errors.length, 1);
  assert.equal(parse("가온중 김예시 온리원보카 DAY 1", {students:sameNames}).errors.length, 0);
});

test("one-off exam names are supported without changing the roster", () => {
  const {groups, errors} = parse("한예시\t온리원보카\tDAY 05");
  assert.deepEqual(errors, []);
  assert.equal(groups[0].name, "한예시");
  assert.equal(students.length, 2);
});
