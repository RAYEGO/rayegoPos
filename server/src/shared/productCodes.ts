const categoryPrefixEntries: Array<[string, string]> = [
  ['medicamentos', 'MED'], ['analgesicos', 'MED'], ['antibioticos', 'MED'], ['antiinflamatorios', 'MED'],
  ['antihistaminicos', 'MED'], ['cardiovasculares', 'MED'], ['gastrointestinales', 'MED'],
  ['respiratorios', 'MED'], ['vitaminas', 'MED'], ['suplementos', 'MED'],
  ['bebidas', 'BEB'], ['cuidado personal', 'CUI'], ['cuidadopersonal', 'CUI'], ['cuidado_personal', 'CUI'],
  ['higiene', 'HIG'], ['alimentos', 'ALI'], ['dispositivos medicos', 'DIS'], ['dispositivos', 'DIS'],
  ['utiles y papeleria', 'UTL'], ['utiles', 'UTL'], ['papeleria', 'UTL'], ['accesorios', 'ACC'], ['otros', 'OTR'], ['otro', 'OTR'],
]

export const DEFAULT_PRODUCT_CATEGORY_PREFIXES: Readonly<Record<string, string>> = Object.fromEntries(categoryPrefixEntries)

function normalizeText(value: string) {
  return value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').toLowerCase()
}

export function suggestProductCodePrefix(categoryName?: string | null) {
  const clean = normalizeText(categoryName ?? '')
  if (!clean) return 'OTR'
  const match = categoryPrefixEntries.find(([name]) => name === clean)
  if (match) return match[1]
  const tokens = clean.split(/[\s\-_/\\&,]+/).filter(Boolean)
  const guess = tokens.length > 1 ? tokens.slice(0, 3).map((token) => token[0]).join('') : (tokens[0] ?? 'otr').slice(0, 3)
  return guess.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'OTR'
}

export function generateNextProductCode(categoryName: string, existingCodes: Iterable<string>) {
  const prefix = suggestProductCodePrefix(categoryName)
  let max = 0
  const pattern = new RegExp(`^${prefix}-(\\d+)$`, 'i')
  for (const code of existingCodes) {
    const match = pattern.exec(code.trim())
    if (match) max = Math.max(max, Number(match[1]) || 0)
  }
  return `${prefix}-${String(max + 1).padStart(6, '0')}`
}

const unitAbbreviations: Array<{ names: string[]; symbol: string }> = [
  { names: ['unidad', 'unidade'], symbol: 'und' }, { names: ['caja'], symbol: 'cj' },
  { names: ['blister', 'blisters'], symbol: 'bl' }, { names: ['tableta', 'tabletas'], symbol: 'tab' },
  { names: ['capsula', 'capsulas'], symbol: 'cap' }, { names: ['mililitro', 'mililitros'], symbol: 'ml' },
  { names: ['gramo', 'gramos'], symbol: 'g' }, { names: ['kilogramo', 'kilogramos'], symbol: 'kg' },
  { names: ['frasco', 'frascos'], symbol: 'fco' }, { names: ['paquete', 'paquetes'], symbol: 'paq' },
  { names: ['pack', 'pck'], symbol: 'pack' }, { names: ['sobre', 'sobres'], symbol: 'sob' },
  { names: ['ampolla', 'ampollas'], symbol: 'amp' }, { names: ['tubo', 'tubos'], symbol: 'tb' },
  { names: ['jarabe'], symbol: 'jar' }, { names: ['crema'], symbol: 'crm' }, { names: ['pomada'], symbol: 'pom' },
  { names: ['gotero', 'gota', 'gotas'], symbol: 'got' }, { names: ['supositorio', 'supositorios'], symbol: 'sup' },
  { names: ['cucharadita'], symbol: 'cdta' }, { names: ['cucharada'], symbol: 'cda' },
  { names: ['libra', 'libras'], symbol: 'lb' }, { names: ['onza', 'onzas'], symbol: 'oz' },
  { names: ['metro', 'metros'], symbol: 'm' }, { names: ['centimetro', 'centimetros'], symbol: 'cm' },
  { names: ['milimetro', 'milimetros'], symbol: 'mm' }, { names: ['litro', 'litros'], symbol: 'l' },
]

export function suggestUnitSymbol(name: string) {
  const clean = normalizeText(name)
  if (!clean) return ''
  const exactOrPhrase = unitAbbreviations.find(({ names }) => names.some((item) => clean === item || clean.startsWith(`${item} `) || clean.endsWith(` ${item}`)))
  if (exactOrPhrase) return exactOrPhrase.symbol
  const firstWord = clean.split(/\s+/)[0]
  const startsWith = unitAbbreviations.find(({ names }) => names.some((item) => firstWord.startsWith(item)))
  if (startsWith) return startsWith.symbol
  const words = clean.split(/\s+/).filter(Boolean)
  if (words.length > 1) return words.map((word) => word[0]).join('').slice(0, 6)
  const consonants = firstWord.split('').filter((char) => /[a-z]/.test(char) && !'aeiou'.includes(char))
  if (consonants.length >= 2) return consonants.slice(0, 3).join('')
  return firstWord.slice(0, 3)
}
