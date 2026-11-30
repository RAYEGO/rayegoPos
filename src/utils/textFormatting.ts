export function capitalizeInitial(value: string): string {
  return value.replace(/^(\s*)(\p{L})/u, (_match, whitespace: string, firstLetter: string) =>
    `${whitespace}${firstLetter.toLocaleUpperCase('es-PE')}`,
  )
}
