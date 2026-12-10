import { BOOK_IDS, namesForRange } from "./print-range.js";
import { openExamPrint } from "./exam-print.js";

import { aliasKey, bookDictionary, mountAliasManager } from "./book-aliases.js";

const clean = value => String(value ?? "").normalize("NFKC").replace(/\u200b/g, "").trim();
const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const flexible = value => [...clean(value).replace(/\s/g, "")].map(escapeRegex).join("\\s*");
const trimFields = text => text.replace(/^[\s|·,:;/–—\-]+|[\s|·,:;/]+$/g, "");
const header = /^(?:[|\s]*(?:학생명?|이름|학교|학년|교재명?|단어장|단어 범위|범위|DAY|완료|시험지)[\s|·,/]*)+$/i;

// Recognize the next student after a completed range, even on the same physical line.
// Normalize only the name/book prefix so range notes and appendix labels stay intact.
function rosterGrammar(cats, students, units, custom) {
  const dictionary = bookDictionary(cats, custom);
  const choices = values => [...new Set(values)].filter(Boolean)
    .sort((a, b) => b.length - a.length).map(flexible).join("|");
  const books = choices(dictionary.keys()) || "(?!)";
  const names = choices(students.map(s => s.name));
  const name = "(?:" + (names ? names + "|" : "") + "[가-힣]{2,5}?)";
  const split = "[\\s|·,:;/–—-]*";
  const schools = choices(students.map(s => s.school));
  const school = schools ? "(?:(?:" + schools + ")(?:\\s*(?:[중고]?[123]학년|[중고]?[123]))?" + split + ")?" : "";
  const tails = choices(units.filter(u => !/^day\s*\d/i.test(u.label)).map(u => u.label));
  const range = "(?:\\d|day\\s*\\d" + (tails ? "|" + tails : "") + ")";
  const prefix = school + name + split;
  const recordStart = prefix + "(?:(?:" + books + ")" + split + ")?(?=" + range + ")";
  const afterRange = new RegExp("(\\d|[)）]|복습" + (tails ? "|" + tails : "") + ")" + split + "(?=" + recordStart + ")", "gi");
  const compact = new RegExp("^(" + school + ")(" + name + ")" + split + "(" + books + ")(?=$|[\\s|·,:;/–—-]|" + range + ")", "i");
  const compactDefault = new RegExp("^(" + school + ")(" + name + ")" + split + "(?=" + range + ")", "i");
  const leadingBook = new RegExp("^(?:" + books + ")" + split + "(?=$|" + range + ")", "i");
  const findBook = new RegExp("(^|[\\s·:|,/;\\[(-])(" + books + ")(?=$|[\\s·:|,/;\\])(-]|" + range + ")", "i");
  const rosterNames = new Map(students.map(s => [aliasKey(s.name), s.name]));
  function normalizeHead(text) {
    if (leadingBook.test(text)) return text;
    const normalize = (_, schoolPart, student, book = "") =>
      [schoolPart.trim(), rosterNames.get(aliasKey(student)) || student, book].filter(Boolean).join(" ") + " ";
    if (compact.test(text)) return text.replace(compact, (m, s, n, b) => normalize(m, s, n, b));
    return text.replace(compactDefault, (m, s, n) => normalize(m, s, n));
  }
  return {
    records(line) { return line.replace(afterRange, "$1\n").split("\n").map(part => normalizeHead(trimFields(part))); },
    book(line) { const match = findBook.exec(line); return match && {key:dictionary.get(aliasKey(match[2])), rest:line.replace(findBook, "$1")}; },
  };
}

