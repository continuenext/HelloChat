import { esc } from '../core/dom.js';
import { avatarHtml } from '../core/avatar.js';
import { showToast } from '../core/ui.js';
import { defaultAiMessages } from '../core/storage.js';

export function createSettingsFeature(deps) {
  const {
    state, local, saveLocal, server, applyMe, render,
    refreshConversations, handleLoadError, walletText, connectionLabel
  } = deps;

  function settingsViewHtml() {
    const blackRows = state.blacklistUsers.map((entry) =>
      '<div class="blacklist-row"><div class="blacklist-left">' + avatarHtml(entry, 'sm') +
        '<span>' + esc(entry.name) + (entry.username ? ' (@' + esc(entry.username) + ')' : '') + '</span></div>' +
        '<button class="btn-soft" data-action="unblock-friend" data-friend="' + entry.id + '">解除</button></div>'
    ).join('');
    const canManageKb = state.me.role === 'ADMIN'
      || (state.contacts.groups || []).some((group) =>
        group.myRole === 'OWNER' || group.myRole === 'ADMIN');

    return '<div class="settings-view">' +
      '<header class="chat-head"><div class="chat-head-left">' +
        '<button class="icon-btn mobile-back" data-action="mobile-back" aria-label="返回">‹</button>' +
        '<div class="who"><div class="who-text"><div class="who-name">设置</div>' +
        '<div class="who-sub">账号、外观与连接状态</div></div></div></div></header>' +
      '<div class="settings-scroll"><div class="settings-inner">' +
        '<div class="profile-card">' + avatarHtml(state.me, 'lg') +
          '<div class="profile-info"><div class="profile-name">' + esc(state.me.name) + '</div>' +
            '<div class="profile-id">HelloChat ID: ' + esc(state.me.id) + ' · @' + esc(state.me.username) + '</div>' +
            '<div class="profile-sig">' + esc(state.me.signature || '这个人很懒，什么都没写') + '</div></div>' +
          '<div class="profile-actions">' +
            '<button class="btn-soft" data-action="edit-profile">编辑昵称</button>' +
            '<button class="btn-soft" data-action="edit-avatar">更换头像</button>' +
          '</div></div>' +

        '<div class="setting-card"><h4>在线状态</h4>' +
          '<div class="setting-row"><div><div class="setting-label">当前状态</div>' +
            '<div class="setting-sub">' + (state.me.presenceMode === 'BUSY' ? '忙碌：好友会看到忙碌标识' : '在线：正常接收消息和提醒') + '</div></div>' +
            '<button class="btn-soft" data-action="toggle-presence-mode">' +
              (state.me.presenceMode === 'BUSY' ? '切换为在线' : '切换为忙碌') + '</button></div>' +
        '</div>' +

        '<div class="setting-card"><h4>登录设备</h4>' +
          '<div class="setting-row"><div><div class="setting-label">设备与登录会话</div>' +
            '<div class="setting-sub">查看当前账号登录的设备，可让其他设备下线</div></div>' +
            '<button class="btn-soft" data-action="open-sessions">管理</button></div>' +
        '</div>' +

        (state.me.role === 'ADMIN'
          ? '<div class="setting-card"><h4>内容审核</h4>' +
            '<div class="setting-row"><div><div class="setting-label">朋友圈举报</div>' +
              '<div class="setting-sub">处理用户举报，可忽略或删除违规动态</div></div>' +
              '<button class="btn-soft" data-action="open-moment-reports">审核</button></div></div>'
          : '') +

        (canManageKb
          ? '<div class="setting-card"><h4>知识库管理</h4>' +
            '<div class="setting-row"><div><div class="setting-label">公共知识库 / 群知识库</div>' +
              '<div class="setting-sub">管理全局库、群库、文件夹和成员权限；个人资料请在 AI 对话的知识库入口管理</div></div>' +
              '<button class="btn-soft" data-action="open-kb-manager">管理</button></div></div>'
          : '') +

        '<div class="setting-card"><h4>消息</h4>' +
          '<div class="setting-row"><div><div class="setting-label">消息收藏</div>' +
            '<div class="setting-sub">查看收藏的文字、图片和文件消息</div></div>' +
            '<button class="btn-soft" data-action="open-favorites">查看</button></div>' +
        '</div>' +

        '<div class="setting-card"><h4>钱包</h4>' +
          '<div class="setting-row"><div><div class="setting-label">零钱余额</div>' +
            '<div class="setting-sub">演示钱包，用于红包收发测试</div></div>' +
            '<div id="walletBalance">' + esc(walletText()) + '</div></div>' +
          '<div class="setting-row"><div><div class="setting-label">演示充值</div>' +
            '<div class="setting-sub">生产环境应关闭，并接入真实支付</div></div>' +
            '<button class="btn-soft" data-action="recharge-wallet">充值</button></div>' +
        '</div>' +

        '<div class="setting-card"><h4>连接</h4>' +
          '<div class="setting-row"><div><div class="setting-label">实时连接</div>' +
            '<div class="setting-sub">' + esc(connectionLabel()) + '</div></div>' +
            '<button class="btn-soft" data-action="reconnect">重新连接</button></div>' +
        '</div>' +

        '<div class="setting-card"><h4>外观</h4>' +
          '<div class="setting-row"><div><div class="setting-label">深色模式</div><div class="setting-sub">跟随你的喜好切换界面主题</div></div>' +
            '<button class="btn-soft" data-action="theme">' + (state.theme === 'dark' ? '切换为浅色' : '切换为深色') + '</button></div>' +
          '<div class="setting-row"><div><div class="setting-label">消息通知</div><div class="setting-sub">新消息提醒（演示开关）</div></div>' +
            '<div class="switch ' + (state.settings.notifications ? 'on' : '') + '" data-action="toggle-notify"></div></div>' +
        '</div>' +

        '<div class="setting-card"><h4>隐私</h4>' +
          (blackRows || '<div class="setting-row"><div><div class="setting-label">黑名单</div><div class="setting-sub">暂无被拉黑的用户</div></div></div>') +
        '</div>' +

        '<div class="setting-card"><h4>数据</h4>' +
          '<div class="setting-row"><div><div class="setting-label">重置本地演示数据</div><div class="setting-sub">重置 AI 对话与头像，不影响账号、聊天和朋友圈</div></div>' +
            '<button class="btn-soft danger" data-action="reset-demo">重置</button></div>' +
        '</div>' +

        '<div class="setting-card"><h4>关于</h4>' +
          '<div class="setting-row"><div class="about-line">HelloChat M3.5 客户端<br>' +
            'Spring Boot 3 · MyBatis-Plus · MySQL · Redis · Netty WebSocket · Outbox<br>' +
            '当前：好友 / 单聊 / 群聊 / 朋友圈 / 红包 / 钱包 / 实时消息 / 离线同步 / 通知中心；音视频 M4，AI M5。' +
          '</div></div>' +
        '</div>' +

        '<button class="btn-danger-ghost" data-action="logout">退出登录</button>' +
        '<p style="text-align:center;font-size:10.5px;color:var(--muted);margin-top:14px">HelloChat · A learning-first IM project</p>' +
      '</div></div></div>';
  }


  async function editProfile() {
    const name = prompt('输入新的昵称', state.me.name);
    if (name === null) return;
    const nickname = name.trim();
    if (!nickname) {
      showToast('昵称不能为空');
      return;
    }
    try {
      const me = await window.HCApi.request('/users/me', {
        method: 'PATCH', body: { nickname }
      });
      server.me = me;
      applyMe(me);
      render();
      showToast('昵称已更新');
    } catch (e) {
      handleLoadError(e);
    }
  }

  function editAvatar() {
    const emoji = prompt('输入一个 emoji 作为头像', state.me.emoji);
    if (!emoji || !emoji.trim()) return;
    local.meEmoji = emoji.trim().slice(0, 4);
    saveLocal();
    state.me.emoji = local.meEmoji;
    render();
    showToast('头像已更新（本地）');
  }

  async function resetDemo() {
    if (!confirm('确定重置本地演示数据吗？AI 对话与头像会恢复默认，不影响账号、聊天和朋友圈。')) return;
    local.aiMessages = defaultAiMessages();
    const aiChat = state.chats.find((item) => item.type === 'ai');
    if (aiChat) aiChat.messages = local.aiMessages;
    local.meEmoji = '🐳';
    local.notifications = true;
    saveLocal();
    state.me.emoji = local.meEmoji;
    state.settings.notifications = true;
    await refreshConversations().catch(() => {});
    render();
    showToast('本地演示数据已重置');
  }


  return {
    viewHtml: settingsViewHtml,
    editProfile,
    editAvatar,
    resetDemo
  };
}
