/** Regla del padrón: una persona jurídica se identifica con RUC. */
export function isSupplierDocumentAllowed(personType: string, documentType: string): boolean {
  return personType !== 'JURIDICA' || documentType === 'RUC'
}

type SupplierDocumentRule = {
  maxLength: number
  numeric: boolean
  hint: string
  pattern: RegExp
  message: string
}

// Longitudes del catálogo de documentos de SUNAT: DNI/RUC fijos; CE/pasaporte variables.
// https://www2.sunat.gob.pe/pdt/pdtModulos/independientes/p695/TipoDoc.htm
const documentRules: Readonly<Record<string, SupplierDocumentRule>> = {
  DNI: {
    maxLength: 8,
    numeric: true,
    hint: '8 dígitos',
    pattern: /^[0-9]{8}$/,
    message: 'El DNI debe tener exactamente 8 dígitos, sin letras ni espacios.',
  },
  RUC: {
    maxLength: 11,
    numeric: true,
    hint: '11 dígitos',
    pattern: /^[0-9]{11}$/,
    message: 'El RUC debe tener exactamente 11 dígitos, sin letras ni espacios.',
  },
  CE: {
    maxLength: 12,
    numeric: false,
    hint: 'Hasta 12 caracteres: letras, números o guiones',
    pattern: /^(?=.*[A-Za-z0-9])[A-Za-z0-9-]{1,12}$/,
    message: 'El carné de extranjería admite hasta 12 caracteres: letras, números o guiones.',
  },
  PASAPORTE: {
    maxLength: 12,
    numeric: false,
    hint: 'Hasta 12 caracteres: letras, números o guiones',
    pattern: /^(?=.*[A-Za-z0-9])[A-Za-z0-9-]{1,12}$/,
    message: 'El pasaporte admite hasta 12 caracteres: letras, números o guiones.',
  },
  OTRO: {
    maxLength: 15,
    numeric: false,
    hint: 'Hasta 15 caracteres: letras, números o guiones',
    pattern: /^(?=.*[A-Za-z0-9])[A-Za-z0-9-]{1,15}$/,
    message: 'El documento admite hasta 15 caracteres: letras, números o guiones.',
  },
}

export function getSupplierDocumentRule(documentType: string): SupplierDocumentRule | undefined {
  return Object.hasOwn(documentRules, documentType) ? documentRules[documentType] : undefined
}

export function getSupplierDocumentError(documentType: string, documentNumber: string): string | null {
  const rule = getSupplierDocumentRule(documentType)
  if (!rule) return 'Selecciona un tipo de documento válido.'
  const normalizedNumber = documentNumber.trim()
  if (!normalizedNumber) return 'El número de documento es obligatorio.'
  return rule.pattern.test(normalizedNumber) ? null : rule.message
}
