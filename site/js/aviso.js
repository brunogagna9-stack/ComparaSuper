/* SuperBarato · «¿Precio mal?» de la ficha de un producto. Se baja solo al tocar el botón (no pesa en la carga de la web).
   El aviso va a la planilla de Google del sitio (Apps Script de config.json → apps_script_url) como una sugerencia sin
   aprobar, con «Aviso de precio» como nombre: nunca se publica y se revisa a mano. Sin planilla, se abre un correo. */
window.avisoPrecio = (p, sid, btn) => {
  const o = p.offers.find(x => x.s === sid) || {}, n = (ST[sid] || {}).name || sid;
  const pr = ["tienda", "online"].filter(c => base(o, c)).map(c => `${c === "online" ? "online" : "en el local"} ${money(base(o, c))}`).join(", ") || "—";
  const MOT = ["En el súper el precio es otro", "No lo tienen o no se consigue", "Es otro producto (no es el de la ficha)", "Otro problema"];
  const texto = (m, com) => ["[Precio mal · SuperBarato]", "Producto: " + p.name + " (" + p.id + ")", "Comercio: " + n, "Precio que mostramos: " + pr,
    "Motivo: " + m, com ? "Comentario: " + com : "", "Ficha: " + location.href.split("#")[0] + "#p-" + p.id].filter(Boolean).join(" | ").replace(/[\u0000-\u001f]/g, " ").slice(0, 1000);
  if (!API()) {
    const em = (CFG.responsable || {}).email;
    if (em) location.href = `mailto:${em}?subject=${encodeURIComponent("Precio mal: " + p.name)}&body=${encodeURIComponent(texto(MOT[0], ""))}`;
    else toast("Por ahora no podemos recibir avisos. Probá más tarde.");
    return;
  }
  openModal(`<h2>¿El precio de ${esc(n)} está mal?</h2>
    <p class="sub">${esc(p.name)}: mostramos ${esc(pr)}. Contanos qué viste: lo revisamos a mano y lo corregimos. No hace falta dejar tus datos.</p>
    <fieldset class="avm"><legend>¿Qué pasa?</legend>${MOT.map((m, i) => `<label><input type="radio" name="avm" value="${i}"${i ? "" : " checked"}> ${esc(m)}</label>`).join("")}</fieldset>
    <label class="avl" for="avc">Comentario (opcional): por ejemplo, el precio que viste</label>
    <textarea id="avc" maxlength="300" rows="3"></textarea>
    <div class="mfoot"><button class="btn sec" type="button" data-close>Cancelar</button><button class="btn" type="button" id="avok">Enviar aviso</button></div>`);
  const r = $("#modal input[name=avm]"); if (r) r.focus();
  $("#avok").onclick = async () => {
    const ok = $("#avok"), m = MOT[+($("#modal input[name=avm]:checked") || {}).value || 0];
    ok.disabled = true; ok.textContent = "Enviando…";
    try {
      await apiPost({ tipo: "sugerencia", nombre: "Aviso de precio", texto: texto(m, $("#avc").value.trim()) });
      closeModal(); toast("¡Gracias! Recibimos el aviso. Lo revisamos a mano.", 4000);
      if (btn && btn.isConnected) { btn.disabled = true; btn.textContent = "✓ Aviso enviado"; }
    } catch { ok.disabled = false; ok.textContent = "Enviar aviso"; toast("No se pudo enviar. Revisá tu conexión y probá de nuevo."); }
  };
};
