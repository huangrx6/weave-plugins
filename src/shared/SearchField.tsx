import { useRef } from 'react';
import { Search, X } from 'lucide-react';
import './search.css';

type SearchProps = {
  label: string;
  placeholder?: string;
  value: string;
  onChange: (text: string) => void;
  autoFocus?: boolean;
};

export function SearchField({ label, placeholder, value, onChange, autoFocus }: SearchProps) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="plugin-search">
      <Search aria-hidden />
      <input
        ref={input}
        aria-label={label}
        type="search"
        placeholder={placeholder || label}
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && value && !e.nativeEvent.isComposing) {
            e.preventDefault();
            e.stopPropagation();
            onChange('');
          }
        }}
      />
      {value && (
        <button
          type="button"
          aria-label="清空搜索"
          onClick={() => {
            onChange('');
            input.current?.focus();
          }}
        >
          <X />
        </button>
      )}
    </div>
  );
}
