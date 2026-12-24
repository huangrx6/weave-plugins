import { request, type Entry } from './bridge';

export type Repository = { id: string; name: string; stack: string[]; commands: string[]; entries: string[]; partial: boolean };
export type Template = { id: string; name: string; paths: string[] };
export type ChangePage = { files: string[]; count: number; nextOffset: number | null };
export type Project = {
  id: string;
  version: string;
  name: string;
  goal: string;
  folder: string;
  home: string;
  repos: Repository[];
  mode: 'manual' | 'remind' | 'auto';
  report: string;
  status?: {
    checked: number; total: number; partial: boolean; warnings: string[];
    changes: Array<ChangePage & { id: string; name: string }>;
    impacts?: Array<{ path: string; sources: Array<{ id: string; file: string }> }>;
    issues: Array<{ path: string; reason: string }>;
  };
};
export type Catalog = { projects: Project[]; presets: Template[]; templates: Template[] };
export type PreviewRow = {
  kind: 'home' | 'topic' | 'index' | 'agents';
  path: string; action: '新建' | '保留原文' | '自动维护' | '仅更新托管段'; text: string; warning?: string;
};
export type Preview = { token: string; rows: PreviewRow[] };
export type Call = <T>(method: string, params?: Record<string, unknown>) => Promise<T>;
export const api = (library: string): Call => (method, params) => request(method, { ...params, library });
export const inside = (file: string, folder: string) => !folder || file.startsWith(folder + '/');
export const relative = (file: string, folder: string) => folder && inside(file, folder) ? file.slice(folder.length + 1) : file;
export const join = (folder: string, file: string) => folder ? folder + '/' + file : file;
export const lines = (value: string) => value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
export const markdown = (entries: Entry[], folder: string) =>
  entries.filter(item => item.kind === 'markdown' && inside(item.path, folder)).map(item => relative(item.path, folder));
export const modes = { manual: '手动检查', remind: '提醒我', auto: '自动维护索引' };
export const changes = (p: Project) => p.status ? p.status.total + p.status.issues.length + p.status.warnings.length : 0;
export const proposal = (goal: string, repos: Repository[]) => '请根据我的项目目标设计可复用的知识库目录。先了解需求和约束，最终只输出一个 JSON 对象，name 为模板名，paths 为不含主页的 Markdown 相对路径字符串数组。最多 30 项，不带编号要求，不复制正文，不创建文件。项目目标和技术栈如下：' +
  JSON.stringify({ goal, stack: [...new Set(repos.flatMap(repo => repo.stack))] });