export function parseExamText(text, {cats, units, students, date, defaultBook = "", customAliases = []}) {
  const grammar = rosterGrammar(cats, students, units, customAliases);
  const schools = [...new Set(students.map(s => s.school).filter(Boolean))].sort((a,b) => b.length-a.length);
  const schoolPattern = schools.length && new RegExp("^(" + schools.map(escapeRegex).join("|") + ")(?:\\s*(?:[중고]?[123]학년|[중고][123]|[123]))?(?=$|[\\s·:|,/;-])");
  const extras = units.filter(unit => !/^day\s*\d+$/i.test(unit.label)).map(unit => flexible(unit.label));
  const rangeStart = new RegExp("^(?:day(?=\\s*(?:\\d|[^a-z]))|\\d" + (extras.length ? "|" + extras.join("|") : "") + ")", "i");
  const groups = new Map(), errors = [], skipped = [];
  let sectionBook = defaultBook, current = null;
  function finish() {
    if (!current) return;
    const {line, name, school, book, range} = current;
    current = null;
    try {
      if (/^(?:해당 날짜\s*)?미배정(?:[\s|·—–-]*)$/.test(range)) { skipped.push(name); return; }
      if (!book || !BOOK_IDS[book]) throw Error("교재명을 적거나 공통 단어장을 선택해 주세요.");
      if (!range) throw Error("단어 범위가 비어 있어요.");
      const bookUnits = units.filter(unit => unit.category_key === book);
      const names = namesForRange(/^\d/.test(range) ? "DAY " + range : range, bookUnits);
      const key = JSON.stringify([school, name, book]);
      if (!groups.has(key)) groups.set(key, {school, name, bookId: BOOK_IDS[book], examDate: date, names: []});
      const group = groups.get(key);
      group.names = [...new Set([...group.names, ...names])];
    } catch (error) { errors.push(line + "행 · " + name + " · " + error.message); }
  }
  const lines = String(text ?? "").split(/\r\n|[\r\n]/);
  const records = lines.flatMap((line, index) => {
    const text = clean(line).replace(/^\s*(?:[-*•]\s+|\d{1,3}[.)]\s+)/, "").replace(/\*\*/g, "");
    return grammar.records(text).map(value => ({value, line:index + 1}));
  });
  for (const record of records) {
    let {value, line} = record;
    if (!value || header.test(value) || /^[-:|\s]+$/.test(value) || /^(?:[○✓]|출력|미완료)$/.test(value)) continue;
    const match = grammar.book(value);
    if (match) {
      value = trimFields(match.rest.replace(/\[\s*\]|\(\s*\)/g, ""));
      if (!value) {
        if (current && !current.range) current.book = match.key;
        else { finish(); sectionBook = match.key; }
        continue;
      }
    }
    // Browser tables may put the book and the range on separate lines.
    value = trimFields(value.replace(/(?:\s|\|)+(?:[✓○]|완료|미완료|출력)(?:(?:\s|\|)+(?:[✓○]|완료|미완료|출력))*$/, ""));
    if (!value) continue;
    if (rangeStart.test(value) || /^(?:해당 날짜\s*)?미배정/.test(value)) {
      if (!current || (match && current.range)) {
        errors.push(line + "행 · 범위 앞에 학생 이름을 적어 주세요.");
      } else {
        if (match) current.book = match.key;
        current.range += (current.range ? ", " : "") + value;
      }
      continue;
    }
    finish();
    const school = schoolPattern ? schoolPattern.exec(value)?.[1] : "";
    if (school) value = trimFields(value.replace(schoolPattern, ""));
    const nameMatch = /^([^\s·:|,/;()[\]\-]+)(?=$|[\s·:|,/;-])/.exec(value);
    if (!nameMatch) {errors.push(line + "행 · 학생 이름과 단어 범위를 확인해 주세요."); continue;}
    const name = nameMatch[1];
    const candidates = students.filter(s => s.name === name && (!school || s.school === school));
    if ((!candidates.length && !/^[가-힣]{2,5}$/.test(name)) || candidates.length > 1) {
      errors.push(line + "행 · " + (candidates.length > 1 ? "동명이인 앞에 학교를 적어 주세요." : "학생 이름을 확인해 주세요."));
      continue;
    }
    current = {line, name, school: school || candidates[0]?.school || "", book: match?.key || sectionBook, range: trimFields(value.slice(name.length))};
  }
  finish();
  if (groups.size > 100) errors.push("한 번에 학생·교재 100건까지 출력할 수 있어요.");
  const sorted = [...groups.values()].map(group => {
    const key = cats.find(cat => BOOK_IDS[cat.key] === group.bookId)?.key;
    const order = units.filter(unit => unit.category_key === key).sort((a,b) => a.unit_order - b.unit_order);
    const selected = new Set(group.names);
    const names = order.map(unit => unit.label.replace(/^day\s*0*(\d+)$/i, (_, n) => "Day " + String(Number(n)).padStart(2, "0")))
      .filter(name => selected.has(name));
    return {...group, names};
  });
  return {groups: sorted, errors, skipped};
}

