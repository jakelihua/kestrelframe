const byId = (id) => document.getElementById(id);
const shell = byId('workspace-shell');
const panel = byId('account-panel');
const form = byId('account-form');
const error = byId('account-error');
let changes;
let navigating = false;
let checking = false;

export function reloadAccount() {
  if (navigating) return;
  navigating = true;
  shell.hidden = true;
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
  location.reload();
}

function accountChanged() {
  changes?.postMessage('account-changed');
  reloadAccount();
}

export function accountUnavailable(message) {
  panel.hidden = false;
  byId('account-title').textContent = '暂时无法打开工作台';
  byId('account-description').textContent = '检查服务是否已启动，再试一次。';
  error.textContent = message;
  error.hidden = false;
  byId('account-retry').hidden = false;
}

async function checkAccount(id, request, conceal = false) {
  if (conceal) document.body.classList.add('account-checking');
  if (document.hidden || checking || navigating) return;
  checking = true;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const status = await request('/api/account', undefined, { signal: controller.signal });
    if (status.account?.id !== id) {
      reloadAccount();
      return;
    }
    if (!navigating) {
      panel.hidden = true;
      if (!document.hidden) document.body.classList.remove('account-checking');
    }
  } catch (failure) {
    if (!navigating) {
      document.body.classList.add('account-checking');
      accountUnavailable(controller.signal.aborted ? '登录状态检查超时。' : failure.message);
    }
  } finally {
    clearTimeout(timeout);
    checking = false;
  }
}

export function showAccount(config, request) {
  if (config.mode === 'accounts') {
    if (typeof BroadcastChannel === 'function') {
      changes = new BroadcastChannel('kestrelframe-account');
      changes.addEventListener('message', (event) => {
        if (event.data === 'account-changed') reloadAccount();
      });
    }
    window.addEventListener('pageshow', (event) => {
      if (event.persisted) reloadAccount();
    });
  }
  if (config.account) {
    const recheck = () => checkAccount(config.account.id, request, true);
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', recheck);
    if (document.hidden) recheck();
    setInterval(() => checkAccount(config.account.id, request), 15000);
    const logout = byId('account-logout');
    logout.hidden = false;
    const notice = byId('account-notice');
    logout.addEventListener('click', async () => {
      logout.disabled = true;
      notice.hidden = true;
      try {
        await request('/api/account/logout', {});
        accountChanged();
      } catch (failure) {
        notice.textContent = failure.message;
        notice.hidden = false;
        logout.disabled = false;
      }
    });
    document.body.classList.add('account-mode');
    return;
  }
  panel.hidden = false;
  form.hidden = false;
  const name = byId('account-name');
  const password = byId('account-password');
  const reveal = byId('account-reveal');
  const code = byId('account-code');
  const submit = byId('account-submit');
  const register = byId('account-register');
  const activate = byId('account-activate');
  const back = byId('account-back');
  let operation = 'login';

  function hidePassword() {
    password.type = 'password';
    reveal.textContent = '显示';
    reveal.setAttribute('aria-label', '显示密码');
  }

  function select(next) {
    operation = next;
    const joining = operation !== 'login';
    const usesCode = operation === 'activate';
    byId('account-title').textContent = usesCode ? '使用邀请码' : joining ? '创建你的账号' : '登录工作台';
    byId('account-description').textContent = usesCode ? '输入邀请人发给你的用户名和一次性代码。'
      : joining ? '为你的想法、经历和实验建立一个私人工作区。' : '继续你的对话、档案和副业路线。';
    code.parentElement.hidden = !usesCode;
    code.disabled = !usesCode;
    code.required = usesCode;
    code.value = '';
    password.autocomplete = joining ? 'new-password' : 'current-password';
    password.minLength = joining ? 12 : 0;
    password.value = '';
    hidePassword();
    byId('account-password-hint').hidden = !joining;
    submit.textContent = usesCode ? '确认并登录' : joining ? '注册并登录' : '登录';
    register.hidden = joining || !config.signup;
    activate.hidden = joining;
    back.hidden = !joining;
    error.hidden = true;
    name.focus();
  }

  register.addEventListener('click', () => select('register'));
  activate.addEventListener('click', () => select('activate'));
  back.addEventListener('click', () => select('login'));
  reveal.addEventListener('click', () => {
    if (password.type === 'text') hidePassword();
    else {
      password.type = 'text';
      reveal.textContent = '隐藏';
      reveal.setAttribute('aria-label', '隐藏密码');
    }
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = { username: name.value, password: password.value };
    if (operation === 'activate') data.code = code.value.trim();
    const fields = byId('account-fields');
    fields.disabled = true;
    error.hidden = true;
    try {
      await request('/api/account/' + operation, data);
      form.reset();
      accountChanged();
    } catch (failure) {
      error.textContent = failure.message;
      error.hidden = false;
      fields.disabled = false;
    }
  });
  select('login');
}
