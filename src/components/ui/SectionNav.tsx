import { CaretRight, type Icon } from '@phosphor-icons/react';
import type { ReactNode } from 'react';

export function SectionNav<T extends string>({ label, items, current, onSelect }: {
  label: string;
  items: ReadonlyArray<{ id: T; label: string; icon?: Icon; badge?: ReactNode }>;
  current: T;
  onSelect: (id: T) => void;
}) {
  return (
    <nav className="section-nav" aria-label={label}>
      {items.map(({ id, label: name, icon: Icon, badge }) => (
        <button key={id} type="button" aria-pressed={current === id} onClick={() => onSelect(id)}>
          {Icon && <Icon size={18} weight="duotone" />}
          <span>{name}</span>
          {badge != null && <small>{badge}</small>}
          <CaretRight className="section-pointer" size={13} />
        </button>
      ))}
    </nav>
  );
}