export function mountPasteExam({cats, units, students, today, notify, supabase}) {
  const panel = document.createElement("section");
  panel.className = "today-manager paste-exam";
  panel.innerHTML = '<h3><label for="paste-roster">명단·범위 붙여넣기</label></h3>' +
    '<p>이름, 교재 약칭, DAY 번호를 붙여넣으세요. 여러 학생을 한 줄에 이어 써도 돼요. 붙여넣은 범위만 출력하며, 자동 이월까지 포함하려면 날짜별 시험지 출력을 이용하세요.</p>' +
    '<textarea id="paste-roster" rows="3" placeholder="이지수 능률 27   김예시 라이트 3~5   이예시 온보카 7, 9"></textarea>' +
    '<div class="paste-controls today-manager-controls"><label>시험 날짜<input id="paste-date" type="date" required></label>' +
    '<label>공통 단어장<select id="paste-book"><option value="">이름·약칭 자동 인식</option></select></label>' +
    '<button class="pink-button" id="paste-print" type="button" disabled>전체 단어장 출력</button></div>' +
    '<div id="paste-preview" aria-live="polite"></div><details class="alias-manager"><summary>교재 약칭 관리</summary></details>';

  document.querySelector(".admin-intro").after(panel);
  const find = id => panel.querySelector("#" + id);
  const input = find("paste-roster"), book = find("paste-book"), date = find("paste-date");
  const button = find("paste-print"), preview = find("paste-preview");
  for (const category of cats) book.add(new Option(category.name, category.key));
  date.value = today;
  let ready = [], customAliases = [];
  function render() {
    ready = [];
    preview.replaceChildren();
    button.disabled = true;
    if (!input.value.trim()) return;
    const {groups, errors, skipped} = parseExamText(input.value, {cats, units, students, date: date.value, defaultBook: book.value, customAliases});
    if (!date.value || !/^\d{4}-\d{2}-\d{2}$/.test(date.value)) errors.push("시험 날짜를 선택해 주세요.");
    const summary = document.createElement("strong");
    summary.textContent = "시험지 " + groups.length + "건 인식" + (skipped.length ? " · 미배정 " + skipped.length + "건 제외" : "") + (errors.length ? " · 확인할 항목 " + errors.length + "건" : "");
    preview.append(summary);
    const list = document.createElement("ul");
    for (const message of errors) {
      const item = document.createElement("li");
      item.className = "paste-error";
      item.textContent = message;
      list.append(item);
    }
    for (const group of groups) {
      const item = document.createElement("li");
      const label = cats.find(cat => BOOK_IDS[cat.key] === group.bookId)?.name;
      item.textContent = [group.school, group.name, label, group.names.join(", ")].filter(Boolean).join(" · ");
      list.append(item);
    }
    preview.append(list);
    if (!errors.length && groups.length) { ready = groups; button.disabled = false; }
  }
  input.oninput = book.onchange = date.oninput = date.onchange = render;
  button.onclick = () => { if (ready.length) openExamPrint(ready, notify); };
  mountAliasManager(panel.querySelector(".alias-manager"), {cats, supabase, notify, onChange(rows) {
    customAliases = rows;
    render();
  }});

}
