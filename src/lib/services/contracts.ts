/**
 * Contracts for the application data layer. Screens depend on these interfaces,
 * implemented by the authenticated Supabase Edge adapter.
 */

import type {
  AccesoCliente,
  Adjunto,
  ArbolYacimiento,
  Certificado,
  Empresa,
  Equipo,
  EstadoTarea,
  ID,
  ListaCatalogo,
  NominaJornada,
  OpcionCatalogo,
  Patron,
  Persona,
  Planta,
  Rol,
  Taller,
  Tarea,
  Usuario,
  Valvula,
  Yacimiento,
} from "@/lib/domain/types"

export type NuevoRegistro<T extends { id: ID }> = Omit<T, "id">
export type Cambios<T extends { id: ID }> = Partial<Omit<T, "id">>

export class ServiceError extends Error {
  constructor(
    message: string,
    readonly code: "not_found" | "conflict" | "invalid" | "unauthorized" | "network" = "invalid",
  ) {
    super(message)
    this.name = "ServiceError"
  }
}

export interface AuthService {
  /** Signs in through Supabase Auth. */
  login(email: string, password: string): Promise<Usuario>
  logout?(): Promise<void> | void
}

export interface EmpresasRepo {
  list(filtro?: { q?: string; incluirInactivas?: boolean }): Promise<EmpresaResumen[]>
  get(id: ID): Promise<Empresa>
  create(data: NuevoRegistro<Omit<Empresa, "creadoEn">> & { creadoEn?: string }): Promise<Empresa>
  update(id: ID, data: Cambios<Empresa>): Promise<Empresa>
  /** Futuro: upload a Supabase Storage (bucket `logos`). */
  setLogo(id: ID, archivo: File | null): Promise<Empresa>
}

export interface EmpresaResumen extends Empresa {
  yacimientos: number
  valvulas: number
  usuarios: number
}

export interface EstructuraRepo {
  arbol(empresaId: ID): Promise<ArbolYacimiento[]>

  createYacimiento(data: NuevoRegistro<Yacimiento>): Promise<Yacimiento>
  updateYacimiento(id: ID, data: Cambios<Yacimiento>): Promise<Yacimiento>
  deleteYacimiento(id: ID): Promise<void>

  createPlanta(data: NuevoRegistro<Planta>): Promise<Planta>
  updatePlanta(id: ID, data: Cambios<Planta>): Promise<Planta>
  deletePlanta(id: ID): Promise<void>

  createEquipo(data: NuevoRegistro<Equipo>): Promise<Equipo>
  updateEquipo(id: ID, data: Cambios<Equipo>): Promise<Equipo>
  deleteEquipo(id: ID): Promise<void>

  getValvula(id: ID): Promise<Valvula>
  createValvula(data: NuevoRegistro<Valvula>): Promise<Valvula>
  updateValvula(id: ID, data: Cambios<Valvula>): Promise<Valvula>
  deleteValvula(id: ID): Promise<void>
}

export interface UsuariosRepo {
  list(filtro?: { rol?: Rol; empresaId?: ID }): Promise<Usuario[]>
  get(id: ID): Promise<Usuario>
  /** Creates a Cliente Cuenta through the identity-admin invitation flow. */
  create(data: NuevoRegistro<Omit<Usuario, "creadoEn">>): Promise<Usuario>
  update(id: ID, data: Cambios<Usuario>): Promise<Usuario>
  delete(id: ID): Promise<void>
  getAccesos(usuarioId: ID): Promise<AccesoCliente[]>
  setAccesos(usuarioId: ID, accesos: Omit<AccesoCliente, "usuarioId">[]): Promise<void>
}

/** Taller con su cuenta de acceso (una por tablet, RN-10). */
export interface TallerConCuenta extends Taller {
  usuarioId: ID
  email: string
  estadoCuenta?: "pendiente" | "activa" | "deshabilitada" | null
}

export interface TalleresRepo {
  list(): Promise<TallerConCuenta[]>
  /**
   * Crea el Taller Móvil. Sin `password` envía la invitación de su Cuenta compartida; con
   * `password` la Cuenta queda activa al instante y no se envía ningún correo.
   */
  create(data: {
    nombre: string
    color: string
    email: string
    password?: string
  }): Promise<TallerConCuenta>
  /** Desactivar el taller deshabilita también su cuenta. */
  update(
    id: ID,
    data: Partial<{ nombre: string; color: string; email: string; activo: boolean }>,
  ): Promise<TallerConCuenta>
  /** Elimina un Taller sin Cuenta ni historial (la base rechaza los demás casos). */
  delete(id: ID): Promise<void>
  /**
   * Agrega la Cuenta de acceso a un Taller que no tiene y lo activa. Mismos modos que `create`:
   * sin `password` invita por email; con `password` la Cuenta queda activa al instante.
   */
  attachAccount(id: ID, data: { email: string; password?: string }): Promise<TallerConCuenta>
}

