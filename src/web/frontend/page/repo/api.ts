// 仓库详情页（#/repo/<repoKey>）的 API 收口：页面与子卡只消费这里的函数，不直接调 api()。
import { api } from '../../api/client.js';

export {
  listRepos,
  listBoards,
  updateRepo,
  assignBoard,
  bindRef,
  openRepo,
  refSync,
} from '../repos/api.js';

/** 给仓库登记一个任务队列（幂等；工作台按 topicKey 寻址）。 */
export function ensureTopic(cwd: string): Promise<{ key?: string; existed?: boolean }> {
  return api('/api/localtasks/topic', { method: 'POST', body: { cwd } });
}
