import { BOOK_IDS, namesForRange } from "./print-range.js";
import { openExamPrint } from "./exam-print.js";

const aliases = {
  "onlyone-voca": ["온리원보카", "온리원"],
  "neungyul-basic": ["능률보카 기본(어원편)", "능률보카 어원편 기본", "능률보카 기본", "능률 기본", "어원편 기본", "기본"],
  "neungyul-light": ["능률보카 라이트", "능률 라이트", "라이트", "lite"],
  "neungyul-headwords": ["능률보카 표제어", "능률 표제어", "표제어"],
  "priority-beginner": ["우선순위(비기너)", "우선순위 비기너", "우선순위", "비기너"],
};
const clean = value => String(value ?? "").normalize("NFKC").replace(/\u200b/g, "").trim();
const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const flexible = value => [...clean(value).replace(/\s/g, "")].map(escapeRegex).join("\\s*");
const trimFields = text => text.replace(/^[\s|·,:;/–—\-]+|[\s|·,:;/]+$/g, "");
const header = /^(?:[|\s]*(?:학생명?|이름|학교|학년|교재명?|단어장|단어 범위|범위|DAY|완료|시험지)[\s|·,/]*)+$/i;

export function parseExamText(text, {cats, units, students, date, defaultBook = ""}) {
  const lookup = cats.flatMap(book => [book.name, ...(aliases[book.key] || [])]
    .filter(Boolean).map(name => ({key: book.key, name, match: new RegExp("(^|[\\s·:|,/;\\[(-])(" + flexible(name) + ")(?=$|[\\s·:|,/;\\])(-]|day\\s*\\d)", "i")})))
    .sort((a, b) => b.name.replace(/\s/g, "").length - a.name.replace(/\s/g, "").length);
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
  for (let index = 0; index < lines.length; index++) {
    let value = trimFields(clean(lines[index]).replace(/^\s*(?:[-*•]\s+|\d{1,3}[.)]\s+)/, "").replace(/\*\*/g, ""));
    if (!value || header.test(value) || /^[-:|\s]+$/.test(value) || /^(?:[○✓]|출력|미완료)$/.test(value)) continue;
    const line = index + 1;
    const match = lookup.find(item => item.match.test(value));
    if (match) {
      value = trimFields(value.replace(match.match, "$1").replace(/\[\s*\]|\(\s*\)/g, ""));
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
    const names = order.map(unit => unit.label.replace(/^day\s*0*(\d+)$/i, (_, n) => "Day " + n.padStart(2, "0")))
      .filter(name => selected.has(name));
    return {...group, names};
  });
  return {groups: sorted, errors, skipped};
}

export function mountPasteExam({cats, units, students, today, notify}) {
  const panel = document.createElement("section");
  panel.className = "today-manager paste-exam";
  panel.innerHTML = '<h3><label for="paste-roster">명단·범위 붙여넣기</label></h3>' +
    '<p>학생 이름, 단어장, 범위를 한 줄씩 붙여넣으세요. 엑셀에서 복사한 표도 사용할 수 있어요.</p>' +
    '<textarea id="paste-roster" rows="3" placeholder="김예시  능률 라이트  DAY 03~05&#10;이예시  온리원보카  DAY 07, 09"></textarea>' +
    '<div class="paste-controls today-manager-controls"><label>시험 날짜<input id="paste-date" type="date" required></label>' +
    '<label>공통 단어장<select id="paste-book"><option value="">각 줄에서 인식</option></select></label>' +
    '<button class="pink-button" id="paste-print" type="button" disabled>전체 단어장 출력</button></div>' +
    '<div id="paste-preview" aria-live="polite"></div>';
  document.querySelector(".admin-intro").after(panel);
  const find = id => panel.querySelector("#" + id);
  const input = find("paste-roster"), book = find("paste-book"), date = find("paste-date");
  const button = find("paste-print"), preview = find("paste-preview");
  for (const category of cats) book.add(new Option(category.name, category.key));
  date.value = today;
  let ready = [];
  function render() {
    ready = [];
    preview.replaceChildren();
    button.disabled = true;
    if (!input.value.trim()) return;
    const {groups, errors, skipped} = parseExamText(input.value, {cats, units, students, date: date.value, defaultBook: book.value});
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
}
