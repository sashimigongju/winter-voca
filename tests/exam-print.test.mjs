import test from "node:test";
import assert from "node:assert/strict";
import { buildExamPayload, openExamPrint } from "../exam-print.js";
const row={name:"김예시",school:"가온중",bookId:"neunglyulBase",examDate:"2026-12-10",names:["Day 27"]};
const origin="https://sashimigongju.github.io";
const setup=(source=origin)=>{
 const calls=[],notices=[];
 let listener,timer;
 const popup={postMessage:(data,target)=>calls.push({data,target})};
 const host={location:{origin:source},crypto:{randomUUID:()=>"nonce"},open:(url)=>{calls.push({url});return popup;},addEventListener:(_,fn)=>{listener=fn;},removeEventListener:()=>{listener=null;},setTimeout:fn=>{timer=fn;return 1;},clearTimeout:()=>{timer=null;}};
 openExamPrint([row],(...args)=>notices.push(args),host);
 return {calls,notices,popup,emit:(data,from=origin,source=popup)=>listener?.({data,origin:from,source}),expire:()=>timer?.()};
};
test("both sites use the same trusted destination and preserve school",()=>{
 for(const site of [origin,"https://winter-voca.slimcloth16.chatgpt.site"]){
  const t=setup(site),u=new URL(t.calls[0].url);
  assert.equal(u.origin,origin);assert.equal(u.pathname,"/voca-platform/");
  assert.equal(u.searchParams.get("from"),site===origin?null:"winter-voca-sites");
  assert.equal(u.searchParams.has("name"),false);
  t.emit({type:"ONLYONE_VOCA_READY_V1"},"https://example.com");
  assert.equal(t.calls.length,1);
  t.emit({type:"ONLYONE_VOCA_READY_V1"});
  assert.equal(t.calls[1].data.students[0].school,"가온중");
  assert.equal(t.calls[1].target,origin);
  t.emit({type:"ONLYONE_VOCA_RECEIVED_V1",nonce:"nonce"});
  assert.equal(t.notices.length,0);
  t.emit({type:"ONLYONE_VOCA_GENERATED_V1",nonce:"wrong",count:1});
  assert.equal(t.notices.length,0);
  t.emit({type:"ONLYONE_VOCA_GENERATED_V1",nonce:"nonce",count:1});
  assert.match(t.notices[0][0],/생성했어요/);
 }
});
test("receipt without generation is not success",()=>{
 const t=setup();t.emit({type:"ONLYONE_VOCA_READY_V1"});t.emit({type:"ONLYONE_VOCA_RECEIVED_V1",nonce:"nonce"});t.expire();
 assert.equal(t.notices[0][1],true);assert.match(t.notices[0][0],/확인하지 못했어요/);
});
test("receiver errors and invalid data are reported",()=>{
 const t=setup();t.emit({type:"ONLYONE_VOCA_READY_V1"});t.emit({type:"ONLYONE_VOCA_ERROR_V1",nonce:"nonce",message:"범위 오류"});assert.deepEqual(t.notices,[["범위 오류",true]]);
 assert.throws(()=>buildExamPayload([{...row,examDate:"2026-02-30"}],"nonce"));
 assert.throws(()=>buildExamPayload([{...row,names:Array(81).fill("Day 01")}],"nonce"));
 assert.throws(()=>buildExamPayload([{...row,bookId:"bad"}],"nonce"));
});
