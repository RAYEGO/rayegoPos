import { Badge } from '@/components/ui/badge'

const colors = [
  'border-sky-300 bg-sky-50 text-sky-900 dark:border-sky-700 dark:bg-sky-950 dark:text-sky-200',
  'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200',
  'border-violet-300 bg-violet-50 text-violet-900 dark:border-violet-700 dark:bg-violet-950 dark:text-violet-200',
  'border-teal-300 bg-teal-50 text-teal-900 dark:border-teal-700 dark:bg-teal-950 dark:text-teal-200',
  'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-700 dark:bg-rose-950 dark:text-rose-200',
  'border-indigo-300 bg-indigo-50 text-indigo-900 dark:border-indigo-700 dark:bg-indigo-950 dark:text-indigo-200',
]

export function BranchBadge({ branchId, name }: { branchId: string; name: string }) {
  let hash = 0
  for (const character of branchId) hash = (hash * 31 + character.charCodeAt(0)) >>> 0
  return <Badge variant="outline" className={colors[hash % colors.length]} title={`Sucursal: ${name}`}>
    {name}
  </Badge>
}