export interface PersonasRepo {
  list(): Promise<Persona[]>
  create(data: NuevoRegistro<Persona>): Promise<Persona>
  update(id: ID, data: Cambios<Persona>): Promise<Persona>
}

export interface CatalogosRepo {
  /** Opciones activas de una lista, ordenadas (para los formularios). */
  opciones(lista: ListaCatalogo): Promise<OpcionCatalogo[]>
  /** Todas las opciones, incluidas las inactivas (para administrarlas). */
  listar(lista: ListaCatalogo): Promise<OpcionCatalogo[]>
  resumen(): Promise<Record<ListaCatalogo, { total: number; activas: number }>>
  crear(lista: ListaCatalogo, valor: string): Promise<OpcionCatalogo>
  /** No se eliminan opciones: se desactivan, porque los certificados emitidos las referencian. */
  actualizar(
    id: ID,
    data: Partial<Pick<OpcionCatalogo, "valor" | "activo">>,
  ): Promise<OpcionCatalogo>
  reordenar(lista: ListaCatalogo, ids: ID[]): Promise<void>
}

export interface PatronesRepo {
  list(): Promise<Patron[]>
  create(data: NuevoRegistro<Patron>): Promise<Patron>
  update(id: ID, data: Cambios<Patron>): Promise<Patron>
}

export interface FiltroTareas {
  /** Fecha de ejecución desde / hasta (inclusive, YYYY-MM-DD). */
  desde?: string
  hasta?: string
  estados?: EstadoTarea[]
  /** "sin_asignar" filtra las tareas sin taller. */
  tallerId?: ID | "sin_asignar"
  empresaId?: ID
  /** Busca en N° de solicitud, contacto, detalle y nombres de la ubicación. */
  q?: string
}

/** Tarea con los nombres de su ubicación y taller (futura vista SQL). */
export interface TareaResumen extends Tarea {
  empresaNombre: string
  yacimientoNombre: string
  plantaNombre: string
  equipoNombre: string
  /** Plantas de las órdenes de la visita (puede haber varias); `plantaNombre` es la primera. */
  plantasNombres?: string[]
  tallerNombre?: string
  tallerColor?: string
}

export type NuevaTarea = Omit<Tarea, "id" | "nroSolicitud">

export interface TareasRepo {
  list(filtro?: FiltroTareas): Promise<TareaResumen[]>
  get(id: ID): Promise<TareaResumen>
  /** Asigna el número de solicitud (RN-11). Futuro: secuencia de Postgres. */
  create(data: NuevaTarea): Promise<Tarea>
  update(id: ID, data: Partial<NuevaTarea>): Promise<Tarea>
  /** Futuro: upload a Supabase Storage (bucket `adjuntos`). */
  subirAdjunto(archivo: File): Promise<Adjunto>
}

export interface CronogramaRepo {
  /** Nóminas cargadas entre dos fechas (inclusive). */
  nominas(desde: string, hasta: string): Promise<NominaJornada[]>
  /** Reemplaza la nómina de un taller en una jornada (RN-15). */
  setNomina(tallerId: ID, fecha: string, personaIds: ID[]): Promise<void>
  /** Copia las nóminas de la semana anterior en las jornadas vacías. Devuelve cuántas copió. */
  copiarSemanaAnterior(lunes: string): Promise<number>
}

export interface CertificadosRepo {
  listPorValvula(valvulaId: ID): Promise<Certificado[]>
}

/** Compatibility hook retained until the legacy service adapter is retired. */
export interface DemoService {
  reset(): Promise<void>
}

export interface Services {
  auth: AuthService
  empresas: EmpresasRepo
  estructura: EstructuraRepo
  usuarios: UsuariosRepo
  talleres: TalleresRepo
  personas: PersonasRepo
  catalogos: CatalogosRepo
  patrones: PatronesRepo
  tareas: TareasRepo
  cronograma: CronogramaRepo
  certificados: CertificadosRepo
  demo: DemoService
}
