import { Ionicons } from '@expo/vector-icons'

/** Category ticks — the same colours as the ExiWave Connect console. */
const COLORS: Record<string, string> = {
  RETAIL: '#16a34a', RECRUITMENT: '#7c3aed', EDUCATION: '#2563eb', CORPORATE: '#0f766e', REAL_ESTATE: '#b45309', AUTOMOTIVE: '#dc2626',
  LOGISTICS: '#ea580c', HEALTHCARE: '#db2777', BANKING: '#ca8a04', GOVERNMENT: '#1e3a8a', OTHER: '#475569'
}

export function tickColor(category: string | null | undefined, fallback: string): string {
  return (category && COLORS[category]) || fallback
}

/** The verified tick of a business, in its category's colour. */
export function CategoryTick({ category, size = 15, fallback, label }: { category?: string | null; size?: number; fallback: string; label?: string }) {
  return <Ionicons name="checkmark-circle" size={size} color={tickColor(category, fallback)} accessibilityLabel={label} />
}
