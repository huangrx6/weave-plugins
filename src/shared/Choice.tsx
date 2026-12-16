import * as Menu from '@radix-ui/react-dropdown-menu';
import { Check, ChevronDown } from 'lucide-react';
import './choice.css';

type Option = { value: string; label: string; detail?: string; stroke?: number };
type Props = {
  label: string;
  value: string;
  options: readonly Option[];
  onChange: (value: string) => void;
  compact?: boolean;
  disabled?: boolean;
  portal?: HTMLElement | null;
};

export function Choice({ label, value, options, onChange, compact, disabled, portal }: Props) {
  const current = options.find((item) => item.value === value);
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger
        type="button"
        className="plugin-choice"
        data-compact={compact || undefined}
        disabled={disabled || !options.length}
        aria-label={label}
        title={current?.detail || current?.label}
      >
        <span>{current?.label ?? value}</span>
        <ChevronDown aria-hidden />
      </Menu.Trigger>
      <Menu.Portal container={portal}>
        <Menu.Content
          className="plugin-options"
          aria-label={label}
          align="start"
          sideOffset={5}
          collisionPadding={8}
          data-detailed={options.some((item) => item.detail) || undefined}
        >
          <Menu.RadioGroup
            value={value}
            onValueChange={(next) => {
              if (next !== value) onChange(next);
            }}
          >
            {options.map((item) => (
              <Menu.RadioItem
                className="plugin-option"
                key={item.value}
                value={item.value}
                textValue={item.label}
              >
                {item.stroke && <i style={{ height: item.stroke }} />}
                <span>
                  {item.label}
                  {item.detail && <small>{item.detail}</small>}
                </span>
                <Menu.ItemIndicator>
                  <Check aria-hidden />
                </Menu.ItemIndicator>
              </Menu.RadioItem>
            ))}
          </Menu.RadioGroup>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
