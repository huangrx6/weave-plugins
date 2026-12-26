export function PaneToggle({ expanded, onToggle, name = '侧栏' }: {
  expanded: boolean; onToggle: () => void; name?: string;
}) {
  const label = (expanded ? '收起' : '展开') + name;
  return <button type="button" className="pane-toggle" aria-label={label} title={label}
    aria-expanded={expanded} onClick={onToggle} />;
}
