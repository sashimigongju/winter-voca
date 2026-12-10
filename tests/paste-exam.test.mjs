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

const shortCats = [...cats, {key:"neungyul-basic", name:"능률보카 기본(어원편)"}, {key:"neungyul-headwords", name:"능률보카 표제어"}];
const shortUnits = shortCats.flatMap(cat => Array.from({length:35}, (_, index) => ({
  category_key: cat.key, unit_order:index + 1, label:"DAY " + String(index + 1).padStart(2,"0"),
})));
const shorthand = (text, extra = {}) => parse(text, {cats:shortCats, units:shortUnits, ...extra});

test("bare numeric days and aliases work with spaces, tabs, missing spaces and inline records", () => {
  for (const text of [
    "이지수 능률 27 김예시 라이트 3~5 이예시 온보카 7, 9",
    "이지수능률27김예시라이트3~5이예시온보카7,9",
    "이지수\t능 률\t27 / 김 예 시 라 이 트 3~5 ; 이예시 온 보 카 7,9",
    "이지수능률\n27\n김예시라이트3~5\n이예시온보카7,9",
  ]) {
    const {groups, errors} = shorthand(text);
    assert.deepEqual(errors, [], text);
    assert.deepEqual(groups.map(g => [g.name,g.bookId,g.names]), [
      ["이지수","neunglyulBase",["Day 27"]], ["김예시","neunglyulLite",["Day 03","Day 04","Day 05"]],
      ["이예시","onlyone",["Day 07","Day 09"]],
    ]);
  }
});

test("longer book names take precedence over 능률", () => {
  for (const [label,book] of [["능률라이트","neunglyulLite"],["능률보카 표제어","neunglyul"],["능률보카(어원편)","neunglyulBase"]]) {
    const {groups, errors} = shorthand("이지수"+label+"27");
    assert.deepEqual(errors, []);
    assert.equal(groups[0].bookId, book);
  }
});

test("custom aliases work without a separating space and with book sections", () => {
  const options = {customAliases:[{category_key:"onlyone-voca",alias:"우리 책"}]};
  assert.deepEqual(shorthand("이지수우리책4 김예시 우 리 책 7",options).groups.map(g=>g.names),[["Day 04"],["Day 07"]]);
  assert.deepEqual(shorthand("[우리책]\n이지수4 김예시7",options).groups.map(g=>g.names),[["Day 04"],["Day 07"]]);
  assert.ok(shorthand("이지수 미등록교재 27").errors.length);
});

test("saved aliases cannot shadow a built-in or another book's alias", async () => {
  const {aliasProblem} = await import("../book-aliases.js");
  assert.match(aliasProblem("능 률","onlyone-voca",shortCats,[]),/이미/);
  const custom = [{category_key:"onlyone-voca",alias:"Our Book"}];
  assert.match(aliasProblem("ourbook","neungyul-light",shortCats,custom),/이미/);
  assert.equal(aliasProblem("새별칭","onlyone-voca",shortCats,custom),"");
});

test("DAY labels with extra leading zeroes are not dropped",()=>{
 const padded=shortUnits.map(u=>({...u,label:u.label.replace("DAY ","DAY 0")}));
 const {groups,errors}=shorthand("이지수 능률 27",{units:padded});
 assert.deepEqual(errors,[]);assert.deepEqual(groups[0].names,["Day 27"]);
});
