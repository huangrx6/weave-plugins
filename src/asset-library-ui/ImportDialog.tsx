import { useRef, useState } from 'react';
import { FileImage, Upload } from 'lucide-react';
import { Dialog, DialogActions } from '../shared/Dialog';
import type { Change } from './bridge';
import { keys, unique, type Asset, type Fields } from './model';
import { prepare } from './imports';

export type Draft = { files?: File[]; edit?: Asset; parent?: Asset; type?: string; topic?: string };
const title = { name: '名称', type: '分类', topic: '子类', style: '风格' };
const stem = (file?: File) => file?.name.replace(/\.[^.]+$/,'').slice(0,100) || '';

export function ImportDialog({ draft, items, change, close, done }: {
  draft: Draft; items: Asset[]; change: Change; close: () => void; done: (message: string, added: boolean) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const { parent,edit } = draft;
  const base = parent || edit;
  const [files,setFiles] = useState<File[]>(draft.files || []);
  const [fields,setFields] = useState<Fields>({
    name:base?.name || stem(files[0]), type:base?.type || draft.type || '插画',
    topic:base?.topic || draft.topic || '未分类', style:base?.style || '未指定',
  });
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const [progress,setProgress] = useState(0);
  const [added,setAdded] = useState(0);
  const [skipped,setSkipped] = useState(0);
  function choose(list: FileList | null) {
    if (!list?.length) return;
    setFiles(Array.from(list));
    setFields({ ...fields, name:parent?.name || stem(list[0]) });
    setError('');
  }
  async function submit() {
    setBusy(true);
    setError('');
    let count = added, duplicates = skipped, completed = 0;
    try {
      if (edit) {
        await change('edit',{ id:edit.id,...fields });
        done('素材信息已更新',false);
        return;
      }
      for (const file of files) {
        setProgress(completed+1);
        const prepared = await prepare(file);
        const result = await change('import',{ ...prepared, ...fields,
          name: files.length === 1 || parent ? fields.name : stem(file), variantOf:parent?.id });
        if (result.duplicate) duplicates++; else count++;
        completed++;
      }
      done('已导入 '+count+' 份素材'+(duplicates ? '，跳过 '+duplicates+' 份重复图片' : ''), count > 0);
    } catch (reason) {
      setError((files[completed]?.name || '')+' '+(reason as Error).message);
      if (completed) {
        setFiles(files.slice(completed));
        setFields({ ...fields, name:parent?.name || stem(files[completed]) });
        setAdded(count);
        setSkipped(duplicates);
      }
    } finally { setBusy(false); }
  }
  return <Dialog title={edit ? '编辑素材' : parent ? '添加同款变体' : '导入图片'} onClose={close} busy={busy} icon={FileImage}>
    <form onSubmit={event => { event.preventDefault(); void submit(); }}>
      <div className="dialog-content">
        {!edit && <>
          <input hidden type="file" ref={input} multiple accept="image/png,image/webp,image/jpeg" aria-label="选择图片"
            onChange={event => choose(event.target.files)} />
          <button type="button" className="pick-files" disabled={busy} onClick={() => input.current?.click()}
            onDrop={event => { event.preventDefault(); event.stopPropagation(); choose(event.dataTransfer.files); }}>
            <Upload /><strong>{files.length > 1 ? '已选择 '+files.length+' 张图片' : files[0]?.name || '点选或拖入图片'}</strong>
            <small>PNG、JPEG、WebP · 单张不超过 10 MB</small>
          </button>
        </>}
        {keys(title).map(key => {
          if (key === 'name' && !edit && !parent && files.length !== 1) return null;
          const suggestions = key === 'name' ? [] : unique(items.filter(a => key !== 'topic' || a.type === fields.type).map(a => a[key]));
          return <label key={key} className="dialog-field">{title[key]}
            <input required disabled={busy} maxLength={key === 'name' ? 100 : 40} value={fields[key]} list={'options-'+key}
              onChange={event => setFields({ ...fields,[key]:event.target.value })} />
            <datalist id={'options-'+key}>{suggestions.map(value => <option value={value} key={value} />)}</datalist>
          </label>;
        })}
        {parent ? <p>与「{parent.name}」并列展示，保留每张原图。</p> : !edit &&
          <p>可以输入新分类。同一子类的同名图片会显示为变体，完全重复的文件会跳过。</p>}
        {busy && files.length > 1 && <progress max={files.length} value={progress} />}
        {added > 0 && <p>已导入 {added} 份，剩余 {files.length} 份。</p>}
        {error && <span role="alert">{error}</span>}
      </div>
      <DialogActions busy={busy} confirm={edit ? '保存' : '导入'} onConfirm={submit} onClose={close}
        disabled={!edit && !files.length || Object.entries(fields).some(([k,v]) => (k !== 'name' || files.length <= 1 || parent) && !v.trim())} />
    </form>
  </Dialog>;
}
