import { jsPDF } from 'jspdf'
import type { WorkspaceReport } from '@shared/reportWorkspace'

export type ReportPdfContext = {
  from: string
  to: string
  branch: string
  user?: string
  turn?: string
  companyName?: string
  logoUrl?: string | null
}

async function logoAsPngDataUrl(logoUrl?: string | null): Promise<{ dataUrl: string; width: number; height: number } | null> {
  if (!logoUrl) return null
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image()
      element.crossOrigin = 'anonymous'
      element.onload = () => resolve(element)
      element.onerror = () => reject(new Error('No se pudo cargar el logo'))
      element.src = logoUrl
    })
    const maxWidth = 240
    const maxHeight = 96
    const ratio = Math.min(1, maxWidth / image.naturalWidth, maxHeight / image.naturalHeight)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio))
    const context = canvas.getContext('2d')
    if (!context) return null
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return { dataUrl: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height }
  } catch {
    return null
  }
}

function dayLabel(value: string) {
  const [year, month, day] = value.slice(0, 10).split('-')
  return year && month && day ? `${day}/${month}/${year}` : value
}

function formatValue(value: string | number | null, format?: string): string {
  if (value === null || value === undefined || value === '') return 'Sin dato'
  if (format === 'money') return new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' }).format(Number(value))
  if (format === 'number') return new Intl.NumberFormat('es-PE', { maximumFractionDigits: 2 }).format(Number(value))
  if (format === 'date') {
    const dateText = String(value)
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateText)) return dayLabel(dateText)
    const date = new Date(dateText)
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString('es-PE', { timeZone: 'America/Lima', dateStyle: 'short', timeStyle: 'short' })
  }
  return String(value).replace(/_/g, ' ')
}

