import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, FileImage, Upload } from 'lucide-react';
import { Dialog, DialogActions } from '../shared/Dialog';
import { displayName, guidance, labels, limits, review, suggestName, vocabulary } from '../../packages/asset-library/extension/intake.mjs';
import { describe } from '../../packages/asset-library/extension/search.mjs';
import { invoke, type Change } from './bridge';
import { keys, type Asset, type Fields, type PendingImage } from './model';
import { prepare } from './imports';

export type Draft = { files?: File[]; edit?: Asset; parent?: Asset; type?: string; style?:string; purpose?:string };
type Mode = 'manual' | 'authorize' | 'pending';
const placeholders = {name:'如 数据库',type:'选择素材类型',style:'选择画法',purpose:'如 数据与存储、开发与运维',
  topic:'选填，如 远程主机',keywords:'选填，如 database、db、SQL'};

function PendingPreview({ image }: { image:PendingImage }) {
  const [url,show] = useState('');
  useEffect(() => {
    let live = true;
    void invoke<string>('pendingPreview',{ref:image.ref}).then(data => { if (live) show(data); },() => {});
    return () => { live = false; };
  },[image.ref]);
  return <div className="pending-picture">
    {url ? <img src={url} alt="" /> : <FileImage />}
    <div><strong>{image.file}</strong>
      <small>{image.w} × {image.h} · {image.generated ? 'AI 生成' : image.allowPreview ? '已允许查看缩略图' : '仅分享文件名和属性'}</small>
      <small>{image.generated ? '保留至' : '授权至'} {new Date(image.expires).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}</small>
    </div>
  </div>;
}

