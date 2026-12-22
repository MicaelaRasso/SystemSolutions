"use client"

import { KeyRound, Mail } from "lucide-react"
import {
  Controller,
  useWatch,
  type FieldValues,
  type Path,
  type UseFormReturn,
} from "react-hook-form"

import { EtiquetaCampo } from "@/components/common/etiqueta-obligatoria"
import { CampoTexto } from "@/components/common/form-dialog"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription } from "@/components/ui/field"
import { AYUDA_CONTRASENA } from "@/lib/domain/rules"

/** Formas de dar acceso a la cuenta de un taller. */
const MODOS_ACCESO = [
  { valor: "invitacion", etiqueta: "Enviar invitación por correo", icono: Mail },
  { valor: "contrasena", etiqueta: "Definir contraseña ahora", icono: KeyRound },
] as const

/** Campos que tiene que declarar el formulario que usa `CamposAccesoTaller`. */
export type CamposAcceso = {
  modoAcceso: "invitacion" | "contrasena"
  contrasena: string
  repetirContrasena: string
}

/**
 * Selector del modo de acceso de la cuenta de un taller (invitación o contraseña) y, en el modo
 * contraseña, sus dos campos. Se usa en el alta del taller y al agregarle una cuenta después.
 */
export function CamposAccesoTaller<T extends FieldValues & CamposAcceso>({
  form,
}: {
  form: UseFormReturn<T>
}) {
  const campo = (nombre: keyof CamposAcceso) => nombre as Path<T>
  const modoAcceso = useWatch({ control: form.control, name: campo("modoAcceso") })
  return (
    <>
      <Controller
        control={form.control}
        name={campo("modoAcceso")}
        render={({ field }) => (
          <Field>
            <EtiquetaCampo requerido>Acceso de la cuenta</EtiquetaCampo>
            <div
              role="radiogroup"
              aria-label="Acceso de la cuenta"
              aria-required
              className="grid gap-2 sm:grid-cols-2"
            >
              {MODOS_ACCESO.map((modo) => (
                <Button
                  key={modo.valor}
                  type="button"
                  role="radio"
                  aria-checked={field.value === modo.valor}
                  variant={field.value === modo.valor ? "default" : "outline"}
                  onClick={() => field.onChange(modo.valor)}
                >
                  <modo.icono />
                  {modo.etiqueta}
                </Button>
              ))}
            </div>
            <FieldDescription>
              {field.value === "contrasena"
                ? "La cuenta queda activa al instante con este correo y contraseña. No se envía ningún correo."
                : "Se envía un correo para que la persona elija su contraseña."}
            </FieldDescription>
          </Field>
        )}
      />
      {modoAcceso === "contrasena" && (
        <>
          <CampoTexto
            form={form}
            name={campo("contrasena")}
            label="Contraseña"
            requerido
            type="password"
            autoComplete="new-password"
          />
          <CampoTexto
            form={form}
            name={campo("repetirContrasena")}
            label="Repetir contraseña"
            requerido
            type="password"
            autoComplete="new-password"
          />
          <p className="text-xs text-muted-foreground">{AYUDA_CONTRASENA}</p>
        </>
      )}
    </>
  )
}
