const aliases = {
  "onlyone-voca": ["온리원보카", "온리원", "온보카"],
  "neungyul-basic": ["능률보카 기본(어원편)", "능률보카(어원편)", "능률보카 어원편", "능률보카 어원편 기본", "능률보카", "그냥 능률", "능률", "능률보카 기본", "능률 기본", "어원편 기본", "기본"],
  "neungyul-light": ["능률보카 라이트", "능률 라이트", "라이트", "lite"],
  "neungyul-headwords": ["능률보카 표제어", "능률 표제어", "표제어"],
  "priority-beginner": ["우선순위(비기너)", "우선순위 비기너", "우선순위", "비기너"],
};
const clean = value => String(value ?? "").normalize("NFKC").replace(/\u200b/g, "").trim();
export const aliasKey = value => clean(value).replace(/\s+/g, "").toLowerCase();
export function bookDictionary(cats, custom) {
  const words = new Map();
  for (const book of cats) {
    const names = [book.name, ...(aliases[book.key] || []),
      ...custom.filter(row => row.category_key === book.key).map(row => row.alias)];
    for (const name of names) words.set(aliasKey(name), book.key);
  }
  return words;
}

export function aliasProblem(value, categoryKey, cats, custom) {
  if (!/^[가-힣a-z][가-힣a-z\d ]{0,31}$/i.test(value) ||
      /^(?:day\d*|완료|미완료|미배정|복습|출력|단어장|범위|학생|이름)$/i.test(aliasKey(value))) {
    return "약칭은 한글이나 영문으로 시작하는 32자 이내의 이름으로 적어 주세요.";
  }
  const existing = bookDictionary(cats, custom).get(aliasKey(value));
  if (!existing) return "";
  return existing === categoryKey ? "이미 이 교재의 약칭이에요."
    : "이미 " + cats.find(cat => cat.key === existing).name + "에 쓰는 약칭이에요.";
}

export function mountAliasManager(details, {cats, supabase, notify, onChange}) {
  details.insertAdjacentHTML("beforeend",
    '<form class="alias-fields today-manager-controls"><label>교재<select name="book"></select></label>' +
    '<label>새 약칭<input name="alias" maxlength="32" placeholder="예: 온단어" required></label>' +
    '<button type="submit" class="pink-outline">약칭 추가</button></form>' +
    '<p class="alias-defaults"></p><ul class="alias-list"></ul><p class="alias-status" role="status"></p>' +
    '<button type="button" class="tiny-button alias-retry" hidden>약칭 다시 불러오기</button>');
  const form = details.querySelector("form");
  const book = form.elements.book, input = form.elements.alias;
  const save = form.querySelector("button"), list = details.querySelector("ul");
  const status = details.querySelector(".alias-status"), retry = details.querySelector(".alias-retry");
  for (const cat of cats) book.add(new Option(cat.name, cat.key));
  let rows = [], loaded = false, busy = false, sequence = 0;

  function display() {
    details.querySelector(".alias-defaults").textContent = "기본 약칭 · " + (aliases[book.value] || []).join(", ");
    save.disabled = !loaded || busy;
    list.replaceChildren();
    for (const row of rows.filter(item => item.category_key === book.value)) {
      const item = document.createElement("li");
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "tiny-button";
      remove.textContent = "삭제";
      remove.setAttribute("aria-label", row.alias + " 약칭 삭제");
      remove.disabled = busy || !loaded;
      remove.onclick = () => update(row);
      item.append(row.alias, " ", remove);
      list.append(item);
    }
  }

  async function refresh() {
    const id = ++sequence;
    try {
      const {data, error} = await supabase.from("vocab_book_aliases").select("alias,alias_key,category_key").order("alias");
      if (id !== sequence) return;
      if (error) throw error;
      rows = data;
      loaded = true;
      retry.hidden = true;
      onChange(rows);
    } catch {
      if (id !== sequence) return;
      loaded = false;
      status.textContent = "저장된 약칭을 불러오지 못했어요. 다시 불러와 주세요.";
      retry.hidden = false;
    }
    display();
  }

  async function update(remove) {
    if (!loaded || busy) return;
    const alias = clean(input.value).replace(/\s+/g, " "), categoryKey = book.value;
    const problem = remove ? "" : aliasProblem(alias, categoryKey, cats, rows);
    if (problem) {status.textContent = problem; return;}
    busy = true;
    display();
    let message;
    try {
      const table = supabase.from("vocab_book_aliases");
      const result = remove
        ? await table.delete().eq("alias_key", remove.alias_key).eq("category_key", remove.category_key).select("alias_key").single()
        : await table.insert({alias, category_key:categoryKey}).select("alias_key").single();
      if (result.error) throw result.error;
      if (!remove && clean(input.value).replace(/\s+/g, " ") === alias) input.value = "";
      message = remove ? "약칭을 삭제했어요." : "약칭을 저장했어요.";
    } catch (error) {
      message = error.code === "23505" ? "다른 관리자가 이미 등록한 약칭이에요." : "약칭을 저장하지 못했어요. 다시 시도해 주세요.";
    }
    await refresh();
    busy = false;
    if (loaded) status.textContent = message;
    else notify(message);
    display();
  }
  form.onsubmit = event => {event.preventDefault(); void update();};
  book.onchange = () => {if (loaded) status.textContent = ""; display();};
  retry.onclick = () => {status.textContent = ""; void refresh();};
  details.ontoggle = () => {if (details.open && !busy) {status.textContent = ""; void refresh();}};
  display();
  void refresh();
}
