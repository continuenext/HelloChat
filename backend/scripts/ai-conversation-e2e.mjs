/**
 * AI 多会话 E2E：
 * - 创建/列表/重命名/删除
 * - 消息持久化、清空
 * - 会话默认知识库范围
 * - 跨用户越权访问被拒绝
 * - 非会话 ID 被拒绝
 */
const B=(process.env.BASE || 'http://127.0.0.1:8080') + '/api/v1';
let pass=0,fail=0;
const check=(n,c,d)=>{if(c){pass++;console.log('PASS',n)}else{fail++;console.log('FAIL',n,d||'')}};
async function api(method,path,token,body){
  const headers={}; if(token)headers.Authorization='Bearer '+token;
  if(body!==undefined)headers['Content-Type']='application/json';
  const r=await fetch(B+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
  return {status:r.status,json:await r.json().catch(()=>null)};
}
const s=Date.now();
const r=await api('POST','/auth/register',null,{username:'aic_'+s,password:'aicpass123',nickname:'AIC'});
const token=r.json.data.accessToken;
const r2=await api('POST','/auth/register',null,{username:'aid_'+s,password:'aidpass123',nickname:'AID'});
const token2=r2.json.data.accessToken;
const c=await api('POST','/ai/conversations',token,{title:'新对话'});
check('创建会话',c.json?.code===0 && c.json.data.id,JSON.stringify(c.json));
const cid=String(c.json.data.id);
const list=await api('GET','/ai/conversations',token);
check('会话列表包含新会话',(list.json?.data||[]).some(x=>String(x.id)===cid),JSON.stringify(list.json));
const requestId='idem_'+s;
const chat=await api('POST','/ai/chat',token,{sessionId:cid,clientRequestId:requestId,message:'你好，用一句话介绍你自己'});
check('会话内对话成功',chat.json?.code===0 && Boolean(chat.json.data.answer),JSON.stringify(chat.json));
const duplicate=await api('POST','/ai/chat',token,{sessionId:cid,clientRequestId:requestId,message:'你好，用一句话介绍你自己'});
check('重复请求返回同一回答',duplicate.json?.data?.answer===chat.json?.data?.answer,JSON.stringify(duplicate.json));
const msgs=await api('GET','/ai/conversations/'+cid+'/messages',token);
check('消息已持久化',(msgs.json?.data||[]).length>=2,JSON.stringify(msgs.json?.data));
check('重复请求不重复写消息',(msgs.json?.data||[]).length===2,JSON.stringify(msgs.json?.data));
check('消息角色 user/assistant',(msgs.json?.data||[]).some(m=>m.role==='user')&&(msgs.json?.data||[]).some(m=>m.role==='assistant'),JSON.stringify(msgs.json?.data));
const scope=await api('GET','/ai/chat/scope?sessionId='+cid,token);
check('新会话默认范围',scope.json?.data?.defaultScope===true,JSON.stringify(scope.json));
const renamed=await api('PATCH','/ai/conversations/'+cid,token,{title:'测试会话'});
check('重命名会话',renamed.json?.data?.title==='测试会话',JSON.stringify(renamed.json));
const other=await api('GET','/ai/conversations/'+cid+'/messages',token2);
check('不能读他人会话',other.status===404,String(other.status));
const otherChat=await api('POST','/ai/chat',token2,{sessionId:cid,message:'越权'});
check('不能向他人会话发消息',otherChat.status===404,String(otherChat.status));
const clear=await api('DELETE','/ai/conversations/'+cid+'/messages',token);
check('清空会话消息',clear.json?.code===0,JSON.stringify(clear.json));
const msgs2=await api('GET','/ai/conversations/'+cid+'/messages',token);
check('清空后消息为空',(msgs2.json?.data||[]).length===0,JSON.stringify(msgs2.json));
const del=await api('DELETE','/ai/conversations/'+cid,token);
check('删除会话',del.json?.code===0,JSON.stringify(del.json));
const list2=await api('GET','/ai/conversations',token);
check('删除后列表不含会话',!(list2.json?.data||[]).some(x=>String(x.id)===cid),JSON.stringify(list2.json));
const legacy=await api('POST','/ai/chat',token,{sessionId:'default',message:'hi'});
check('非会话 ID 被拒绝',legacy.status===400||legacy.status===404,String(legacy.status));
console.log('\n结果:',pass,'/',pass+fail);
process.exit(fail?1:0);
