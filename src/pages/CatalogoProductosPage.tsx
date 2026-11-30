import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { AlertCircle, Check, Download, LoaderCircle, Package, Plus, Save, Search, X } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { useAuth } from '@/hooks/useAuth'
import { CentralCatalogBulkImport } from '@/components/admin-pos/CentralCatalogBulkImport'
import { adminPosService } from '@/services/adminPosService'
import { productsService } from '@/services/productsService'
import type { CentralCatalogProduct, CentralCatalogPresentation } from '@/types/admin-pos'
import { generateNextProductCode, suggestUnitSymbol } from '@shared/productCodes'
import { capitalizeInitial } from '@/utils/textFormatting'

type CatalogForm = Omit<CentralCatalogProduct, 'id' | 'createdAt' | 'updatedAt' | 'descargado'>
const emptyForm: CatalogForm = {
  codigo: '', nombre: '', descripcion: '', concentracion: '', codigoBarras: '', registroSanitario: '',
  categoria: 'Medicamentos', tipoComercial: 'Medicamento', principioActivo: '', laboratorio: '',
  unidadBaseNombre: 'Unidad', unidadBaseSimbolo: 'und',
  presentaciones: [{ nombre: 'Unidad', factor: 1, permiteCompra: true, permiteVenta: true }],
  requiereReceta: false, esControlado: false, activo: true,
}

