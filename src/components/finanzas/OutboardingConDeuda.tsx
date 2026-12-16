"use client";

import React, { useState } from "react";
import { UserX } from "lucide-react";
import { Button, Field, Textarea } from "@/components/ui/ui";
import { ModalForm } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { Senal, Senales } from "@/components/finanzas/visual/visual";
import { useAbrirFicha } from "@/components/ficha/abrir";
import { acciones } from "@/lib/store";
import { fecha, money } from "@/lib/format";
import { MOTIVO_OUTBOARDING, type AlumnoConDeuda } from "@/lib/outboarding-con-deuda";

/* Finanzas → Cobros: los alumnos que pasaron a Outboarding debiendo (Aldana, 15/12). Cada uno con sus cuotas sin pagar y
   «Dar por incobrable», que las saca de lo que falta cobrar, de la mora y de la comisión. Sale de la lista sola cuando ya
   no debe nada (se pagó o se dio por incobrable). La regla: lib/outboarding-con-deuda.ts. */

const nombreCuota = (c: AlumnoConDeuda["cuotas"][number]["cuota"]) => (c.esReserva ? "Reserva" : `Cuota ${c.numero}`);

export function OutboardingConDeuda({ lista, puede }: { lista: AlumnoConDeuda[]; puede: boolean }) {
  const abrirFicha = useAbrirFicha();
  const [marcar, setMarcar] = useState<AlumnoConDeuda | null>(null);
  if (!lista.length) return null;
  const total = lista.reduce((s, a) => s + a.saldo, 0);
  return (
    <>
      <Senales titulo="Pasaron a Outboarding debiendo">
        <Senal
          tono="atencion" icono={<UserX size={16} />} abiertaDeEntrada
          titulo={lista.length === 1 ? <><b>{lista[0].nombre}</b> se dio de baja debiendo</> : <><b>{lista.length} alumnos</b> se dieron de baja debiendo</>}
          sub={`${money(total, "USD", 0)} sin cobrar · si no se van a cobrar, dalas por incobrables`}
        >
          <ul className="od-lista">
            {lista.map((a) => (
              <li key={a.alumnoId} className="od-fila">
                <span className="od-quien">
                  <button type="button" className="link t-strong" onClick={() => abrirFicha(a.ventas[0]?.id ?? a.cuotas[0].cuota.ventaId)}>{a.nombre}</button>
                  <span className="t-sm t-subtle">
                    {a.cuotas.map((c) => `${nombreCuota(c.cuota)}${c.cuota.vence ? ` (vence ${fecha(c.cuota.vence)})` : ""}`).join(" · ")}
                  </span>
                </span>
                <span className="od-monto t-num t-strong">{money(a.saldo, "USD", 2)}</span>
                {puede && <Button sm onClick={() => setMarcar(a)}>Dar por incobrable</Button>}
              </li>
            ))}
          </ul>
        </Senal>
      </Senales>
      {marcar && <DarPorIncobrable a={marcar} onCerrar={() => setMarcar(null)} />}
    </>
  );
}

function DarPorIncobrable({ a, onCerrar }: { a: AlumnoConDeuda; onCerrar: () => void }) {
  const toast = useToast();
  const [motivo, setMotivo] = useState(MOTIVO_OUTBOARDING);
  const n = a.cuotas.length;
  function guardar() {
    if (!motivo.trim()) return;
    for (const c of a.cuotas) acciones.marcarIncobrable(c.cuota.id, motivo);
    toast(n === 1 ? `La cuota de ${a.nombre} quedó como incobrable.` : `Las ${n} cuotas de ${a.nombre} quedaron como incobrables.`);
    onCerrar();
  }
  return (
    <ModalForm abierto onCerrar={onCerrar} onGuardar={guardar} puedeGuardar={Boolean(motivo.trim())}
      titulo="Dar por incobrable" sub={`${a.nombre} · ${n === 1 ? "1 cuota" : `${n} cuotas`} · ${money(a.saldo, "USD", 2)}`}
      guardarTexto={n === 1 ? "Dar por incobrable" : `Dar las ${n} por incobrables`}>
      <p className="t-sm t-muted">
        Salen de lo que falta cobrar, de la mora y de la comisión. Si después paga, se vuelven a cobrar desde su ficha («Volver a cobrar»).
      </p>
      <ul className="od-cuotas">
        {a.cuotas.map((c) => (
          <li key={c.cuota.id} className="t-sm">
            {nombreCuota(c.cuota)}{c.cuota.vence ? ` · vence ${fecha(c.cuota.vence)}` : ""} · <span className="t-num">{money(c.saldo, "USD", 2)}</span>
          </li>
        ))}
      </ul>
      <Field label="Motivo">
        <Textarea rows={2} value={motivo} onChange={(ev) => setMotivo(ev.target.value)} />
      </Field>
    </ModalForm>
  );
}
