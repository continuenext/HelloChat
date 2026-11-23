#!/usr/bin/env bash
# M1 端到端测试：注册 -> 搜索 -> 好友申请 -> 接受 -> 建会话 -> 发消息/幂等 -> 未读/已读 -> 拉黑 -> 删好友
set -uo pipefail

BASE="${BASE:-http://127.0.0.1:8080}"
PASS=0
FAIL=0

ok() { PASS=$((PASS + 1)); echo "PASS  $1"; }
bad() { FAIL=$((FAIL + 1)); echo "FAIL  $1 ${2:-}"; }
check() { if [ "$2" = "$3" ]; then ok "$1"; else bad "$1" "(expected=$3 actual=$2)"; fi; }
jsonval() {
  python3 -c "import json,sys;d=json.load(sys.stdin);v=$1;print('' if v is None else v)"
}

suffix=$(date +%s)
alice="e2e_alice_$suffix"
bob="e2e_bob_$suffix"
password="e2epass123"

echo "== 注册 =="
RA=$(curl -s -X POST "$BASE/api/v1/auth/register" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$alice\",\"password\":\"$password\",\"nickname\":\"Alice\"}")
AT=$(echo "$RA" | jsonval "d['data']['accessToken']")
check "注册 Alice" "$(echo "$RA" | jsonval "d['code']")" "0"

RB=$(curl -s -X POST "$BASE/api/v1/auth/register" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$bob\",\"password\":\"$password\",\"nickname\":\"Bob\"}")
BT=$(echo "$RB" | jsonval "d['data']['accessToken']")
check "注册 Bob" "$(echo "$RB" | jsonval "d['code']")" "0"

UID_A=$(curl -s "$BASE/api/v1/users/me" -H "Authorization: Bearer $AT" | jsonval "d['data']['id']")
UID_B=$(curl -s "$BASE/api/v1/users/me" -H "Authorization: Bearer $BT" | jsonval "d['data']['id']")

echo "== 用户搜索 =="
SR=$(curl -s "$BASE/api/v1/users/search?keyword=$bob" -H "Authorization: Bearer $AT")
FOUND=$(echo "$SR" | python3 -c "import json,sys;d=json.load(sys.stdin);print(sum(1 for u in (d.get('data') or []) if u['username']=='$bob'))")
check "搜索到 Bob" "$FOUND" "1"

echo "== 好友申请 =="
HTTP=$(curl -s -o /tmp/e2e_fr.json -w "%{http_code}" -X POST "$BASE/api/v1/friends/requests" \
  -H "Authorization: Bearer $AT" -H 'Content-Type: application/json' \
  -d "{\"toUserId\":\"$UID_B\",\"message\":\"交个朋友\"}")
check "发送好友申请 HTTP" "$HTTP" "200"

INC=$(curl -s "$BASE/api/v1/friends/requests" -H "Authorization: Bearer $BT")
REQ_ID=$(echo "$INC" | python3 -c "import json,sys;d=json.load(sys.stdin);r=[x for x in d['data'] if x['fromUser']['id']=='$UID_A'];print(r[0]['id'] if r else '')")
check "Bob 收到申请" "$([ -n "$REQ_ID" ] && echo yes || echo no)" "yes"

HTTP=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE/api/v1/friends/requests/$REQ_ID/accept" \
  -H "Authorization: Bearer $BT")
check "接受好友申请 HTTP" "$HTTP" "200"

FRIENDS=$(curl -s "$BASE/api/v1/friends" -H "Authorization: Bearer $AT")
HAS=$(echo "$FRIENDS" | python3 -c "import json,sys;d=json.load(sys.stdin);print(sum(1 for f in d['data'] if f['userId']=='$UID_B'))")
check "Alice 好友列表包含 Bob" "$HAS" "1"

echo "== 会话与消息 =="
CONV=$(curl -s -X POST "$BASE/api/v1/conversations/single" -H "Authorization: Bearer $AT" \
  -H 'Content-Type: application/json' -d "{\"peerUserId\":\"$UID_B\"}")
CID=$(echo "$CONV" | jsonval "d['data']['conversationId']")
check "创建单聊会话" "$([ -n "$CID" ] && echo yes || echo no)" "yes"

M1=$(curl -s -X POST "$BASE/api/v1/conversations/$CID/messages" -H "Authorization: Bearer $AT" \
  -H 'Content-Type: application/json' \
  -d "{\"clientMsgId\":\"c1_$suffix\",\"contentType\":\"TEXT\",\"content\":\"你好 Bob\"}")
MID1=$(echo "$M1" | jsonval "d['data']['id']")
SEQ1=$(echo "$M1" | jsonval "d['data']['seq']")
check "第一条消息 seq=1" "$SEQ1" "1"

M1B=$(curl -s -X POST "$BASE/api/v1/conversations/$CID/messages" -H "Authorization: Bearer $AT" \
  -H 'Content-Type: application/json' \
  -d "{\"clientMsgId\":\"c1_$suffix\",\"contentType\":\"TEXT\",\"content\":\"你好 Bob\"}")