export function ImportDialog({ draft, items, pending, change, close, done }: {
  draft:Draft; items:Asset[]; pending:PendingImage[]; change:Change; close:() => void; done:(message:string,added:boolean,source?:string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const {parent,edit} = draft;
  const base = parent || edit;
  const terms = useMemo(() => vocabulary(items),[items]);
  const [mode,setMode] = useState<Mode>(!base && !draft.files && pending.length ? 'pending' : 'manual');
  const [ref,select] = useState(pending[0]?.ref || '');
  const current = mode === 'pending' ? pending.find(p => p.ref === ref) ?? pending[0] : undefined;
  useEffect(() => { if (current) select(current.ref); },[current?.ref]);
  const [files,setFiles] = useState<File[]>(draft.files || []);
  const [names,rename] = useState(() => files.map(f => suggestName(f.name)));
  const [allowPreview,allow] = useState(false);
  const [fields,setFields] = useState<Fields>({
    name:base?.name || names[0] || '', type:base?.type || draft.type || '插画',
    topic:base && base.topic !== '未分类' ? base.topic : '',
    style:base?.style === '未指定' ? '' : base?.style || draft.style || '',
    purpose:base ? describe(base).purposes.filter(s => s !== '未分类').join('、') : draft.purpose || '',
    keywords:base?.keywords || '',
  });
  const [revised,revise] = useState<{key:string; fields:Fields}>();
  const [confirmed,confirm] = useState('');
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const [progress,setProgress] = useState(0);
  const [added,setAdded] = useState(0);
  const [skipped,setSkipped] = useState(0);
  const granting = mode === 'authorize';
  const batch = mode === 'manual' && !base && files.length > 1;
  const waiting = mode === 'pending';
  const proposal = current?.proposal;
  const proposalKey = current?.ref + JSON.stringify(proposal);
  const values:Fields = current ? revised?.key === proposalKey ? revised.fields : {
    name:proposal?.name || suggestName(current.file), type:proposal?.type || draft.type || '插画',
    style:proposal?.style || '', purpose:proposal?.purpose || '',
    topic:proposal?.topic === '未分类' ? '' : proposal?.topic || '', keywords:proposal?.keywords || '',
  } : fields;
  const showForm = !granting && (!waiting || current);
  const ready = waiting ? !!current : !!edit || !!files.length;
  const linked = parent || (proposal?.variantOf ? items.find(a => a.id === proposal.variantOf) : undefined);
  const variantOf = linked?.id;
  const previews = useMemo<Partial<ReturnType<typeof review>> & {issue?:string}>(() => {
    if (!showForm || !ready) return {};
    try {
      if (batch) for (const [i,name] of names.entries()) {
        try { displayName(name); } catch (error) { return {issue:'第 '+(i+1)+' 张 · '+(error as Error).message}; }
      }
      const result = review({...values,name:batch ? names[0] : values.name},terms);
      return result;
    } catch (reason) { return {issue:(reason as Error).message}; }
  },[showForm,ready,values,names,batch,terms]);
  const additions = previews.additions || [];
  const confirmation = JSON.stringify([current?.ref,additions]);
  const blocked = !ready || !!previews.issue || (additions.length > 0 && confirmed !== confirmation);
  const sameName = !batch && !linked && !edit && values.name.trim() && items.find(a =>
    a.name.toLowerCase() === values.name.trim().toLowerCase() && describe(a).types.includes(values.type));

  function update(next:Fields) {
    if (current) revise({key:proposalKey,fields:next}); else setFields(next);
    setError('');
  }
  function choose(list:FileList | null) {
    if (!list?.length || busy) return;
    const selected = Array.from(list);
    const suggested = selected.map(f => suggestName(f.name));
    setFiles(selected);
    rename(suggested);
    setFields({...fields,name:parent?.name || suggested[0]});
    allow(false);
    setError('');
  }
  async function submit() {
    if (busy || blocked) return;
    setBusy(true);
    setError('');
    let count = added, duplicates = skipped, completed = 0;
    try {
      const metadata = {...previews.fields,confirmTerms:additions,variantOf};
      if (current) {
        const result = await change('confirmImport',{...metadata,ref:current.ref});
        done(result.duplicate ? '图片已在素材库中' : '已确认入库',!result.duplicate,current.generated ? 'AI 生成' : '本地导入');
        return;
      }
      if (edit) {
        await change('edit',{id:edit.id,...metadata});
        done('素材信息已更新',false);
        return;
      }
      for (const [index,file] of files.entries()) {
        setProgress(index+1);
        const prepared = await prepare(file);
        const result = granting ? await change('authorize',{...prepared,allowPreview}) :
          await change('import',{...prepared,...metadata,name:batch ? names[index] : values.name});
        if (result.duplicate) duplicates++; else count++;
        completed++;
      }
      done((granting ? '已授权 '+count+' 张，回到对话让 AI 整理入库' : '已导入 '+count+' 份素材')+
        (duplicates ? '，跳过 '+duplicates+' 份重复图片' : ''), !granting && count > 0);
    } catch (reason) {
      setError((waiting ? '' : files[completed]?.name || '')+' '+(reason as Error).message);
      if (completed) {
        setFiles(files.slice(completed));
        rename(names.slice(completed));
        setFields({...fields,name:parent?.name || names[completed]});
        setAdded(count);
        setSkipped(duplicates);
      }
    } finally { setBusy(false); }
  }
  const action = edit ? '保存' : granting ? '授权所选图片' : waiting ? '确认入库' : '导入';
  return <Dialog title={edit ? '编辑素材' : parent ? '添加同款变体' : '导入图片'} onClose={close} busy={busy} icon={FileImage}>
    <form className="intake" onSubmit={event => {event.preventDefault(); void submit();}}>
      <div className="dialog-content">
        {!base && <div className="intake-tabs" role="group" aria-label="入库方式">
          {(['manual','authorize','pending'] as const).map((key,i) =>
            <button type="button" key={key} aria-pressed={mode === key} disabled={busy} onClick={() => {
              if (key === mode) return;
              setMode(key); setError(''); confirm(''); setAdded(0); setSkipped(0); allow(false);
            }}>{['手动填写','交给 AI','待处理 · '+pending.length][i]}</button>)}
        </div>}
        {!edit && !waiting && <>
          <input hidden type="file" ref={input} multiple accept="image/png,image/webp,image/jpeg" aria-label="选择图片"
            onChange={event => { choose(event.target.files); event.target.value = ''; }} />
          <button type="button" className="pick-files" disabled={busy} onClick={() => input.current?.click()}
            onDrop={event => { event.preventDefault(); event.stopPropagation(); choose(event.dataTransfer.files); }}>
            <Upload /><strong>{files.length > 1 ? '已选择 '+files.length+' 张图片' : files[0]?.name || '点选或拖入图片'}</strong>
            <small>PNG、JPEG、WebP · 单张不超过 10 MB</small>
          </button>
        </>}
        {granting && <>
          <p>AI 在当前对话生成的图片，直接让它存入素材库即可。下面的授权只用于本地文件。</p>
          {files.length > 1 && <ul className="grant-files">{files.map((file,i) => <li key={i}>{file.name}</li>)}</ul>}
          <p>授权后，能使用此插件的 AI 会话可在 24 小时内查看所选图片的文件名和属性，并按已有分类直接入库。新增分类、风格、用途或系列需要你确认。</p>
          <label className="accept"><input type="checkbox" checked={allowPreview} disabled={busy}
            onChange={event => allow(event.target.checked)} />允许 AI 查看缩略图，帮助识别画面</label>
          <p>原图副本保存在本机。可在「待处理」中撤销授权，已发送给模型的信息无法收回。待处理图片最多 20 张。</p>
        </>}
        {waiting && (current ? <>
          <select aria-label="待处理图片" value={current.ref} disabled={busy}
            onChange={event => {select(event.target.value);setError('');confirm('');}}>
            {pending.map(p => <option key={p.ref} value={p.ref}>{p.proposal ? '待确认新词' : '已授权'} · {p.file}</option>)}
          </select>
          <PendingPreview image={current} key={current.ref}/>
          <div className="pending-action">
            <small>{current.generated ? '只需核对新分类，也可以改用已有分类' : proposal ? 'AI 建议，可修改后入库' : '等待 AI 整理，也可自行填写'}</small>
            <button type="button" disabled={busy} onClick={async () => {
              setBusy(true);
              try { await change('revoke',{ref:current.ref}); setError(''); }
              catch (reason) { setError((reason as Error).message); }
              finally { setBusy(false); }
            }}>{current.generated ? '放弃入库' : '撤销授权'}</button>
          </div>
        </> : <p>暂无待处理图片。AI 生成的图片可直接入库，遇到新分类会在这里等你确认。</p>)}
        {showForm && <>
          <details className="intake-guide">
            <summary><BookOpen />入库规则 · 名称只写主体或功能</summary>
            {Object.values(guidance).map(text => <p key={text}>{text}</p>)}
            <p>相同文件自动跳过。同一分类和系列的同名图片归为变体，原文件名保留。</p>
          </details>
          {batch && <div className="batch-names">{names.map((name,i) =>
            <label key={i} className="dialog-field" title={files[i].name}>{files[i].name}
              <input aria-label={'第'+(i+1)+'张名称'} value={name} placeholder="填写主体名称" disabled={busy}
                maxLength={limits.name} onChange={e => {const next=names.slice(); next[i]=e.target.value; rename(next);setError('');}}/>
            </label>)}</div>}
          {keys(labels).map(key => {
            if (key === 'name' && (batch || !ready)) return null;
            const options = key === 'name' || key === 'keywords' ? [] : Array.from(terms[key].values()) as string[];
            return <label key={key} className={'dialog-field field-'+key}>{labels[key]}
              <input disabled={busy} maxLength={limits[key]} value={values[key] || ''} list={'options-'+key}
                placeholder={placeholders[key]} onChange={event => update({...values,[key]:event.target.value})} />
              <datalist id={'options-'+key}>{options.map(value => <option value={value} key={value} />)}</datalist>
            </label>;
          })}
          {linked && <p>与「{linked.name}」并列展示，保留每张原图。</p>}
          {sameName && <div className="pending-action">
            <small>已有「{sameName.name}」· {sameName.style}，重复文件将跳过</small>
            <button type="button" disabled={busy} onClick={() => update({...values,style:sameName.style,
              purpose:describe(sameName).purposes.join('、'),topic:sameName.topic === '未分类' ? '' : sameName.topic})}>沿用分类</button>
          </div>}
          {previews.fields && <p className="intake-summary">{previews.fields.type} / {previews.fields.style} / {previews.fields.purpose}</p>}
          {!!additions.length && <label className="accept"><input type="checkbox" disabled={busy} checked={confirmed === confirmation}
            onChange={event => confirm(event.target.checked ? confirmation : '')} />确认新增{additions.join('、')}</label>}
          {previews.issue && <p role="status">{previews.issue}</p>}
        </>}
        {busy && files.length > 1 && <progress max={files.length} value={progress} />}
        {added > 0 && <p>已处理 {added} 份，剩余 {files.length} 份。</p>}
        {error && <span role="alert">{error}</span>}
      </div>
      <DialogActions busy={busy} confirm={action} onConfirm={submit} onClose={close} disabled={blocked}/>
    </form>
  </Dialog>;
}
