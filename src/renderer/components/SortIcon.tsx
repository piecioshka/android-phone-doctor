import { ChevronDown, ChevronsUpDown, ChevronUp } from 'lucide-react';

export type SortDirection = 'none' | 'asc' | 'desc';

const SIZE = 12;
const STROKE = 2;

export function SortIcon({ direction }: { direction: SortDirection }) {
  const props = { size: SIZE, strokeWidth: STROKE, 'aria-hidden': true };
  if (direction === 'asc') {
    return <ChevronUp className="sort-icon sort-icon-active" {...props} />;
  }
  if (direction === 'desc') {
    return <ChevronDown className="sort-icon sort-icon-active" {...props} />;
  }
  return <ChevronsUpDown className="sort-icon sort-icon-idle" {...props} />;
}
