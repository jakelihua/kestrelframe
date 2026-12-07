import { parseArgs } from 'node:util';
import { openAccounts } from './accounts.js';

try {
  const { positionals: [command, username, ...extra], values } = parseArgs({
    allowPositionals: true,
    options: { accounts: { type: 'string' } },
  });
  if (!values.accounts || !username || extra.length || !['create', 'reset'].includes(command)) {
    throw new Error('用法：node src/invite.js <create|reset> <用户名> --accounts <数据目录>');
  }
  const accounts = await openAccounts(values.accounts);
  try {
    const { name, code } = accounts.invite(username, command === 'reset');
    console.log('账号：' + name);
    console.log('一次性邀请码（48 小时内有效）：' + code);
  } finally {
    accounts.close();
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
