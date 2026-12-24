import { createContext, useContext } from 'react';
import type { Icon } from '@phosphor-icons/react';

export const PageIconContext = createContext<Icon | null>(null);

export function PageMark() {
  const Icon = useContext(PageIconContext);
  return Icon ? <span className="page-mark" aria-hidden="true"><Icon weight="duotone" /></span> : null;
}