export function CatalogoProductosPage() {
  const { session } = useAuth()
  const accessToken = session?.accessToken ?? ''
  const isPlatformAdmin = session?.user.roles.includes('ADMIN_POS') ?? false
  const [rows, setRows] = useState<CentralCatalogProduct[]>([])
  const [form, setForm] = useState<CatalogForm>(emptyForm)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [importingId, setImportingId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const unitSymbolEditedRef = useRef(false)

  async function load() {
    if (!accessToken) return
    setLoading(true)
    try { setRows(isPlatformAdmin ? await adminPosService.getCentralCatalog(accessToken) : await productsService.getCentralCatalog(accessToken)) }
    catch (cause) { toast.error(cause instanceof Error ? cause.message : 'No se pudo cargar el catálogo.') }
    finally { setLoading(false) }
  }

  useEffect(() => { void load() }, [accessToken, isPlatformAdmin])

  const filteredRows = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase('es-PE')
    return rows.filter((item) => !normalized || [item.nombre, item.codigo, item.principioActivo, item.concentracion, item.codigoBarras].some((value) => value?.toLocaleLowerCase('es-PE').includes(normalized)))
  }, [rows, query])

  function updateField<K extends keyof CatalogForm>(key: K, value: CatalogForm[K]) { setForm((current) => ({ ...current, [key]: value })) }
  useEffect(() => {
    if (unitSymbolEditedRef.current) return
    const symbol = suggestUnitSymbol(form.unidadBaseNombre)
    setForm((current) => current.unidadBaseSimbolo === symbol ? current : { ...current, unidadBaseSimbolo: symbol })
  }, [form.unidadBaseNombre, editingId])
  function updatePresentation(index: number, update: Partial<CentralCatalogPresentation>) {
    setForm((current) => ({ ...current, presentaciones: current.presentaciones.map((item, i) => i === index ? { ...item, ...update } : item) }))
  }
  function startEdit(item: CentralCatalogProduct) {
    unitSymbolEditedRef.current = item.unidadBaseSimbolo !== suggestUnitSymbol(item.unidadBaseNombre)
    setEditingId(item.id)
    setForm({ ...item, descripcion: item.descripcion ?? '', concentracion: item.concentracion ?? '', codigoBarras: item.codigoBarras ?? '', registroSanitario: item.registroSanitario ?? '', laboratorio: item.laboratorio ?? '' })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  function clearForm() { unitSymbolEditedRef.current = false; setEditingId(null); setForm(emptyForm) }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!form.presentaciones.some((item) => item.factor === 1)) { toast.error('Incluye una presentación base con equivalencia 1.'); return }
    if (!form.presentaciones.some((item) => item.permiteCompra) || !form.presentaciones.some((item) => item.permiteVenta)) { toast.error('Activa al menos una presentación para compra y otra para venta.'); return }
    setSaving(true)
    try {
      const payload = { ...form, codigo: editingId ? form.codigo : undefined }
      const saved = editingId
        ? await adminPosService.updateCentralCatalogProduct(accessToken, editingId, payload)
        : await adminPosService.createCentralCatalogProduct(accessToken, payload)
      toast.success(editingId ? 'Producto central actualizado.' : 'Producto agregado al catálogo.')
      setRows((current) => editingId ? current.map((row) => row.id === saved.id ? saved : row) : [saved, ...current])
      clearForm()
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : 'No se pudo guardar el producto.') }
    finally { setSaving(false) }
  }

  async function importProduct(item: CentralCatalogProduct) {
    setImportingId(item.id)
    try {
      await productsService.importCentralCatalogProduct(accessToken, item.id)
      toast.success('Producto incorporado. Configura sus precios en Productos antes de activarlo para la venta.')
      setRows((current) => current.map((row) => row.id === item.id ? { ...row, descargado: true } : row))
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : 'No se pudo incorporar el producto.') }
    finally { setImportingId(null) }
  }

  const textInput = (key: keyof CatalogForm, label: string, required = false, placeholder = '') => <div className="space-y-1"><Label htmlFor={`catalog-${String(key)}`}>{label}{required ? ' *' : ''}</Label><Input id={`catalog-${String(key)}`} required={required} value={String(form[key] ?? '')} onChange={(event) => updateField(key, event.target.value as CatalogForm[typeof key])} onBlur={(event) => { if (!['codigoBarras', 'registroSanitario'].includes(String(key))) updateField(key, capitalizeInitial(event.currentTarget.value) as CatalogForm[typeof key]) }} placeholder={placeholder} /></div>

  return <div className="mx-auto w-full max-w-[1500px] space-y-5 px-3 py-4 sm:px-5 lg:px-6">
    <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-4 shadow-sm sm:p-5"><div className="flex items-center gap-3"><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-100 text-sky-700"><Package className="h-5 w-5" /></span><div><h1 className="text-2xl font-bold tracking-tight">Catálogo de productos</h1><p className="text-sm text-muted-foreground">{isPlatformAdmin ? 'Administra los productos y presentaciones que las boticas pueden incorporar.' : 'Busca productos centrales e incorpóralos a tu empresa.'}</p></div></div>{isPlatformAdmin ? <CentralCatalogBulkImport accessToken={accessToken} onImported={() => void load()} /> : null}</header>

    {isPlatformAdmin ? <Card className="border-border/70 shadow-sm"><CardHeader><CardTitle className="text-base">{editingId ? 'Editar producto del catálogo' : 'Agregar producto al catálogo'}</CardTitle><CardDescription>Incluye datos maestros y presentaciones. No se cargan precios ni inventario.</CardDescription></CardHeader><CardContent><form onSubmit={save} className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><div className="space-y-1"><Label>{editingId ? 'Código central' : 'Código central automático'}</Label><div className="flex h-10 items-center rounded-md border bg-muted/50 px-3 font-mono text-sm">{editingId ? form.codigo : generateNextProductCode(form.categoria, rows.map((item) => item.codigo))}</div>{!editingId ? <p className="text-xs text-muted-foreground">Se asigna al guardar según la categoría; por ejemplo, MED o BEB.</p> : null}</div>{textInput('nombre', 'Nombre del producto', true)}{textInput('concentracion', 'Concentración')}{textInput('codigoBarras', 'Código de barras')}{textInput('registroSanitario', 'Registro sanitario')}{textInput('categoria', 'Categoría', true)}{textInput('tipoComercial', 'Tipo comercial', true)}{textInput('principioActivo', 'Principio activo', true)}{textInput('laboratorio', 'Laboratorio')}{textInput('unidadBaseNombre', 'Unidad base', true)}<div className="space-y-1"><Label htmlFor="catalog-unidadBaseSimbolo">Símbolo de unidad base</Label><Input id="catalog-unidadBaseSimbolo" required value={form.unidadBaseSimbolo} onChange={(event) => { unitSymbolEditedRef.current = true; updateField('unidadBaseSimbolo', event.target.value) }} placeholder="und, cap, ml" /><p className="text-xs text-muted-foreground">Se sugiere según la unidad; puedes corregirlo.</p></div><div className="space-y-1 sm:col-span-2"><Label htmlFor="catalog-descripcion">Descripción</Label><Input id="catalog-descripcion" value={form.descripcion ?? ''} onChange={(event) => updateField('descripcion', event.target.value)} onBlur={(event) => updateField('descripcion', capitalizeInitial(event.currentTarget.value))} /></div></div>
      <div className="space-y-3 rounded-xl border p-3 sm:p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-semibold">Presentaciones y equivalencias</h3><p className="text-xs text-muted-foreground">Factor indica cuántas unidades base contiene cada presentación.</p></div><Button type="button" variant="outline" size="sm" onClick={() => updateField('presentaciones', [...form.presentaciones, { nombre: '', factor: 1, permiteCompra: false, permiteVenta: false }])} disabled={form.presentaciones.length >= 8}><Plus className="h-4 w-4" />Agregar presentación</Button></div>
        {form.presentaciones.map((item, index) => <div key={`${index}-${item.nombre}`} className="grid items-end gap-2 rounded-lg bg-muted/30 p-3 sm:grid-cols-[minmax(140px,1fr)_120px_auto_auto_auto] sm:gap-3"><div className="space-y-1"><Label>Presentación</Label><Input required value={item.nombre} onChange={(event) => updatePresentation(index, { nombre: event.target.value })} onBlur={(event) => updatePresentation(index, { nombre: capitalizeInitial(event.currentTarget.value) })} placeholder="Caja, blíster, cápsula" /></div><div className="space-y-1"><Label>Unidades base</Label><Input required type="number" min="1" step="1" value={item.factor} onChange={(event) => updatePresentation(index, { factor: Number(event.target.value) })} /></div><label className="flex items-center gap-2 text-sm"><Checkbox checked={item.permiteCompra} onCheckedChange={(checked) => updatePresentation(index, { permiteCompra: checked === true })} />Se compra</label><label className="flex items-center gap-2 text-sm"><Checkbox checked={item.permiteVenta} onCheckedChange={(checked) => updatePresentation(index, { permiteVenta: checked === true })} />Se vende</label><Button type="button" variant="outline" size="icon" aria-label="Quitar presentación" onClick={() => updateField('presentaciones', form.presentaciones.filter((_, i) => i !== index))} disabled={form.presentaciones.length <= 1}><X className="h-4 w-4" /></Button></div>)}
      </div>
      <div className="flex flex-wrap gap-5"><label className="flex items-center gap-2 text-sm"><Checkbox checked={form.requiereReceta} onCheckedChange={(checked) => updateField('requiereReceta', checked === true)} />Requiere receta</label><label className="flex items-center gap-2 text-sm"><Checkbox checked={form.esControlado} onCheckedChange={(checked) => updateField('esControlado', checked === true)} />Producto controlado</label><label className="flex items-center gap-2 text-sm"><Checkbox checked={form.activo} onCheckedChange={(checked) => updateField('activo', checked === true)} />Publicado para empresas</label></div>
      <div className="flex flex-wrap gap-2"><Button type="submit" disabled={saving}>{saving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}{editingId ? 'Guardar cambios' : 'Agregar al catálogo'}</Button>{editingId ? <Button type="button" variant="outline" onClick={clearForm}>Cancelar</Button> : null}</div>
    </form></CardContent></Card> : <Card className="border-amber-300 bg-amber-50/70"><CardContent className="flex gap-3 p-4 text-sm text-amber-950"><AlertCircle className="mt-0.5 h-5 w-5 shrink-0" /><p>Los productos descargados quedan inactivos y sin precio para evitar ventas con importe cero. Luego configura los precios en Productos y activa el producto; el stock se carga por Compras o por la carga inicial de inventario.</p></CardContent></Card>}

    <Card className="border-border/70 shadow-sm"><CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3"><div><CardTitle className="text-base">{isPlatformAdmin ? 'Productos publicados y borradores' : 'Productos disponibles'}</CardTitle><CardDescription>{rows.length} producto(s) en el catálogo</CardDescription></div><div className="relative w-full sm:w-80"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input className="pl-9" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar nombre, código o principio activo" /></div></CardHeader><CardContent className="space-y-3">
      {loading ? <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><LoaderCircle className="h-4 w-4 animate-spin" />Cargando catálogo…</p> : filteredRows.length ? filteredRows.map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 sm:p-4"><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold">{item.nombre}</h3><Badge variant={item.activo ? 'success' : 'outline'}>{item.activo ? 'Publicado' : 'Borrador'}</Badge>{!isPlatformAdmin && item.descargado ? <Badge variant="outline"><Check className="mr-1 h-3 w-3" />En tu empresa</Badge> : null}</div><p className="text-sm text-muted-foreground">{item.codigo} · {item.principioActivo}{item.concentracion ? ` · ${item.concentracion}` : ''}</p><p className="mt-1 text-xs text-muted-foreground">{item.presentaciones.map((presentation) => `${presentation.nombre} × ${presentation.factor}${presentation.permiteCompra ? ' · compra' : ''}${presentation.permiteVenta ? ' · venta' : ''}`).join(' | ')}</p></div>{isPlatformAdmin ? <Button type="button" variant="outline" onClick={() => startEdit(item)}>Editar</Button> : <Button type="button" onClick={() => void importProduct(item)} disabled={!item.activo || item.descargado || importingId !== null}>{importingId === item.id ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}{item.descargado ? 'Ya incorporado' : 'Incorporar producto'}</Button>}</div>) : <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">{rows.length ? 'No hay resultados para la búsqueda.' : 'Todavía no hay productos disponibles.'}</div>}
    </CardContent></Card>
  </div>
}