export async function createReportPdf(report: WorkspaceReport, context: ReportPdfContext) {
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  const pageWidth = pdf.internal.pageSize.getWidth()
  const pageHeight = pdf.internal.pageSize.getHeight()
  const margin = 12
  const tableWidth = pageWidth - margin * 2
  let y = margin

  const drawTableHeader = () => {
    const columnCount = report.columns.length + 1
    const widths = Array.from({ length: columnCount }, (_, index) =>
      index === columnCount - 1 ? 24 : (tableWidth - 24) / report.columns.length,
    )
    pdf.setFillColor(240, 244, 247)
    pdf.rect(margin, y, tableWidth, 8, 'F')
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(7.5)
    pdf.setTextColor(45, 58, 68)
    let x = margin + 2
    report.columns.forEach((column, index) => {
      pdf.text(column.label, x, y + 5.2, { maxWidth: widths[index] - 4 })
      x += widths[index]
    })
    pdf.text('Detalle', x, y + 5.2, { maxWidth: widths[columnCount - 1] - 4 })
    y += 8
    return widths
  }

  const logo = await logoAsPngDataUrl(context.logoUrl)
  if (logo) {
    try {
      const logoScale = Math.min(24 / logo.width, 12 / logo.height)
      const logoWidth = logo.width * logoScale
      const logoHeight = logo.height * logoScale
      pdf.addImage(logo.dataUrl, 'PNG', margin, y + (12 - logoHeight) / 2, logoWidth, logoHeight, undefined, 'FAST')
    } catch {
      // El PDF se genera con el nombre de la empresa aunque el logo no sea compatible.
    }
  }
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(15)
  pdf.setTextColor(26, 75, 110)
  pdf.text(context.companyName || 'Rayego POS', margin + (logo ? 29 : 0), y + 7, { maxWidth: tableWidth - (logo ? 29 : 0) })
  y += 15
  pdf.setFontSize(13)
  pdf.setTextColor(30, 41, 51)
  pdf.text(report.title || 'Reporte', margin, y + 5)
  y += 9
  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(8.5)
  pdf.setTextColor(90, 101, 112)
  const metadata = [
    `Período: ${dayLabel(context.from)} - ${dayLabel(context.to)}`,
    `Sucursal: ${context.branch}`,
    ...(context.user ? [`Usuario: ${context.user}`] : []),
    ...(context.turn ? [`Turno: ${context.turn}`] : []),
    `Generado: ${new Date().toLocaleString('es-PE', { timeZone: 'America/Lima' })}`,
  ]
  pdf.text(metadata.join('    |    '), margin, y + 4, { maxWidth: tableWidth })
  y += 10

  if (report.metrics.length) {
    const gap = 3
    const cardWidth = (tableWidth - gap * (report.metrics.length - 1)) / report.metrics.length
    report.metrics.forEach((metric, index) => {
      const x = margin + index * (cardWidth + gap)
      pdf.setDrawColor(220, 226, 231)
      pdf.setFillColor(249, 251, 252)
      pdf.roundedRect(x, y, cardWidth, 17, 2, 2, 'FD')
      pdf.setFont('helvetica', 'normal')
      pdf.setFontSize(7)
      pdf.setTextColor(91, 103, 114)
      pdf.text(metric.label, x + 3, y + 5, { maxWidth: cardWidth - 6 })
      pdf.setFont('helvetica', 'bold')
      pdf.setFontSize(10)
      pdf.setTextColor(31, 41, 51)
      pdf.text(formatValue(metric.value, metric.format), x + 3, y + 12, { maxWidth: cardWidth - 6 })
    })
    y += 21
  }

  if (report.breakdown?.length) {
    pdf.setFont('helvetica', 'bold')
    pdf.setFontSize(8)
    pdf.setTextColor(31, 41, 51)
    pdf.text('Desglose por medio de pago', margin, y + 3)
    y += 6
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(8)
    pdf.setTextColor(65, 75, 85)
    pdf.text(report.breakdown.map((entry) => `${entry.label}: ${formatValue(entry.amount, 'money')}`).join('    |    '), margin, y + 3, { maxWidth: tableWidth })
    y += 8
  }

  if (report.notes.length) {
    pdf.setFont('helvetica', 'italic')
    pdf.setFontSize(7.5)
    pdf.setTextColor(95, 105, 115)
    for (const note of report.notes) {
      const lines = pdf.splitTextToSize(`• ${note}`, tableWidth)
      const noteHeight = lines.length * 3.5
      if (y + noteHeight > pageHeight - margin - 18) {
        pdf.addPage()
        y = margin
      }
      pdf.text(lines, margin, y + 3.5)
      y += noteHeight + 1
    }
    y += 2
  }

  const widths = drawTableHeader()
  report.rows.forEach((row) => {
    const cells = report.columns.map((column) => formatValue(row.values[column.key] ?? null, column.format))
    const fullDetail = row.details?.map((entry) => `${entry.label}: ${formatValue(entry.value, entry.format)}`).join(' · ') || '—'
    const detail = fullDetail.length > 220 ? `${fullDetail.slice(0, 217)}...` : fullDetail
    cells.push(detail)
    const wrapped = cells.map((cell, index) => pdf.splitTextToSize(cell, widths[index] - 5))
    const rowHeight = Math.max(7, ...wrapped.map((lines) => lines.length * 3.4 + 3))
    if (y + rowHeight > pageHeight - margin - 12) {
      pdf.addPage()
      y = margin
      drawTableHeader()
    }
    pdf.setDrawColor(229, 233, 237)
    pdf.line(margin, y + rowHeight, margin + tableWidth, y + rowHeight)
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(7)
    pdf.setTextColor(50, 59, 67)
    let x = margin + 2
    wrapped.forEach((lines, index) => {
      pdf.text(lines, x, y + 4, { maxWidth: widths[index] - 5 })
      x += widths[index]
    })
    y += rowHeight
  })

  const pageCount = pdf.getNumberOfPages()
  for (let page = 1; page <= pageCount; page += 1) {
    pdf.setPage(page)
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(7)
    pdf.setTextColor(120, 128, 136)
    pdf.text(`${report.total} registros · Página ${page} de ${pageCount}`, pageWidth - margin, pageHeight - 6, { align: 'right' })
  }
  return pdf
}
