import {
  AlignJustify,
  ChartColumn,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Columns2,
  Contrast,
  EyeOff,
  MoonStar,
  PanelLeftClose,
  PanelLeftOpen,
  Rows3,
  Search,
  Settings2,
  SquarePlus,
  Sun,
} from 'lucide';

const icons = {
  alignJustify: AlignJustify,
  chartColumn: ChartColumn,
  check: Check,
  chevronLeft: ChevronLeft,
  chevronRight: ChevronRight,
  chevronsUpDown: ChevronsUpDown,
  columns2: Columns2,
  contrast: Contrast,
  eyeOff: EyeOff,
  moonStar: MoonStar,
  panelLeftClose: PanelLeftClose,
  panelLeftOpen: PanelLeftOpen,
  rows3: Rows3,
  search: Search,
  settings2: Settings2,
  squarePlus: SquarePlus,
  sun: Sun,
};

function serialize(nodes) {
  return nodes.map(([tag, attrs = {}, children = []]) => {
    const props = Object.entries(attrs).map(([key, value]) => ` ${key}="${value}"`).join('');
    return children.length === 0
      ? `<${tag}${props}/>`
      : `<${tag}${props}>${serialize(children)}</${tag}>`;
  }).join('');
}

export function icon(name, className = '') {
  const nodes = icons[name];
  if (nodes == null) return '';
  const slug = name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
  const classes = `lucide lucide-${slug}${className === '' ? '' : ` ${className}`}`;
  return `<svg class="${classes}" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${serialize(nodes)}</svg>`;
}

export function hydrateIcons(root = document) {
  for (const element of root.querySelectorAll('[data-icon]')) {
    element.innerHTML = icon(element.dataset.icon);
  }
}
