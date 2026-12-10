import { BOOK_IDS } from "./print-range.js";
import { validateImport } from "./exam-contract.js";

const PLATFORM = new URL("https://sashimigongju.github.io/voca-platform/");
const PRIVATE_ORIGIN = "https://winter-voca.slimcloth16.chatgpt.site";
const BOOKS = Object.fromEntries(Object.values(BOOK_IDS).map(id => [id, true]));

export function buildExamPayload(groups, nonce) {
  if (!Array.isArray(groups)) throw new Error("출력할 학생 일정이 없습니다.");
  const students = groups.map(({name, school, bookId, examDate, names}) => ({
    name, bookId, examDate, names, ...(school ? {school} : {}),
  }));
  const data = {type:"ONLYONE_VOCA_DATA_V1", protocol:2, nonce, students};
  if (!validateImport(data, BOOKS)) throw new Error("학생·교재·날짜·범위를 확인해 주세요. 최대 100개 시험지, 시험지당 최대 80개 분류를 전달할 수 있어요.");
  return data;
}

export function openExamPrint(groups, notify, host = window) {
  if (!groups?.length) return notify("출력할 학생 일정이 없습니다.", true);
  let data;
  try { data = buildExamPayload(groups, host.crypto.randomUUID()); }
  catch (error) { return notify(error.message, true); }
  const origin = host.location.origin;
  if (origin !== PLATFORM.origin && origin !== PRIVATE_ORIGIN) {
    return notify("등록되지 않은 윈터보카 주소입니다. 관리자에게 연동 주소를 확인해 주세요.", true);
  }
  const url = new URL(PLATFORM);
  url.searchParams.set("onlyone-import", "1");
  if (origin === PRIVATE_ORIGIN) url.searchParams.set("from", "winter-voca-sites");
  let popup, timeout, sent = false, received = false, finished = false;

  function finish(message, isError = false) {
    if (finished) return;
    finished = true;
    host.clearTimeout(timeout);
    host.removeEventListener("message", receive);
    notify(message, isError);
  }

  function receive(event) {
    if (!popup || event.origin !== PLATFORM.origin || event.source !== popup) return;
    const reply = event.data;
    if (reply?.type === "ONLYONE_VOCA_READY_V1") {
      if (sent) return;
      try { popup.postMessage(data, PLATFORM.origin); sent = true; }
      catch { finish("시험 범위를 전달하지 못했어요. 다시 시도해 주세요.", true); }
      return;
    }
    if (!sent || reply?.nonce !== data.nonce) return;
    if (reply.type === "ONLYONE_VOCA_RECEIVED_V1") {
      received = true;
    } else if (reply.type === "ONLYONE_VOCA_GENERATED_V1" && reply.count === data.students.length) {
      finish(reply.count + "개 학생·교재 시험지를 생성했어요. 보카 플랫폼에서 확인 후 인쇄해 주세요.");
    } else if (reply.type === "ONLYONE_VOCA_ERROR_V1") {
      finish(typeof reply.message === "string" ? reply.message : "시험지 생성에 실패했어요. 보카 플랫폼에서 오류를 확인해 주세요.", true);
    }
  }

  host.addEventListener("message", receive);
  timeout = host.setTimeout(() => finish(received
    ? "범위는 전달했지만 시험지 생성 완료를 확인하지 못했어요. 보카 플랫폼에서 결과를 확인해 주세요."
    : "보카 플랫폼과 연결되지 않았어요. 팝업과 배포 상태를 확인한 뒤 다시 눌러 주세요.", true), 45000);
  try { popup = host.open(url.href, "_blank"); }
  catch { finish("보카 플랫폼을 열 수 없어요. 팝업 설정을 확인해 주세요.", true); return; }
  if (!popup) finish("팝업이 차단됐어요. 팝업을 허용한 뒤 다시 눌러 주세요.", true);
}
