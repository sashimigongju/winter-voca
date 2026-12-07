const PLATFORM = new URL("https://sashimigongju.github.io/voca-platform/");

export function openExamPrint(groups, notify) {
  if (!groups.length) return notify("출력할 학생 일정이 없습니다.", true);
  if (groups.length > 100) return notify("한 번에 최대 100개 시험지를 보낼 수 있어요. 학교나 학생을 선택해 주세요.", true);

  const url = new URL(PLATFORM);
  url.searchParams.set("onlyone-import", "1");
  if (window.location.origin !== PLATFORM.origin) url.searchParams.set("from", "winter-voca-sites");
  const nonce = crypto.randomUUID();
  const popup = window.open(url.href, "_blank");
  if (!popup) return notify("보카 플랫폼을 열 수 없어요. 팝업을 허용한 뒤 다시 눌러 주세요.", true);

  function finish(message, isError = false) {
    window.clearTimeout(timeout);
    window.removeEventListener("message", receive);
    notify(message, isError);
  }

  function receive(event) {
    if (event.origin !== PLATFORM.origin || event.source !== popup) return;
    if (event.data?.type === "ONLYONE_VOCA_READY_V1") {
      const students = groups.map(({name, bookId, examDate, names}) => ({name, bookId, examDate, names}));
      popup.postMessage({type: "ONLYONE_VOCA_DATA_V1", nonce, students}, PLATFORM.origin);
    } else if (event.data?.type === "ONLYONE_VOCA_RECEIVED_V1" && event.data.nonce === nonce) {
      finish("시험 범위를 전달했어요. 보카 플랫폼에서 시험지를 확인하고 인쇄해 주세요.");
    }
  }

  const timeout = window.setTimeout(() => finish("보카 플랫폼과 연결되지 않았어요. 윈터보카에서 시험지 출력을 다시 눌러 주세요.", true), 45000);
  window.addEventListener("message", receive);
}
