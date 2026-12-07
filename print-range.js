export const BOOK_IDS = {
  "onlyone-voca": "onlyone",
  "neungyul-headwords": "neunglyul",
  "neungyul-basic": "neunglyulBase",
  "neungyul-light": "neunglyulLite",
  "priority-beginner": "priorityBeginner",
};

const tidy = value => String(value ?? "").replace(/\s+/g, "").toLowerCase();
const dayNumber = value => Number(/^day\s*0*(\d+)$/i.exec(value)?.[1]) || null;
const dayText = n => "Day " + String(n).padStart(2, "0");

const cleanRange = range => String(range ?? "")
  .replace(/\([^)]*\)/g, "")
  .replace(/\s*(?:복습|[-–]\s*불통)\s*$/u, "")
  .trim();

export function parseDisplayedDays(rangeLabel) {
  const text = cleanRange(rangeLabel);
  if (!/^DAY\s*\d/i.test(text)) return null;
  const input = text.replace(/\bDAY\s*/gi, "");
  const tokens = input.match(/\d{1,3}(?:\s*[-~–—〜～]\s*\d{1,3})?/g) ?? [];
  if (!tokens.length || input.replace(/\d{1,3}(?:\s*[-~–—〜～]\s*\d{1,3})?/g, "").match(/[^\s,/;+&]/)) return null;
  if (/\d{4}/.test(input)) return null;
  const days = new Set();
  for (const token of tokens) {
    const [first, last = first] = token.split(/\s*[-~–—〜～]\s*/).map(Number);
    if (first < 1 || last < first || last > 365) return null;
    for (let day = first; day <= last; day++) days.add(day);
  }
  return [...days];
}

const specialNames = {
  neunglyulBase: {
    "접사에따른혼동어휘": "접사에따른혼동어휘1",
    "ly,s가붙은혼동어휘": "능률ly,s가붙은혼동어휘",
  },
};

export function examCategoryKey(bookId, name) {
  const day = dayNumber(name);
  if (day) return "day" + day;
  const key = tidy(name);
  return specialNames[bookId]?.[key] ?? key;
}

function mixedOrders(text, units, byDay) {
  const specials = units.filter(unit => !dayNumber(unit.label));
  const normalized = tidy(text);
  const exact = specials.find(unit => tidy(unit.label) === normalized);
  if (exact) return [Number(exact.unit_order)];

  // The original plan uses a wrap from the final appendix to the first DAYs.
  const wrap = /^day(.+?)[~〜～–—-]day0*(\d+)$/i.exec(normalized);
  const appendix = specials.find(unit => tidy(unit.label) === wrap?.[1]);
  if (appendix && Number(appendix.unit_order) === Math.max(...units.map(unit => Number(unit.unit_order)))) {
    const last = Number(wrap[2]);
    if (last > 0 && last <= byDay.size) {
      return [Number(appendix.unit_order), ...Array.from({length: last}, (_, i) => byDay.get(i + 1))];
    }
  }

  // Match full appendix labels before splitting since one contains a comma.
  let rest = normalized;
  const selected = [];
  let afterDay = false;
  const longestFirst = [...specials].sort((a,b) => tidy(b.label).length - tidy(a.label).length);
  while (rest) {
    const unit = longestFirst.find(u => rest === tidy(u.label) || rest.startsWith(tidy(u.label) + ","));
    if (!unit) {
      const separator = rest.indexOf(",");
      const segment = separator < 0 ? rest : rest.slice(0, separator);
      const days = parseDisplayedDays(afterDay && /^\d/.test(segment) ? "DAY " + segment : segment);
      if (!days) return null;
      selected.push(...days.map(day => byDay.get(day)));
      afterDay = true;
      rest = separator < 0 ? "" : rest.slice(separator + 1);
      continue;
    }
    selected.push(Number(unit.unit_order));
    afterDay = false;
    rest = rest.slice(tidy(unit.label).length).replace(/^,/, "");
  }
  return selected.length ? selected : null;
}

export function getPrintableNames(schedule, units) {
  const bookUnits = units.filter(u => u.category_key === schedule.category_key);
  if (!bookUnits.some(unit => Number(unit.unit_order) === Number(schedule.unit_order))) {
    throw new Error("단어장 분류를 찾을 수 없습니다. " + schedule.range_label);
  }
  return namesForRange(schedule.range_label, bookUnits, schedule.carry_unit_orders);
}

export function namesForRange(label, bookUnits, carryOrders = []) {
  const byOrder = new Map(bookUnits.map(u => [Number(u.unit_order), u.label]));
  const byDay = new Map(bookUnits.filter(u => dayNumber(u.label)).map(u => [dayNumber(u.label), Number(u.unit_order)]));
  const visibleDays = parseDisplayedDays(label);
  const visibleOrders = visibleDays?.map(day => byDay.get(day)) ?? mixedOrders(cleanRange(label), bookUnits, byDay);
  if (!visibleOrders) throw new Error("수동 지정 범위를 확인해 주세요. " + label);
  const carry = Array.isArray(carryOrders) ? carryOrders.map(Number) : [];
  const orders = [...new Set([...visibleOrders, ...carry])].sort((a, b) => a - b);
  if (orders.some(order => !byOrder.has(order))) throw new Error("단어장에 없는 DAY 범위입니다. " + label);
  return orders.map(order => {
    const label = byOrder.get(order);
    return dayNumber(label) ? dayText(dayNumber(label)) : label;
  });
}

export function normalizeExamRows(rows, students, units, categoryIdMap = BOOK_IDS) {
  const byStudent = new Map(students.map(student => [student.id, student]));
  const groups = new Map();
  for (const row of rows) {
    const student = byStudent.get(row.student_id);
    const bookId = categoryIdMap[row.category_key];
    if (!student || student.active === false || !bookId) throw new Error("학생 또는 단어장 연결을 확인해 주세요.");
    const key = JSON.stringify([student.id, bookId, row.study_date]);
    if (!groups.has(key)) {
      groups.set(key, {name: student.name, school: student.school || "", bookId, examDate: row.study_date, names: []});
    }
    groups.get(key).names.push(...getPrintableNames(row, units));
  }
  const bookRank = ["neunglyulBase", "neunglyulLite", "onlyone", "priorityBeginner", "neunglyul"];
  const unitRank = new Map(units.map(u => [categoryIdMap[u.category_key] + "|" + examCategoryKey(categoryIdMap[u.category_key], u.label), Number(u.unit_order)]));
  const score = (bookId, name) => unitRank.get(bookId + "|" + examCategoryKey(bookId, name)) ?? 999;
  return [...groups.values()]
    .map(group => ({...group, names: [...new Set(group.names)].sort((a, b) => score(group.bookId, a) - score(group.bookId, b))}))
    .sort((a, b) => a.school.localeCompare(b.school, "ko") ||
      a.name.localeCompare(b.name, "ko") || a.examDate.localeCompare(b.examDate) ||
      bookRank.indexOf(a.bookId) - bookRank.indexOf(b.bookId));
}
