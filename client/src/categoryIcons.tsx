import type { ReactNode } from "react";
import type { Category } from "@shared/expense";

// Stroke icons on a 24x24 grid, drawn like the ones in components.tsx. Shapes for food, groceries,
// transport, home, stay and fun come from the design canvas; shopping, health and other are drawn here.
const paths: Record<Category, ReactNode> = {
  food: (
    <>
      <path d="M7 3v8a2 2 0 0 0 2 2v8M11 3v8a2 2 0 0 1-2 2M7 3v5M11 3v5" />
      <path d="M17 21V3c-2 0-3 2.5-3 6s1 4 3 4" />
    </>
  ),
  groceries: (
    <>
      <path d="M5 8h14l-1 13H6z" />
      <path d="M9 8V6a3 3 0 0 1 6 0v2" />
    </>
  ),
  transport: (
    <>
      <path d="M5 17h14v-4l-2-5H7l-2 5z" />
      <path d="M3 13h18" />
      <circle cx="7.5" cy="17.5" r="1.5" />
      <circle cx="16.5" cy="17.5" r="1.5" />
    </>
  ),
  home: (
    <>
      <path d="M3 10.5 12 4l9 6.5V20H3z" />
      <path d="M9 20v-6h6v6" />
    </>
  ),
  stay: (
    <>
      <path d="M3 18V6M3 13h18v5M21 13a4 4 0 0 0-4-4h-6v4" />
      <circle cx="7" cy="10" r="1.5" />
    </>
  ),
  fun: (
    <>
      <path d="M3 8a2 2 0 0 0 0 4v0a2 2 0 0 1 0 4v2h18v-2a2 2 0 0 1 0-4 2 2 0 0 1 0-4V6H3z" />
      <path d="M14 6v12" />
    </>
  ),
  shopping: (
    <>
      <path d="M3 4h2l2.4 11h10.2L20 8H6.2" />
      <circle cx="9" cy="19.5" r="1.3" />
      <circle cx="17" cy="19.5" r="1.3" />
    </>
  ),
  health: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="4" />
      <path d="M12 8v8M8 12h8" />
    </>
  ),
  other: (
    <>
      <circle cx="6" cy="12" r="1.3" />
      <circle cx="12" cy="12" r="1.3" />
      <circle cx="18" cy="12" r="1.3" />
    </>
  ),
};

export function CategoryIcon({ category, size }: { category: Category; size?: number }) {
  return (
    <svg className="i" viewBox="0 0 24 24" aria-hidden="true" style={size ? { width: size, height: size } : undefined}>
      {paths[category]}
    </svg>
  );
}