MID1B=$(echo "$M1B" | jsonval "d['data']['id']")
SEQ1B=$(echo "$M1B" | jsonval "d['data']['seq']")
check "幂等重发返回同一条消息" "$MID1B/$SEQ1B" "$MID1/$SEQ1"

M2=$(curl -s -X POST "$BASE/api/v1/conversations/$CID/messages" -H "Authorization: Bearer $AT" \
  -H 'Content-Type: application/json' \
  -d "{\"clientMsgId\":\"c2_$suffix\",\"contentType\":\"TEXT\",\"content\":\"第二条消息\"}")
SEQ2=$(echo "$M2" | jsonval "d['data']['seq']")
check "第二条消息 seq=2" "$SEQ2" "2"

echo "== 未读与历史 =="
CL=$(curl -s "$BASE/api/v1/conversations" -H "Authorization: Bearer $BT")
UNREAD=$(echo "$CL" | python3 -c "import json,sys;d=json.load(sys.stdin);c=[x for x in d['data'] if x['conversationId']=='$CID'];print(c[0]['unreadCount'] if c else 'missing')")
check "Bob 未读数=2" "$UNREAD" "2"
LAST=$(echo "$CL" | python3 -c "import json,sys;d=json.load(sys.stdin);c=[x for x in d['data'] if x['conversationId']=='$CID'];print(c[0]['lastMessage']['content'] if c and c[0].get('lastMessage') else '')")
check "会话最后一条消息正确" "$LAST" "第二条消息"

H=$(curl -s "$BASE/api/v1/conversations/$CID/messages?limit=20" -H "Authorization: Bearer $BT")
COUNT=$(echo "$H" | python3 -c "import json,sys;print(len(json.load(sys.stdin)['data']['messages']))")
check "历史消息数量=2" "$COUNT" "2"
ORDER=$(echo "$H" | python3 -c "import json,sys;print(','.join(str(m['seq']) for m in json.load(sys.stdin)['data']['messages']))")
check "历史消息按 seq 升序" "$ORDER" "1,2"

HTTP=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE/api/v1/conversations/$CID/read" \
  -H "Authorization: Bearer $BT" -H 'Content-Type: application/json' -d '{"seq":2}')
check "已读上报 HTTP" "$HTTP" "200"
CL2=$(curl -s "$BASE/api/v1/conversations" -H "Authorization: Bearer $BT")
UNREAD2=$(echo "$CL2" | python3 -c "import json,sys;d=json.load(sys.stdin);c=[x for x in d['data'] if x['conversationId']=='$CID'];print(c[0]['unreadCount'] if c else 'missing')")
check "已读后未读数=0" "$UNREAD2" "0"

echo "== 拉黑 =="
HTTP=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE/api/v1/blacklist/$UID_A" -H "Authorization: Bearer $BT")
check "Bob 拉黑 Alice HTTP" "$HTTP" "200"
HTTP=$(curl -s -o /tmp/e2e_send_blocked.json -w "%{http_code}" -X POST "$BASE/api/v1/conversations/$CID/messages" \
  -H "Authorization: Bearer $AT" -H 'Content-Type: application/json' \
  -d "{\"clientMsgId\":\"c3_$suffix\",\"contentType\":\"TEXT\",\"content\":\"拉黑后消息\"}")
check "拉黑后发送被拒 403" "$HTTP" "403"

HTTP=$(curl -s -o /dev/null -w "%{http_code}" -X DELETE "$BASE/api/v1/blacklist/$UID_A" -H "Authorization: Bearer $BT")
check "解除拉黑 HTTP" "$HTTP" "200"
HTTP=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE/api/v1/conversations/$CID/messages" \
  -H "Authorization: Bearer $AT" -H 'Content-Type: application/json' \
  -d "{\"clientMsgId\":\"c4_$suffix\",\"contentType\":\"TEXT\",\"content\":\"解除后消息\"}")
check "解除拉黑后发送成功" "$HTTP" "200"

echo "== 删除好友 =="
HTTP=$(curl -s -o /dev/null -w "%{http_code}" -X DELETE "$BASE/api/v1/friends/$UID_A" -H "Authorization: Bearer $BT")
check "删除好友 HTTP" "$HTTP" "200"
HTTP=$(curl -s -o /tmp/e2e_send_deleted.json -w "%{http_code}" -X POST "$BASE/api/v1/conversations/$CID/messages" \
  -H "Authorization: Bearer $AT" -H 'Content-Type: application/json' \
  -d "{\"clientMsgId\":\"c5_$suffix\",\"contentType\":\"TEXT\",\"content\":\"删除后消息\"}")
check "删除好友后发送被拒 403" "$HTTP" "403"

echo
echo "========== 结果 =========="
echo "通过 $PASS / $((PASS + FAIL))"
if [ "$FAIL" -gt 0 ]; then
  exit 1
fi
